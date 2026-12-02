# Auditoría — Desglose por método del corte y señales de posibles duplicados — 2026-12-01 (DDP)

**Alcance:** cambios sin commitear sobre `b7df5dd` (v0.2.1), solo interfaz y lógica pura:
1) desglose desplegable por método: `src/components/corte/DesglosePorMetodo.tsx` (nuevo) y su uso en `src/pages/Corte.tsx` (pendiente y `DetalleCorteModal`);
2) señales de duplicados: `shared/duplicados.ts` (nuevo), `src/components/AvisoDuplicado.tsx` (nuevo), la insignia en `src/components/corte/PagosDelCorte.tsx`, `AvisoRepetidos` en `Corte.tsx`, y los avisos en `src/pages/agenda/NuevaCitaModal.tsx`, `CitaDetalleModal.tsx` y `CierreCitaModal.tsx`.
**Fuera de alcance:** el resto del árbol sin commitear (0009, 0010, CIT-C1, ficha), auditado en `.notes/auditoria-ajustes-cabina-2026-12-01.md` y `.notes/auditoria-cancelar-servicio-cerrado-2026-12-01.md`. `electron/services/corte.ts`, `cobros.ts` y `citas.ts` se leyeron solo como fuente de los datos que consume este cambio. No se auditó la BD de la instalación real.
**Método:** inspección de código y de `git diff` en los archivos del alcance; lectura y nueva corrida de los dos arneses (`pruebaDup`, `pruebaMetodos`); conteos de solo lectura con `sqlite3` (apertura `immutable=1`) sobre la copia de la BD de demostración que usa el arnés; `npm run typecheck` (pasa). No se corrió `npm run build` porque escribe en disco; lo reporta verde quien lanzó la auditoría. No se ejecutó la interfaz. Sin mutaciones, sin migraciones, sin despliegues.
**Declaración de PII:** la única BD consultada es la copia de demostración; las consultas devolvieron solo conteos. Este reporte no contiene nombres, teléfonos ni contenido clínico. Los casos #1 a #9 de §4 son escenarios de uso, no personas.
**Estado al:** 2026-12-01 22:08 (hora local), árbol de trabajo con `shared/duplicados.ts` de las 22:01 y arneses compilados a las 22:03.

**Veredicto: APTO CON CONDICIONES.** El cambio no toca dinero, escrituras ni PII, y la lógica es correcta en los casos que importan. Falta la prueba manual que exige el contrato (DDP-A1) y el aviso de descuadre cubre menos de lo que su comentario promete (DDP-M1, DDP-M2). Hallazgos: 0 críticos, 1 alto, 2 medios, 6 bajos.

---

## 1. Resumen ejecutivo

1. **No cambia dinero, escrituras ni PII: CONFIRMADO.** El cambio no agrega ningún canal IPC ni llama a ninguno que escriba. Solo lee con `citas.listar` (`NuevaCitaModal.tsx:74-75`, `CitaDetalleModal.tsx:124`, `CierreCitaModal.tsx:133-134`) y con `corte.detallePendiente` / `corte.detalle` (`Corte.tsx:51, 303`), que ya existían. `shared/duplicados.ts` no importa nada de `electron/` y ningún archivo de `electron/` lo importa (búsqueda en `src`, `shared` y `electron`). El único efecto sobre escrituras es deshabilitar dos botones en el renderer (`NuevaCitaModal.tsx:205`, `CierreCitaModal.tsx:244-249`). Los avisos muestran hora y servicio, no nombres (`AvisoDuplicado.tsx:31-32`, `CitaDetalleModal.tsx:161`).
2. **El desglose por método CUADRA con su detalle, por construcción y por prueba.** Usa la misma llave (`metodoPago` exacto) y el mismo signo que el servidor: `agrupar(ajustes, -1)` (`corte.ts:75`) contra `monto = -f.monto` en el detalle (`corte.ts:223`). Los cobros marcados "Cancelado después" sí se suman, y es correcto, porque ese corte los contó (`corte.ts:225`, `DesglosePorMetodo.tsx:33-34`). Los pagos cobrados y cancelados antes del mismo corte quedan fuera de ambos lados (`corte.ts:270, 277`). Arnés corrido de nuevo: 115 renglones en 92 cortes cuadran, y el pendiente también. La copia contiene los casos difíciles: 3 cortes con ajustes, 4 cobros cancelados después y 4 pagos ligados por ambos lados al mismo corte.
3. **El redondeo es CORRECTO.** Cada monto se redondea a centavos al escribirse (`cobros.ts:316`), el servidor redondea al acumular (`corte.ts:26`) y el componente tolera 0.005 (`DesglosePorMetodo.tsx:35`). En la copia hay 0 pagos con más de dos decimales. El error de sumar flotantes en un corte de cientos de pagos queda muy por debajo de la tolerancia.
4. **Las casillas no se traban.** En `NuevaCitaModal` la casilla se reinicia al cambiar clienta, fecha o al abrir (`:80`) y el botón solo se bloquea cuando hay otra cita viva y la casilla está vacía (`:205`). En `CierreCitaModal` los hooks nuevos (`:131-138`) están antes del retorno temprano (`:236`), así que no rompen el orden de hooks; el modal se monta condicionado en sus cinco usos (`Dashboard.tsx:435`, `Clientes.tsx:359`, `Agenda.tsx:48`, `Citas.tsx:75`, `PagosDelCorte.tsx:119`), de modo que la casilla nace vacía en cada cierre. En `CitaDetalleModal` no hay retorno temprano antes de los hooks (`:95-126`).
5. **Las llaves nuevas se refrescan.** `["citas","delDia",…]` cuelga del prefijo `["citas"]`, que se invalida al crear o reagendar (`NuevaCitaModal.tsx:96`), al cerrar (`CierreCitaModal.tsx:195`), al cancelar, marcar no asistió, confirmar, reactivar o eliminar (`useAccionesCita.ts:27`) y en todo movimiento de dinero, incluida la cancelación de un servicio cerrado (`PagosDeCita.tsx:33-36`, `CancelarServicioPanel.tsx:73`). Además el cliente de consultas no define `staleTime` (`App.tsx:24`), así que cada montaje vuelve a pedir el dato.
6. **El caso de origen queda cubierto en cuatro puntos**, y el aviso desaparece cuando se resuelve: cancelar el servicio sobrante deja la cita en `cancelada` (`serviciosRealizados.ts:657`), estado que las reglas excluyen (`duplicados.ts:12, 19`), y `listarCitas` deja de reportarla como cerrada (`citas.ts:63`).
7. **DDP-A1 (alto): la interfaz no se ha ejecutado.** El contrato exige prueba manual para lógica de negocio, y dos archivos del cambio son superficie crítica. Ver §5.1.
8. **DDP-M1 (medio): el aviso de descuadre puede esconder un descuadre real.** Solo aparece dentro del método ya desplegado y solo si ese método tiene al menos un pago. Ver §2 y §4.
9. **DDP-M2 (medio): riesgo de aviso sin remedio en cortes anteriores a la 0005**, con un texto pensado para el corte pendiente. Depende de una verificación sobre la BD real que sigue pendiente desde AJC-M2. Ver §5.2.

## 2. Cómo funciona de verdad (referencia)

### Desglose por método

```
filas          = resumen.desglosePorMetodo | resumen.ajustesPorMetodo      (pendiente, en vivo)   Corte.tsx:135, 143
               = corte.desglosePorMetodo   | corte.ajustesPorMetodo        (historial, JSON congelado)  Corte.tsx:312, 319; corte.ts:94-95
suyos          = pagos del detalle con p.tipo === tipo y p.metodoPago === d.metodoPago            DesglosePorMetodo.tsx:33
suma           = Σ suyos.monto                                                                    :34
cuadra         = |suma − d.monto| < 0.005                                                         :35
desplegable    = suyos.length > 0                                                                 :37
aviso visible  = estaAbierto && !cuadra                                                           :68-76
```

- **Diseño:** el renglón no se despliega mientras el detalle carga (`pagos ?? []`, `Corte.tsx:313`), así que no hay aviso falso durante la carga.
- **Diseño:** en el historial, `filas` es el JSON que se congeló al cortar y el detalle se lee en vivo; solo pueden diferir si cambia la liga de un pago, y el único escritor de esa liga es `ligarPagosACorteEnTx` (`cobros.ts:417-437`). Ningún camino edita `monto` ni `metodo_pago` de un pago ya escrito (búsqueda de `update(pagos)` en `electron/services/`).
- **Bug (DDP-M1):** la condición del aviso deja tres huecos. (a) Con el método plegado no hay ninguna señal en el renglón. (b) Si el método tiene total pero cero pagos en el detalle, el botón queda deshabilitado (`:42`) y nunca se evalúa `cuadra`. (c) Un método presente en el detalle y ausente en `filas` no se pinta en el desglose. Tampoco se compara el total del corte contra la suma del detalle.
- **Bug menor (DDP-B5):** pendiente y detalle son dos consultas independientes (`Corte.tsx:43-52`); tras una invalidación pueden resolverse en momentos distintos y, con un método desplegado, mostrar el aviso por un instante.

### Pagos repetidos

```
candidatos = pagos con tipo "cobro", sin canceladoDespues y con clienteCodigo        duplicados.ts:39
llave      = clienteCodigo | fecha | metodoPago | round(monto × 100)                 :40
marcados   = todos los ids de cada grupo con más de un pago                          :45-46
```

- `clienteCodigo` es único y obligatorio (`schema.ts:243`): sirve de llave.
- `fecha` en un cobro es el día en que se registró el pago, no el día de la cita (`corte.ts:215`; el cierre escribe `fecha: hoy`, `serviciosRealizados.ts:368`).
- La regla compara dentro de la lista que recibe: un corte, o el pendiente (`Corte.tsx:58, 305`; `PagosDelCorte.tsx:27`). Como exige el mismo método, da el mismo resultado en la lista general y en la lista de un método.
- **Diseño declarado:** avisa y no bloquea; las ventas sin clienta no se comparan (`duplicados.ts:31-33`).

### Citas del mismo día

```
citasDelDia              = citas.listar({ clienteId, fechaDesde = fechaHasta = fecha })      citas.ts:73-76
otrasCitasDelDia         = citasDelDia sin la propia y sin cancelada | no_asistio | reagendada   duplicados.ts:18-20
otrasCitasCerradasDelDia = citasDelDia sin la propia y con servicioRealizadoId               duplicados.ts:26-28
servicioRealizadoId      = solo si el servicio está "cerrado" (el cancelado va en servicioCanceladoId; el borrador no cuenta)   citas.ts:63-64, 97-101
```

- La fecha del borrador que usa el cierre es la fecha programada de la cita (`serviciosRealizados.ts:131`), la misma que filtra `listarCitas`: las tres pantallas comparten llave y dominio.
- **Diseño:** la regla vive solo en el renderer. Hoy no hay rodeos: `citas.crear` y `citas.actualizar` se llaman únicamente desde `NuevaCitaModal.tsx:94`, y `cerrarCita` únicamente desde `CierreCitaModal.tsx:182`.
- **Bug menor (DDP-B1):** mientras la consulta carga, o si falla, `citasDelDia` vale `[]` (`NuevaCitaModal.tsx:72`, `CierreCitaModal.tsx:131`) y el botón queda habilitado sin aviso.

## 3. Origen de los datos

| Dato | Origen | Estado |
|---|---|---|
| Totales por método del pendiente | `calcularPendiente`, en vivo (`corte.ts:42-83`) | ✅ correcto |
| Totales por método del historial | JSON congelado al cortar (`corte.ts:120-121`) | ✅ correcto en cortes posteriores a la 0005; ⚠️ verificar en los anteriores (DDP-M2) |
| Detalle de pagos por corte | `detalleCorte` / `detallePendiente` (`corte.ts:233-282`), auditado en AJC | ✅ cuadra en la copia de demostración |
| `pagos.corte_id` anteriores a la 0005 | relleno histórico (`0005_cobro_v2.sql:117-124`) | ⚠️ sin verificar en la instalación real (AJC-M2, sigue abierto) |
| Citas del día por clienta | `listarCitas` (`citas.ts:70-104`) | ✅ correcto |
| Cobertura de la copia de demostración | 92 cortes, 148 pagos de dinero | ⚠️ 0 cortes sin pagos ligados, 0 grupos de pagos repetidos, 0 pares de citas cerradas el mismo día: esas ramas no tienen dato real que las ejercite (DDP-A1) |

## 4. Caso por caso

Escenarios, no personas.

| # | Escenario | Lo que hace el sistema | Lo esperado | Lectura |
|---|---|---|---|---|
| 1 | Corte del historial con un cobro cancelado después | El cobro se suma al método y lleva la insignia "Cancelado después"; cuadra | Igual | ✅ correcto |
| 2 | Corte con ajustes | Ajuste negativo en ambos lados; cuadra | Igual | ✅ correcto (3 cortes en la copia) |
| 3 | Total de un método con cero pagos en el detalle | Renglón sin flecha, deshabilitado, sin aviso | Que se vea | 🟡 DDP-M1 (b) |
| 4 | Método que no cuadra, plegado | Sin señal hasta que se toca ese método | Que se vea sin tocar | 🟡 DDP-M1 (a) |
| 5 | Corte anterior a la 0005 cuyo relleno no coincide con el total congelado | Aviso "Revisa este método antes de dar el corte por bueno" en un corte que ya no se puede corregir | Texto propio de un corte histórico | 🟡 DDP-M2 |
| 6 | Anticipo y liquidación del mismo monto, mismo día y mismo método | Los dos pagos llevan "¿Repetido?" | Aceptable: avisa, no bloquea | ⚪ DDP-B2 (falso positivo) |
| 7 | Cobro repetido con uno de los pagos ya cortado y el otro en el pendiente | No se marca ninguno | Idealmente, marcarlo | ⚪ DDP-B2 (falso negativo) |
| 8 | Cita capturada dos veces y cerrada dos veces el mismo día (el caso de origen) | Aviso al capturar la segunda, nota en el detalle de ambas, aviso con casilla al cerrar la segunda, insignia en el corte si método y monto coinciden | Igual | ✅ correcto por lectura; sin ejecutar (DDP-A1) |
| 9 | En el pendiente, se cancela desde el método desplegado el único pago de ese método | El renglón del método desaparece y con él el modal de la cita abierta, sin mensaje | Que el modal permanezca o cierre con aviso | ⚪ DDP-B3 |

Hallazgos sueltos:

- **Pagos cancelados y la regla de repetidos: correcto.** En el pendiente solo entran cobros vigentes (`corte.ts:238`); en el historial, el cobro cancelado después se excluye (`duplicados.ts:39`), así que su par deja de marcarse en cuanto se cancela el sobrante. Los ajustes nunca se comparan.
- **Ventas sin clienta:** una venta de mostrador anónima capturada dos veces no se marca (`duplicados.ts:39`). Es diseño declarado; queda en DDP-B2.
- **El contador cuenta los dos lados:** un solo cobro sospechoso se anuncia como "2 pagos parecen repetidos" (`Corte.tsx:29, 58`). Coherente con las insignias, pero infla la cifra (DDP-B2).
- **Reagendar solo la hora:** si la clienta tiene otra cita legítima ese día, cada cambio de hora vuelve a pedir la casilla, y la nota del detalle no se puede descartar (`NuevaCitaModal.tsx:78-80`, `CitaDetalleModal.tsx:155-166`). Diseño; DDP-B6.

## 5. Riesgos activos — con fechas de detonación

### 5.1 DDP-A1 (alto) — sin prueba manual sobre superficie crítica

`PROJECT.md` (Verification) exige, para lógica de negocio, una prueba manual con `npm run dev` sobre una BD de prueba. `src/pages/Corte.tsx` y `src/pages/agenda/CierreCitaModal.tsx` están en `sensitive_globs`, y el cambio condiciona el botón "Cerrar cita" (`CierreCitaModal.tsx:244-249, 461`), que es la puerta del cobro. La lectura de código no encuentra forma de que quede trabado, pero ninguna de estas conductas se ha visto correr: estado de las casillas, despliegue de métodos, modales anidados dentro de un método desplegado. Los arneses cubren las funciones puras y el cuadre del servidor; `pruebaMetodos` replica la fórmula del componente en vez de ejercitarlo, y la copia de demostración no contiene ni un pago repetido ni dos citas cerradas el mismo día.

Detona el día en que se publique el release: un error en la casilla impediría cerrar citas en la única instalación.

### 5.2 Degradaciones programadas

| # | Qué se pierde | Fecha |
|---|---|---|
| DDP-M2 | Confianza en el historial: avisos de descuadre en cortes viejos que no admiten corrección, si el relleno de la 0005 no coincide en la BD real | El día en que la instalación reciba este release y se despliegue un método de un corte anterior a la 0005 |
| DDP-M1 | La garantía "que se vea": un descuadre en un método plegado o sin detalle pasa inadvertido | Sin fecha: requiere antes un descuadre real (un defecto futuro en la liga de pagos, o el caso límite declarado en `0005_cobro_v2.sql:58-62`) |

### 5.3 Causa raíz

El aviso de descuadre se calcula dentro del renglón y se pinta dentro del panel desplegado. Nació como detalle de un desplegable y su comentario le asigna el papel de control de cuadre (`DesglosePorMetodo.tsx:10-11`), que su posición no puede cumplir. Las reglas de duplicados son heurísticas de aviso por decisión de diseño; sus límites no son defectos mientras estén escritos.

## 6. Plan correctivo propuesto

### Hallazgos

| Código | Severidad | Hallazgo | Evidencia |
|---|---|---|---|
| DDP-A1 | Alta | La interfaz no se ha ejecutado; el contrato exige prueba manual y el cambio condiciona "Cerrar cita" y "Agendar cita". Las ramas de pago repetido, corte sin detalle y dos citas cerradas no tienen dato de prueba | `PROJECT.md` (Verification, `sensitive_globs`); `CierreCitaModal.tsx:244-249`; conteos de §3 |
| DDP-M1 | Media | El aviso de descuadre solo se ve con el método desplegado y con al menos un pago; no cubre el total sin detalle, el método presente solo en el detalle ni el total general | `DesglosePorMetodo.tsx:35-37, 42, 68-76` |
| DDP-M2 | Media | En cortes anteriores a la 0005 el aviso puede aparecer sobre un total congelado que no se puede corregir, con el texto "antes de dar el corte por bueno". La verificación de AJC-M2 sobre la BD real sigue pendiente | `DesglosePorMetodo.tsx:72-75`; `0005_cobro_v2.sql:54-62, 117-124` |
| DDP-B1 | Baja | Los avisos de cita duplicada abren paso mientras la consulta carga o si falla: lista vacía, botón habilitado. Ventana de milisegundos en uso normal | `NuevaCitaModal.tsx:72-78, 205`; `CierreCitaModal.tsx:131-137, 244-249` |
| DDP-B2 | Baja | Límites de la regla de pagos repetidos. Falsos positivos: anticipo y liquidación iguales, dos abonos iguales. Falsos negativos: pagos en cortes distintos, método distinto, venta sin clienta. El contador cuenta los dos lados de cada par | `duplicados.ts:35-47`; `Corte.tsx:29, 58, 305` |
| DDP-B3 | Baja | En el pendiente, cancelar el último pago de un método desde su lista desplegada desmonta el renglón y cierra de golpe el modal de la cita o de la venta abierta desde ahí | `DesglosePorMetodo.tsx:32, 67-70`; `PagosDelCorte.tsx:107-135` |
| DDP-B4 | Baja | Marcar la casilla "es otra cita" no deja rastro en bitácora; el cierre sí se registra, la confirmación no | `AvisoDuplicado.tsx:36-43`; sin IPC nuevo |
| DDP-B5 | Baja | Si el detalle de un corte falla al cargar, el modal afirma que el corte "no tiene pagos registrados en detalle"; y entre dos refrescos el pendiente puede mostrar el aviso de descuadre un instante | `Corte.tsx:301-305, 334-342, 43-52` |
| DDP-B6 | Baja | Con dos citas legítimas el mismo día, reagendar solo la hora pide la casilla otra vez y la nota del detalle es permanente | `NuevaCitaModal.tsx:78-80`; `CitaDetalleModal.tsx:126, 155-166` |

### Pasos

- **Paso 0 — AHORA:** no publicar tag hasta completar la prueba manual de DDP-A1 sobre la BD de demostración.
- **Cambio propuesto (DDP-A1), lista de prueba manual:**
  1. Capturar dos citas de la misma clienta el mismo día: aparece el aviso, "Agendar cita" se bloquea hasta marcar la casilla, y la casilla se vacía al cambiar la fecha o la clienta.
  2. Reagendar una de ellas: no se cuenta a sí misma.
  3. Cerrar la primera y abrir el cierre de la segunda: aviso con casilla, "Cerrar cita" bloqueado hasta marcarla; cerrar y cobrar con el mismo método y monto.
  4. En el corte pendiente: insignia en ambos pagos y aviso con la cuenta; desplegar el método y ver los dos pagos.
  5. Cancelar el servicio sobrante: desaparecen la insignia, el aviso y la nota del detalle de la otra cita.
  6. Hacer el corte, abrir "Ver pagos" en el historial, desplegar cada método y un ajuste.
  7. Escenario #9 de §4, para decidir si DDP-B3 se corrige ahora.
- **Cambio propuesto (DDP-M1):** calcular `cuadra` fuera del panel y marcar el renglón aunque esté plegado; tratar "total distinto de cero y cero pagos" como descuadre una vez que el detalle terminó de cargar; listar los métodos que existen en el detalle y no en `filas`.
- **Decisión A — DDP-M2:** correr la verificación de abajo sobre un respaldo real. Si da ceros, basta distinguir el texto del aviso entre pendiente ("revisa antes de cortar") e historial ("este corte se registró con este total; el detalle se reconstruyó después"). Si no da ceros, decidir si los cortes anteriores a la 0005 muestran el aviso o una nota fija de "corte anterior al registro por pago".
- **Cambio propuesto (DDP-B1):** condicionar el botón a que la consulta haya terminado bien (`isSuccess`) cuando hay clienta y fecha, o mostrar "revisando otras citas…".
- **Cambio propuesto (DDP-B5):** distinguir error de vacío en `DetalleCorteModal`.
- **Qué NO perseguir ahora:**
  - DDP-B2: es una heurística de aviso y sus límites están escritos en el propio archivo. Reabrir si la cosmetóloga reporta insignias en anticipos con liquidación de forma habitual, o si aparece un cobro doble que la regla no marcó.
  - DDP-B4: la regla es "avisa, nunca bloquea". Reabrir si se necesita demostrar quién confirmó un cierre duplicado.
  - DDP-B6: fricción aceptada a cambio de no perder el aviso. Reabrir si las dos citas el mismo día resultan frecuentes en la cabina.
  - DDP-B3: sin efecto en datos; corregir solo si la prueba manual lo confirma molesto.

**Verificación manual pendiente** (solo lectura, sobre un respaldo real abierto fuera del repo; reportar solo los conteos). Las tres consultas se validaron contra la copia de demostración.

```sql
-- DDP-M2 / DDP-M1: renglones (corte, método) de cobros cuyo total congelado no coincide con su detalle
WITH congelado AS (
  SELECT c.id AS corte_id, json_extract(j.value,'$.metodoPago') AS metodo, json_extract(j.value,'$.monto') AS monto
  FROM cortes c, json_each(c.desglose_por_metodo_json) j
), ligado AS (
  SELECT corte_id, metodo_pago AS metodo, ROUND(SUM(monto),2) AS monto, COUNT(*) AS n
  FROM pagos WHERE fuente='dinero' AND corte_id IS NOT NULL
    AND (corte_cancelacion_id IS NULL OR corte_cancelacion_id <> corte_id)
  GROUP BY corte_id, metodo_pago
)
SELECT
 (SELECT COUNT(*) FROM congelado g JOIN ligado l ON l.corte_id=g.corte_id AND l.metodo=g.metodo
   WHERE ABS(l.monto-g.monto)>=0.005) AS aviso_al_desplegar,
 (SELECT COUNT(*) FROM congelado g LEFT JOIN ligado l ON l.corte_id=g.corte_id AND l.metodo=g.metodo
   WHERE l.n IS NULL AND ABS(g.monto)>=0.005) AS total_sin_detalle_y_sin_aviso,
 (SELECT COUNT(*) FROM ligado l LEFT JOIN congelado g ON l.corte_id=g.corte_id AND l.metodo=g.metodo
   WHERE g.metodo IS NULL) AS detalle_sin_renglon;
-- Esperado: 0 | 0 | 0   (copia de demostración: 0 | 0 | 0)
```

```sql
-- Redondeo: pagos con más de dos decimales (romperían la tolerancia de 0.005 al acumularse)
SELECT COUNT(*) FROM pagos WHERE ABS(monto*100 - ROUND(monto*100)) > 1e-6;
-- Esperado: 0   (copia de demostración: 0)
```

```sql
-- DDP-B2: cuántas insignias verá la cosmetóloga el primer día, y cuántos pares quedan fuera por estar en cortes distintos
SELECT COUNT(*) FROM (
  SELECT 1 FROM pagos
  WHERE fuente='dinero' AND cliente_id IS NOT NULL AND corte_id IS NOT NULL AND estatus='cobrado'
  GROUP BY corte_id, cliente_id, fecha, metodo_pago, ROUND(monto*100) HAVING COUNT(*)>1);
SELECT COUNT(*) FROM (
  SELECT 1 FROM pagos
  WHERE fuente='dinero' AND cliente_id IS NOT NULL AND estatus='cobrado'
  GROUP BY cliente_id, fecha, metodo_pago, ROUND(monto*100)
  HAVING COUNT(*)>1 AND COUNT(DISTINCT COALESCE(corte_id,'pendiente'))>1);
-- Esperado: un número pequeño | 0   (copia de demostración: 0 | 0). El caso de origen debe aparecer en la primera.
```

## 7. Qué sigue

1. El dueño o ingeniería corre la lista de prueba manual de DDP-A1 con `npm run dev` sobre la BD de demostración y anota el resultado en `.notes/evidencia-desglose-duplicados-2026-12-01.md`, respondiendo cada código.
2. Ingeniería corrige DDP-M1 y prepara DDP-B1 y DDP-B5 (cambios de pocas líneas, solo renderer); vuelve a pasar `npm run typecheck` y `npm run build`.
3. El dueño consigue un respaldo real y corre las tres consultas; con el resultado decide el texto del aviso para cortes históricos (DDP-M2). Esa misma corrida cierra AJC-M2.
4. Con DDP-A1 respondido y DDP-M2 decidido, el cambio puede salir junto con el resto del árbol ya auditado (0009, 0010).
