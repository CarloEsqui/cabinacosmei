# Auditoría — Ajustes de cabina (ficha clínica, detalle del corte, "Se vende en mostrador") — 2026-12-01 (AJC)

**Alcance:** árbol de trabajo sin commitear sobre `b7df5dd` (v0.2.1). Tres cambios:
A) dos preguntas nuevas en la ficha clínica (`shared/fichaClinica.ts`, lectores en `electron/services/fichasClinicas.ts`, `src/components/ficha/FichaClinicaModal.tsx`);
B) detalle "Quién pagó" del corte (`electron/services/corte.ts`, IPC `corte:detallePendiente` / `corte:detalle`, `PagoCorteRow`, `src/components/corte/PagosDelCorte.tsx`, `src/pages/Corte.tsx`, filtro `citaId` de citas, `invalidarDinero`);
C) migración `drizzle/0009_productos_se_venden.sql` (+ snapshot y journal), `productos.seVendeMostrador`, servicio e IPC de productos, guardas en `registrarVenta` y `cerrarCita`, y la UI de Ventas, catálogo y cierre.
**Fuera de alcance:** CIT-C1 (cancelar servicio cerrado: `cancelarServicioCerrado*`, `pagosVigentesDeServicio`, `CancelarServicioPanel`, columnas de cancelación), que se audita aparte. Solo se toca su frontera con este cambio (AJC-A1). No se auditó la BD de la instalación real.
**Método:** inspección de código y de diffs; lectura del arnés (`prueba.ts`) y de sus salidas (`salida-abc.txt`, `salida-abc-final.txt`); conteos de solo lectura (`sqlite3 -readonly`) sobre la copia de la BD de desarrollo que usó el arnés; `npm run typecheck` (pasa, sin emitir). No se corrió `npm run build`, porque escribe en disco. Sin mutaciones, sin migraciones, sin despliegues.
**Declaración de PII:** la BD del arnés es la de demostración (20 clientas, todas con id `demo-…`); no se tocó ningún dato real. Las consultas devolvieron solo conteos. Este reporte no contiene nombres, teléfonos ni contenido clínico; los casos se numeran #1…#6 y son escenarios de pago, no personas.
**Estado al:** 2026-12-01 16:24 CST.

**Veredicto: APTO CON CONDICIONES.** La lógica de A, B y C es correcta y el detalle del corte cuadra con los totales. No se puede publicar desde este árbol hasta resolver AJC-A1. Hallazgos: 0 críticos, 1 alto, 4 medios, 6 bajos.

---

## 1. Resumen ejecutivo

1. **La migración 0009 es CORRECTA y mínima.** Una sola sentencia, `ALTER TABLE productos ADD se_vende_mostrador integer DEFAULT false NOT NULL` (`drizzle/0009_productos_se_venden.sql:66`); no recrea la tabla. El snapshot 0009 difiere del 0008 únicamente en esa columna y su `prevId` encadena con el `id` del 0008; el journal agrega solo `idx 9` con `when` posterior al de 0008. El arnés la aplicó con `migrate()` sobre una copia de la BD de desarrollo y comprobó `NOT NULL`, default `false` y cero productos marcados.
2. **El detalle del corte CUADRA con los totales, por construcción y por prueba.** `detallePendiente` usa los mismos predicados que `calcularPendiente` (`corte.ts:232-253` contra `corte.ts:45-62`) y `detalleCorte` es el inverso exacto de `ligarPagosACorteEnTx` (`corte.ts:261-281` contra `cobros.ts:417-437`). El arnés cuadró 90 de 90 cortes y el pendiente. La copia contenía los casos difíciles: 1 pago de neto cero, 1 ajuste ya ligado a un corte posterior y 2 ajustes pendientes (§4).
3. **El filtro `fuente = 'dinero'` está en las cuatro consultas del detalle** (`corte.ts:237, 245, 267, 276`). Hoy no hay otro valor: el único escritor fija `"dinero"` (`cobros.ts:331`), así que el filtro no tiene prueba posible todavía (AJC-M4).
4. **La regla "solo se vende lo marcado" vive en el servidor y no tiene rodeos.** Hay tres caminos que escriben una salida tipo `venta`: `registrarVenta` (guarda en `ventasMostrador.ts:98`), `cerrarCita` (guarda en `serviciosRealizados.ts:222-234`, solo sobre `productosVendidos`; consumir no se toca) y `registrarSalida`, que rechaza `venta` desde antes (`inventario.ts:620-622`). `actualizarProducto` conserva la marca si el campo no viene (`productos.ts:100`).
5. **La ficha vieja se sigue leyendo y guardar sin cambios no crea versiones.** El esquema usa `z.record` (`shared/schemas.ts:405-409`), así que una ficha sin las claves nuevas valida; `normalizarFicha` las rellena como "sin responder" (`fichaClinica.ts:233-240`); `leerVersion` solo rechaza claves desconocidas (`fichasClinicas.ts:78-81`). En `guardarFicha` el estado anterior y el nuevo pasan por la misma normalización antes de compararse (`fichasClinicas.ts:120-123, 162-164`). No existe PDF ni exportación que lea el catálogo: los únicos lectores son `fichasClinicas.ts` y `FichaClinicaModal.tsx`.
6. **PII: sin fugas.** Los nombres del detalle del corte viajan solo al renderer (`corte.ts:216-218`) y se pintan en `PagosDelCorte.tsx:59-63`. Las funciones nuevas del corte son de solo lectura y no escriben bitácora. La única bitácora nueva guarda el nombre del producto (`productos.ts:149-155`). La salida del arnés enmascara el nombre de su fila de ejemplo.
7. **AJC-A1 (alto): este árbol no se puede publicar tal como está.** `schema.ts` ya declara las columnas de CIT-C1 (`schema.ts:295-301`) y `drizzle/` no trae la migración que las crea. Ver §5.1.
8. **Cuatro medios:** la cita abierta desde el corte queda con datos viejos (AJC-M1); el cuadre de los cortes anteriores a la 0005 no está probado sobre la instalación real y el comentario que los describe es falso (AJC-M2); el día de la actualización el cierre de cita no ofrece ningún producto vendido ni la forma de marcarlos (AJC-M3); tres aserciones del arnés prueban menos de lo que dicen (AJC-M4).

## 2. Cómo funciona de verdad (referencia)

### A) Ficha clínica

```
leer vigente   = leerDatos(json)            → safeParse(z.record) + normalizarFicha     fichasClinicas.ts:60-67, 97
leer versión   = leerVersion(json, v)       → null si v ≠ VERSION_FORMULARIO            fichasClinicas.ts:75
                                              null si hay una clave que el catálogo no conoce   :78-81
                                              si no, leerDatos(json)                            :85
normalizar     = por cada pregunta del catálogo: respuesta ∈ {si,no} o null             fichaClinica.ts:233-240
guardar        = si canónico(anterior normalizado) = canónico(nuevo normalizado) → no escribe   fichasClinicas.ts:162-164
                 si cambió → copia el JSON guardado TAL CUAL a versiones y reescribe la vigente :166-190
precaución     = PREGUNTAS_PRECAUCION con respuesta "si"                                fichaClinica.ts:283-289
```

- **Diseño:** agregar preguntas sin subir `VERSION_FORMULARIO`. Es compatible hacia adelante porque una clave ausente equivale a "sin responder". La fila vigente conserva su JSON sin las claves nuevas hasta el primer cambio real.
- **Diseño:** una versión histórica anterior al cambio muestra las dos preguntas nuevas como "sin responder", aunque entonces no existían.
- **Imprecisión documental (AJC-B2):** el addendum dice que subir la versión "haría ilegibles todas las fichas". La vigente no revisa la versión al leer (`fichasClinicas.ts:60-67`); solo las versiones históricas caerían a la vista cruda (`:75`, `:225`).

### B) Detalle del corte

`ligarPagosACorteEnTx(K)` (`cobros.ts:417-437`) deja tres clases de pago al registrar el corte K:

```
1) cancelado, ya cortado, sin corte de cancelación  → corte_cancelacion_id = K          (ajuste negativo de K)
2) cancelado, nunca cortado                         → corte_id = corte_cancelacion_id = K (neto cero: K no lo contó)
3) cobrado, sin corte                               → corte_id = K                       (cobro de K)
```

El detalle las lee así:

```
detalleCorte(K).cobros  = fuente=dinero ∧ corte_id=K ∧ (corte_cancelacion_id IS NULL ∨ ≠ K)   corte.ts:265-270
detalleCorte(K).ajustes = fuente=dinero ∧ corte_cancelacion_id=K ∧ corte_id ≠ K               corte.ts:276
detallePendiente.cobros  = fuente=dinero ∧ cobrado ∧ corte_id IS NULL                          corte.ts:237
detallePendiente.ajustes = fuente=dinero ∧ cancelado ∧ corte_id NOT NULL ∧ corte_cancelacion_id IS NULL   corte.ts:242-248
monto = +monto en cobros, −monto en ajustes                                                    corte.ts:222
canceladoDespues = cobro de un corte pasado cuyo pago hoy está cancelado                       corte.ts:224
```

- La clase 2 queda fuera de las dos listas de K: correcto, porque `calcularPendiente` tampoco la sumó (`corte.ts:48`, solo `cobrado`).
- Un pago cancelado después de su corte sigue como cobro de ese corte, con la marca "Cancelado después", y su ajuste aparece en el pendiente o en el corte posterior. Σ cobros = Σ `desglosePorMetodo` y Σ ajustes = `totalAjustes` del corte guardado.
- Ningún escritor cambia `monto` ni `metodo_pago` de un pago ya cortado: los `update(pagos)` solo tocan comprobante, servicio del anticipo, ligas de corte y cancelación (`cobros.ts:347, 395, 418-436, 590`). El cuadre es estable en el tiempo.
- **Diseño:** el modal muestra el total congelado del corte (JSON guardado) y las filas vivas; no hay comprobación en pantalla de que coincidan.
- **Bug menor (AJC-B3):** en un ajuste, `fecha` es la del pago y `hora` la de la cancelación (`corte.ts:214-215`).
- **Bug (AJC-M1):** la cita se abre con una copia tomada una vez (`PagosDelCorte.tsx:41-45`).

### C) "Se vende en mostrador"

```
crear        → input.seVendeMostrador ?? false                         productos.ts:68
actualizar   → solo si el campo viene en el input                      productos.ts:100   (zod: optional, schemas.ts:45)
marcar       → setVentaMostradorProducto + bitácora                    productos.ts:144-157, ipc/index.ts:184-187
vender       → registrarVenta rechaza no marcado, dentro de la tx      ventasMostrador.ts:98-100
cerrar cita  → rechaza no marcado en productosVendidos, antes de la tx serviciosRealizados.ts:222-234
consumir     → sin restricción (el chequeo no mira productosConsumidos)
UI           → PuntoDeVenta.tsx:547 · CierreCitaModal.tsx:316 · Ventas.tsx:83 · ProductoFormModal.tsx:243-258 · ProductosALaVentaModal.tsx
```

- **Diseño (decisión del dueño):** todos los productos arrancan sin marcar. No se infiere nada del precio ni de `tipos_producto.se_vende`.
- **Diseño:** el chequeo de `cerrarCita` corre antes de la transacción. En una app de una sola usuaria no hay carrera relevante.
- `resumenInventario` devuelve el producto completo (`inventario.ts:113, 129-130`), así que la marca llega a toda la UI sin cambios.

## 3. Origen de los datos

| Dato | Origen | Estado |
|---|---|---|
| `productos.se_vende_mostrador` | Migración 0009, default `false` en todas las filas | ✅ correcto (decisión del dueño) |
| Snapshot y journal 0009 | drizzle-kit; encabezado del `.sql` a mano | ✅ snapshot limpio; ⚠️ encabezado con datos por corregir (AJC-B1) |
| `pagos.corte_id` posteriores a la 0005 | `ligarPagosACorteEnTx` | ✅ correcto |
| `pagos.corte_id` anteriores a la 0005 | Relleno histórico de la 0005 (`0005_cobro_v2.sql:117-124`) | ⚠️ verificar en la instalación real (AJC-M2) |
| Totales del corte | JSON congelado en `cortes` al registrar | ✅ correcto |
| `fichas_clinicas.datos` guardadas antes del cambio | JSON sin las dos claves nuevas | ✅ se lee como "sin responder" |
| BD del arnés | Copia de la BD de demostración, 9 migraciones antes de migrar | ✅ sin datos reales |
| `APPLIED-MIGRATIONS.md` | Manual | ⚠️ sin filas para 0004–0008; la 0009 tendrá que registrarse tras verificar |

## 4. Caso por caso

Escenarios de pago presentes en la copia que usó el arnés (139 pagos, 90 cortes, todos `fuente = dinero`). Los números son escenarios, no personas.

| # | Escenario | Filas en la copia | Qué hace el detalle | Lectura |
|---|---|---|---|---|
| 1 | Cobrado y cortado | 124 | Cobro del corte | ✅ cuadra (90/90 cortes) |
| 2 | Cobrado y cancelado antes del mismo corte (`corte_id = corte_cancelacion_id`) | 1 | Excluido de ese corte | ✅ probado en 1 caso |
| 3 | Cancelado después del corte, ajuste ya ligado a otro corte | 1 | Cobro "Cancelado después" en el primero; ajuste negativo en el segundo | ✅ cuadra; la marca no tiene aserción propia |
| 4 | Cancelado después del corte, ajuste aún sin cortar | 2 | Ajuste en el pendiente | ✅ conteo y suma coinciden con `resumenPendiente` |
| 5 | Cancelado sin haber sido cortado | 2 | No aparece en el pendiente | ✅ correcto (neto cero futuro) |
| 6 | Cobrado sin cortar | 12 | Cobro en el pendiente | ✅ coincide con `cantidadPagos` |

Conteo de control: 12 + 2 + 124 + 1 = 139 filas, igual al total que imprimió el arnés.

Sueltos:
- Cortes sin ningún pago ligado en la copia: 0. El mensaje "este corte es anterior al registro de pagos por corte" (`Corte.tsx:331`) no se ejerció.
- Fichas en la copia: 1, con 1 versión. La lectura de versiones previas está probada sobre una sola.
- Pagos con otra `fuente`: 0. Pagos de servicio sin cita: 0 (todas las filas eran abribles).

## 5. Riesgos activos — con fechas de detonación

### 5.1 AJC-A1 (alto) — `schema.ts` declara columnas que ninguna migración crea
`electron/db/schema.ts:295-301` ya tiene `cancelado_at`, `motivo_cancelacion`, `cancelado_por` e `inventario_devuelto` en `servicios_realizados` (CIT-C1). En `drizzle/` la última migración es la 0009 y su snapshot no las incluye. El arnés solo corre porque su carpeta trae una 0010 provisional de prueba.

Mecanismo: con este árbol, `migrate()` aplica la 0009 sin error y la app abre. Después, toda consulta que lea la fila completa de `servicios_realizados` falla con "no such column": abrir el cierre, cerrar la cita, registrar un abono (`cobros.ts:455`), reactivar o eliminar una cita. La cabina no podría cobrar servicios hasta un release nuevo.

Es un problema de orden de publicación, no un defecto de A, B o C. El snapshot 0009 limpio es lo correcto: `db:generate` producirá la 0010 con el diff exacto.

**Detonación:** el día en que se publique un tag desde este árbol sin la 0010 real y auditada.

### 5.2 Degradaciones programadas
| # | Qué se pierde | Fecha |
|---|---|---|
| AJC-M3 | Vender un producto al cerrar una cita: el selector sale vacío y no ofrece cómo marcar productos | El día en que la instalación reciba el release con la 0009, hasta que la cosmetóloga marque sus productos |
| AJC-M2 | Confianza en el detalle de los cortes anteriores a la 0005, si el relleno histórico no cuadra en la BD real | El mismo día: primera vez que abra "Ver pagos" en un corte viejo |
| AJC-B1 | La posibilidad de corregir el encabezado de la 0009 | El día de la publicación (una migración publicada no se edita) |

### 5.3 Causa raíz
Dos cambios de naturaleza distinta comparten el mismo árbol sin commitear: uno aditivo y listo (A, B, C) y otro con migración pendiente (CIT-C1). `schema.ts` es un solo archivo, así que el segundo condiciona la publicación del primero. Lo demás son huecos entre lo que se afirma y lo que se probó o se escribió (AJC-M2, AJC-M4, AJC-B1, AJC-B2).

## 6. Plan correctivo propuesto

### Hallazgos

| Código | Severidad | Hallazgo | Evidencia |
|---|---|---|---|
| AJC-A1 | Alta | `schema.ts` con columnas de CIT-C1 sin migración; publicar así rompe cierre y cobros | `schema.ts:295-301`; `drizzle/` termina en 0009; snapshot 0009 sin esas columnas |
| AJC-M1 | Media | La cita abierta desde el corte es una copia de un solo uso; tras confirmar, cancelar o cerrar desde ese modal, sigue mostrando el estado y las acciones anteriores. El servidor rechaza lo inválido, pero la pantalla miente. Las demás secciones derivan la cita de una consulta viva | `PagosDelCorte.tsx:28, 41-45, 101-109`; contraste `Dashboard.tsx:422`; `CitaDetalleModal.tsx:86-93` |
| AJC-M2 | Media | El comentario y el mensaje dicen que los cortes anteriores a la 0005 "no tienen pagos ligados"; la 0005 sí los ligó. En la instalación real esos cortes mostrarán filas, y su cuadre depende de una verificación de la 0005 que nunca se registró. El caso límite declarado (pago en el mismo segundo que un corte) daría un detalle que no suma el total, sin explicación | `corte.ts:256-257`; `Corte.tsx:331`; `0005_cobro_v2.sql:54-61, 117-124, 192-196` |
| AJC-M3 | Media | Tras actualizar, "Productos vendidos" del cierre queda vacío y no tiene acceso a "Elegir productos a la venta" (solo Ventas lo tiene). El mensaje del servidor sugiere registrarlo "como usado en el servicio", lo que dejaría una venta sin su ingreso de producto | `CierreCitaModal.tsx:316, 459`; `serviciosRealizados.ts:231`; `PuntoDeVenta.tsx:680-684, 712-715` |
| AJC-M4 | Media | El arnés prueba menos de lo que afirma en tres puntos y deja cuatro afirmaciones sin prueba (detalle abajo) | `prueba.ts:108, 124, 100-109, 121-127` |
| AJC-B1 | Baja | Encabezado de la 0009: la advertencia describe un camino que ya no existe (Salida tipo "Venta"); faltan las líneas TRANSACCIÓN y Convenciones de la plantilla; cita una 0010 y un `.notes/evidencia-ajustes-cabina-2026-12-01.md` que aún no existen | `0009_productos_se_venden.sql:55-58, 48, 63, 82`; `SalidaForm.tsx:17`; `inventario.ts:620-622`; contraste `0008_venta_mostrador.sql:96-99` |
| AJC-B2 | Baja | La cabecera del catálogo sigue diciendo "si el formato cambia, se sube `VERSION_FORMULARIO`", contrario a lo que se hizo; el addendum exagera el efecto de subirla. Falta la regla: cuándo sí se sube | `fichaClinica.ts:6-7, 73-75`; `fichasClinicas.ts:60-67, 75`; addendum del spec de la ficha |
| AJC-B3 | Baja | En un ajuste, la fila muestra la fecha del pago con la hora de la cancelación | `corte.ts:214-215`; `PagosDelCorte.tsx:66-67` |
| AJC-B4 | Baja | Las fichas existentes no tienen respuesta en las dos preguntas nuevas, así que no encienden Precaución aunque aplique. No es regresión, y el contador de pendientes sí las cuenta, pero nada invita a volver a preguntar | `fichaClinica.ts:76-77`; `FichaClinicaModal.tsx:395` |
| AJC-B5 | Baja | Ya existía `tipos_producto.se_vende` ("Se vende" en Categorías) y la regla nueva no lo consulta: dos casillas de nombre parecido con efectos distintos | `schema.ts:54, 122`; `Catalogos.tsx:25` |
| AJC-B6 | Baja | Repetir una venta omite sin aviso las líneas que dejaron de estar a la venta; puede abrir un carrito vacío. Declarado en el encabezado de la 0009 | `Ventas.tsx:83`; `0009_productos_se_venden.sql:57-58` |

**Detalle de AJC-M4 — ¿las pruebas prueban lo que dicen?**

Prueban su afirmación: migración aplicada y columna (`prueba.ts:35-41`); cuadre del pendiente y de los 90 cortes (`:44-68`); rechazo de venta de producto no marcado en `registrarVenta` y en `cerrarCita`, con el servicio todavía abierto (`:81-82, 103-106`); `actualizarProducto` sin el campo conserva la marca (`:87-92`); bitácora de marcar y desmarcar (`:94-95`); normalización de una ficha sin las claves y Precaución (`:112-120`); versiones previas legibles (`:126`, aserción fuerte: `leerVersion` devuelve `null` si falla).

No la prueban:
1. `:124` "la ficha guardada se sigue leyendo": si la lectura fallara, `mapearFicha` devuelve `fichaVacia()`, que también trae la clave `autoinmune`; la aserción pasaría igual. Por código la afirmación es cierta (§1.5).
2. `:108` "consumir un producto de cabina sí se permite": pasa con cualquier error que no diga "uso en cabina". No demuestra que el cierre termine.
3. `:100-109` y `:121-127` se saltan en silencio si la copia no trae cita programada o ficha. Esta vez sí corrieron.

Sin prueba: guardar sin cambios no crea versión (el addendum lo afirma; es cierto por código); la marca "Cancelado después"; el filtro `fuente`; la capa IPC con zod (el arnés llama a los servicios con `as never`).

### Pasos

- **Paso 0 — AHORA:** no publicar tag desde este árbol. A, B y C salen junto con la 0010 real de CIT-C1 ya auditada, o se separa CIT-C1 de `schema.ts` antes de publicar (AJC-A1).
- **Decisión A — ¿A, B y C se publican antes que CIT-C1?** Si sí: retirar de `schema.ts` las columnas de cancelación y todo lo que las usa hasta que exista la 0010. Si no: una sola publicación con las dos migraciones, cada una con su auditoría.
- **Decisión B — AJC-M3:** elegir entre (a) agregar "Elegir productos a la venta" al cierre de cita y quitar del mensaje la sugerencia de registrarlo como usado, o (b) aceptar el hueco y avisar a la cosmetóloga antes de actualizar que marque sus productos en Ventas.
- **Decisión C — AJC-B4:** avisar a la cosmetóloga de que las fichas existentes necesitan las dos respuestas nuevas, o aceptarlo.
- **Cambio propuesto (AJC-M1):** en `PagosDelCorte`, guardar solo el `citaId` abierto y leer la cita con `useQuery(["citas", "una", citaId])`. `invalidarDinero` ya invalida el prefijo `"citas"`, así que se refresca sola.
- **Cambio propuesto (AJC-M2):** corregir el comentario de `corte.ts:256-257` y el texto de `Corte.tsx:331` (un corte sin filas es un corte viejo vacío, no "anterior al registro"); correr la verificación de abajo sobre un respaldo real antes de publicar.
- **Cambio propuesto (AJC-M4):** `:124` comparar contra una respuesta conocida de la ficha guardada, o exponer que `leerDatos` no devolvió `null`; `:108` exigir `e5 === null` y el servicio `cerrado`; fallar si falta la cita o la ficha; agregar "guardar sin cambios deja el mismo número de versiones" y una aserción de `canceladoDespues` sobre el caso #3.
- **Cambio propuesto (AJC-B1), antes de publicar:** quitar la frase sobre Salida tipo "Venta" o reemplazarla por "ya bloqueado en `inventario.ts:620-622`"; agregar TRANSACCIÓN y Convenciones como en la 0008; crear el reporte de evidencia que el encabezado cita.
- **Cambio propuesto (AJC-B2):** reescribir `fichaClinica.ts:6-7` con la regla real: agregar preguntas no sube la versión; quitar, renombrar o cambiar el sentido de una clave sí.
- **Cambio propuesto (AJC-B3):** en ajustes, mostrar la fecha de `cancelado_at`.

**Qué NO perseguir ahora:**
- AJC-B5 (dos casillas "se vende"): decisión del dueño de no inferir. Reabrir si la cosmetóloga las confunde.
- AJC-B6 (repetir venta omite líneas): declarado y sin efecto en dinero. Reabrir si abre carritos vacíos con frecuencia.
- Chequeo de `cerrarCita` fuera de la transacción: una sola usuaria. Reabrir si hay más de una ventana o usuaria a la vez.

**Verificación manual pendiente** (solo lectura, sobre un respaldo de la instalación real abierto fuera del repo; reportar solo conteos):

```sql
-- AJC-M2: cada corte cuadra con su detalle (cobros que contó y ajustes que contó)
SELECT COUNT(*) FROM (
  SELECT c.id
  FROM cortes c
  LEFT JOIN pagos p ON p.fuente = 'dinero' AND (p.corte_id = c.id OR p.corte_cancelacion_id = c.id)
  GROUP BY c.id
  HAVING ABS(c.total - COALESCE(SUM(
    CASE WHEN p.corte_id = c.id AND (p.corte_cancelacion_id IS NULL OR p.corte_cancelacion_id <> c.id) THEN p.monto ELSE 0 END
    - CASE WHEN p.corte_cancelacion_id = c.id AND p.corte_id <> c.id THEN p.monto ELSE 0 END
  ), 0)) >= 0.005
);
-- Esperado: 0. Si da > 0, son cortes cuyo "Ver pagos" no sumará su total (caso límite de la 0005).

-- AJC-M2: cortes viejos sin pagos ligados (verán el mensaje "solo se conserva el total")
SELECT COUNT(*) FROM cortes c
WHERE NOT EXISTS (SELECT 1 FROM pagos p WHERE p.corte_id = c.id OR p.corte_cancelacion_id = c.id);
-- Esperado: 0, o el número de cortes vacíos que permitía la versión anterior (DIN-M4).

-- 0009 tras actualizar la instalación (para APPLIED-MIGRATIONS.md)
SELECT COUNT(*) FROM __drizzle_migrations;
-- Esperado: 10 (0000–0009) si se publica sin la 0010; 11 con ella.
SELECT "notnull", dflt_value FROM pragma_table_info('productos') WHERE name = 'se_vende_mostrador';
-- Esperado: 1 | false
SELECT COUNT(*) FROM productos WHERE se_vende_mostrador = 1;
-- Esperado: 0 recién actualizada.

-- AJC-A1: antes de publicar, sobre una copia migrada con la carpeta drizzle/ REAL del repo
SELECT COUNT(*) FROM pragma_table_info('servicios_realizados')
WHERE name IN ('cancelado_at', 'motivo_cancelacion', 'cancelado_por', 'inventario_devuelto');
-- Esperado: 4 si schema.ts conserva esas columnas; con 0 la app no puede cerrar citas.
```

`npm run build` queda pendiente de correr por quien integra (la auditoría solo corrió `npm run typecheck`, que pasa).

## 7. Qué sigue

1. El dueño decide A (orden de publicación) → ingeniería prepara la 0010 de CIT-C1 con su auditoría, o separa CIT-C1 del árbol.
2. Ingeniería corrige AJC-M1, AJC-M2 (textos), AJC-M4 (arnés) y AJC-B1 (encabezado) antes del commit de la 0009; vuelve a correr el arnés y escribe `.notes/evidencia-ajustes-cabina-2026-12-01.md` respondiendo cada código AJC.
3. El dueño decide B y C (AJC-M3, AJC-B4) y, si elige avisar, lo hace antes de que la instalación actualice.
4. El dueño corre las consultas de §6 sobre un respaldo real → ingeniería registra la 0009 en `APPLIED-MIGRATIONS.md` cuando la instalación abra con el release.
5. `npm run typecheck` y `npm run build` en verde antes de dar el cambio por terminado.
