# Evidencia para auditoría — Cancelar servicio cerrado (CIT-C1) (2026-12-01)

**Responde a:**
- [auditoria-cancelar-servicio-cerrado-2026-12-01.md](auditoria-cancelar-servicio-cerrado-2026-12-01.md): C0 / A2 / M2 / B5;
- las 8 condiciones del [Gate 001](gate-001-cancelar-servicio-cerrado-2026-12-01.md) (PASS WITH CONDITIONS).

**Responsable:** sesión de Claude Code del 2026-12-01. Generar migraciones (`npm run db:generate`) y los comandos de git los corre el dueño.

**PII:** el arnés corrió sobre una copia de la BD de **demostración**, fuera del repo. Este reporte solo lleva conteos, montos de prueba y códigos. No se leyó ninguna BD de la instalación real.

## RESPUESTAS a los hallazgos

1. **CSC-A1 — No existía la `0010`. RESUELTO.** El dueño generó `drizzle/0010_cancelar_servicio.sql`. Contra la verificación de §6:
   - 4 sentencias `ALTER TABLE \`servicios_realizados\` ADD`;
   - 0 de `__new_`, `DROP TABLE`, `UPDATE`, `INSERT`, `productos` o `PRAGMA`;
   - 3 `--> statement-breakpoint`, uno por bloque;
   - existe `drizzle/meta/0010_snapshot.json`;
   - en el journal, el `when` va en orden: idx 8 < idx 9 < idx 10.

   drizzle-kit omitió `ON DELETE` en `cancelado_por`, igual que en la 0004. Se agregó `ON DELETE set null` a mano y quedó en la decisión 2 del encabezado. Con eso se responde la **Decisión C** de la auditoría (corregir a mano, no aceptar `NO ACTION`).

   Sobre la copia migrada por `migrate()` con la carpeta `drizzle/` real del repo:
   - `__drizzle_migrations` = 11;
   - FK de `cancelado_por`: `usuarios | SET NULL`;
   - `PRAGMA integrity_check` = `ok`;
   - `PRAGMA foreign_key_check` sin filas.
2. **CSC-A2 — Evidencia incompleta. CORREGIDO en el arnés; la prueba de la interfaz queda DIFERIDA por decisión del dueño** (ver "Pendiente"). La corrida completa está abajo. Lo que se agregó por cada punto de la auditoría:
   - **T2:**
     - el pago cortado sale como ajuste de −300 en el corte siguiente (K2);
     - el detalle del corte muestra ese ajuste;
     - con "conservar", las salidas siguen vigentes, el stock no cambia e `inventario_devuelto` = 0.
   - **T3, congelado de `estatus_pago`:** `'parcial'` se mantiene aunque se cancelaron sus pagos. Esto demuestra el orden servicio → pagos que la auditoría verificó solo leyendo el código.
   - **T6, lote bloqueado y lote caducado:**
     - el bloqueado recibe su cantidad y sigue `bloqueado`;
     - el caducado recibe su cantidad.
   - **T8, archivos:**
     - **T8b:** la foto desaparece del disco y de la BD, y el comprobante sigue en ambos;
     - **T8:** con archivos fuera de la carpeta de datos, la operación informa 2 no borrados y queda constancia.
   - **T9 ya no es vacía:** 5 servicios cancelados tenían fecha de mantenimiento sugerida, y ninguno aparece en mantenimientos.
   - **T5:** diez acciones rechazan sobre el cancelado, con conteos por tabla idénticos:
     - reactivar, eliminar, `abrirCierre` y `cerrar`;
     - abono, descuento, mantenimiento y comprobante;
     - notas y estado.
   - **Migración real** en lugar de la 0010 escrita a mano (punto 1).
3. **CSC-M1 — Fotos que no se borran del disco, sin aviso. CORREGIDO**, Decisión A: avisar en pantalla, como `borrarFicha`.
   - `cancelarServicioCerrado` devuelve `{ fotosNoBorradas }` (`serviciosRealizados.ts:692-715`).
   - El borrado físico va en `try/catch`. Una excepción ya no convierte en error una cancelación confirmada, y queda la fila `fotos_servicio_no_borradas` en bitácora.
   - El panel muestra un toast de error con el conteo; si no hubo fallas, muestra "Servicio cancelado.".
   - **Riesgo residual:** si la app se cierra justo entre el commit y el borrado, los archivos quedan sin rastro. Es una ventana de milisegundos en una app de una sola usuaria.
4. **CSC-M2 — El servicio cancelado no mostraba el ticket congelado. CORREGIDO**, Decisión B: desglose completo.
   - `PagosDeCita` trata `servicioCancelado` como tercer estado (`PagosDeCita.tsx:81-82`): ya no devuelve `null`.
   - Pinta el desglose de solo lectura, sin "Quitar": bruto, descuentos y Total / Cobrado / Saldo. El rótulo dice "Pagos".
   - El detalle muestra el recuadro "Servicio cancelado" con su motivo, y los productos devueltos con la etiqueta `devuelto`.
5. **CSC-B1 — Acciones sensibles en bitácora. CORREGIDO:** `servicio_cancelado` y `fotos_servicio_no_borradas` están en `ACCIONES_SENSIBLES` (`Bitacora.tsx:13`).
6. **CSC-B2 — Detalles del panel. CORREGIDO, salvo un punto que se acepta.** Corregidos en `CancelarServicioPanel.tsx`:
   - `listo` espera `fotosListas` (`:49`, `:61`);
   - "ya cortado: saldrá como ajuste" aparece en cada pago (`:115`);
   - está la frase de subir primero las fotos al servicio correcto (`:165`);
   - aparece el toast "Servicio cancelado." (`:83`);
   - invalida la llave real `mantenimientosNoProgramados` (`:75`).

   **Se acepta:** los productos y el total del ticket siguen arriba, en el detalle de la cita, y no se repiten dentro del panel.
7. **CSC-B3 — Texto de bitácora. CORREGIDO:** describe exactamente lo borrado, con estos casos:
   - "notas" solo si había notas;
   - "N foto(s)" solo si había fotos;
   - nada si no había ninguna de las dos.

   La entrada solo lleva el código del servicio, sin nombre de clienta.
8. **CSC-B4 — El spec no reflejaba lo implementado. CORREGIDO:**
   - el estado es "Implementada";
   - las decisiones 1 a 3 están fechadas en §17;
   - el addendum final, "lo implementado", manda donde el texto original difiere;
   - las referencias a la 0009 se renumeraron a 0010.
9. **CSC-B5 — El grep del censo no ve joins en varias líneas. CORREGIDO:** el censo de abajo usa también `grep -A1 "Join($"` y encuentra `citas.ts:98-101`.

## Condiciones del Gate

| # | Estado | Evidencia |
|---|---|---|
| 1 | Cumplida | spec §17: Decisión 1 (pagos) y Decisión 2 (inventario), con fecha 2026-12-01 |
| 2 | Cumplida | la 0009 tiene una sola sentencia sobre `productos`; la 0010 tiene 4 `ADD` y 0 sentencias prohibidas; el `when` va en orden (CSC-A1) |
| 3 | Cumplida (respaldo del 2026-11-05) | ver "Respaldo real": integridad ok, FK vacía, conteos iguales, 0 cancelados, `SET NULL`, existe `cabina_antes_de_migrar_*` |
| 4 | Cumplida | `saldoServicio` exige `estatus` en el tipo; typecheck verde; T1: `obtenerDetalle` da saldo 0 |
| 5a | Cumplida | T5: `descartarMantenimiento` rechaza |
| 5b | Cumplida | T5b: un pago con fuente distinta de dinero rechaza sin cambios |
| 6 | Cumplida | Decisión 3 del dueño: notas y fotos se borran al cancelar. Pruebas T8 y T8b |
| 7a | Cumplida | censo abajo, sin lectores agregados sin filtro |
| 7b / 7c | Cumplida en el arnés y en el respaldo real | invariantes `[0,0,0,0,0,0]`; respaldo: 0 y 0 |
| 8 | Cumplida, salvo la prueba de la interfaz | T1–T12 y AC-008 en 41/41; typecheck y build verdes; auditoría respondida aquí; addendum DES-M1 en `spec-descuentos-2026-11-06.md:350` |

**Censo (condición 7a):**
- `grep -rn "from(serviciosRealizados)\|Join(serviciosRealizados" electron/services` da 40 líneas;
- `grep -rn -A1 "Join($" electron/services | grep -c "serviciosRealizados,"` da 1: el join en varias líneas de `citas.ts:98-101`, que filtra `IN ('cerrado','cancelado')` a propósito.

La auditoría clasificó cada línea (§4.2) y ninguna es "PROBLEM". Las lecturas agregadas filtran `estatus = 'cerrado'`. Las lecturas por id están permitidas y protegidas por las guardias de T5.

## Corrida final (servicios reales en Electron, copia de la BD de demostración, `drizzle/` del repo, PIN de prueba solo en la copia)

```text
OK    T1 antes: la cita debe (incidente reproducido)
OK    T1 servicio cancelado, inventario devuelto, motivo y fecha
OK    T1 0 pagos cambiados (ya estaba cancelado)
OK    T1 salidas canceladas
OK    T1 stock regresó
OK    T1 cita cancelada
OK    T1 listarCitas: saldo 0, servicioRealizadoId null, servicioCanceladoId
OK    T1 deja de deber en saldosPorCliente
OK    T1 obtenerDetalle: saldo 0, cancelación y líneas devueltas
OK    T1 estadoCuentaCita: no cerrada, saldo 0, servicioCancelado
OK    T12 bitácora con código y sin nombre
OK    T4 repetir: 'ya estaba cancelado'
OK    T5 todas las acciones rechazan sobre el servicio cancelado
OK    T4/T5 conteos por tabla idénticos tras los rechazos
OK    T2 el pago cortado sale como ajuste negativo en el próximo corte
OK    T2 conservado: salidas vigentes, stock igual, inventario_devuelto 0
OK    T2 el detalle del corte muestra el ajuste
OK    T2 el corte K2 registra el ajuste de −300
OK    T3 hay 2 pagos vigentes (anticipo + pago)
OK    T3 ambos cancelados
OK    T3 sin productos: inventario_devuelto NULL
OK    T3 estatus_pago congelado ('parcial' sigue igual aunque se cancelaron sus pagos; orden servicio→pagos)
OK    T3 pagos sin cortar cancelados: salen del pendiente sin generar ajuste (neto cero)
OK    T4 PIN malo, pagos que cambiaron y sin decisión de inventario: rechazan
OK    T4 conteos idénticos
OK    T4 servicio abierto: 'no está cerrado'
OK    T5b pago con fuente ≠ dinero: rechaza sin cambios
OK    T10 una falla al final revierte todo
OK    T7 legado: se cancela y estatus_pago sigue 'cancelado'
OK    T8 la operación informa las 2 fotos que no pudo quitar del disco (CSC-M1)
OK    T8 notas vaciadas y filas de fotos borradas
OK    T8 archivos fuera de la carpeta de datos: no se tocan y queda constancia
OK    T9 ningún mantenimiento sugerido viene de un servicio cancelado
OK    T9 no es vacía: 5 servicio(s) cancelado(s) tenían fecha de mantenimiento sugerida
OK    T11 descuento 'aplicado' y caché sin cambio
OK    T6 lote bloqueado: recibe su cantidad y sigue bloqueado
OK    T6 lote caducado: recibe su cantidad
OK    T6 y lo devuelto a un lote caducado no cuenta como stock vendible
OK    T8b la foto desaparece del disco y de la BD
OK    T8b el comprobante sigue en disco y en la BD
OK    AC-008 + condición 7b/7c: invariantes en 0 [0,0,0,0,0,0]
  servicios cancelados en la corrida: 8
todas pasan
```

## Respaldo real (2026-12-01): 0004 a 0010 sobre una copia

Respaldo automático diario de la cabina del **2026-11-05**: 19 clientas reales, migraciones 0000–0003 aplicadas, servicio más reciente del mismo día. Se tomó una copia fuera del repo y se migró con el `migrate()` real de la app (`initDb`). Solo conteos:

```text
ANTES:   servicios 27  citas 30  productos 93  clientas 19  salidas 1  lotes 92  cortes 5  archivos 0
migrate OK; junto a la base queda cabina_antes_de_migrar_<fecha>.sqlite3
DESPUÉS: servicios 27  citas 30  productos 93  clientas 19  salidas 1  lotes 92  cortes 5  pagos 21
__drizzle_migrations: 11
PRAGMA integrity_check: ok | PRAGMA foreign_key_check: 0 filas
0010: 4 columnas nullable sin default | cancelado_por -> usuarios|SET NULL | cancelados: 0 | FK pagos -> servicios_realizados: 1
0009: notnull|default = 1|false | marcados: 0
7b citas con más de un servicio: 0 | 7c caché de descuentos distinta: 0
AJC-M2 cortes cuyo total no cuadra con su detalle: 0 | cortes sin pagos ligados: 0
DDP-M2/M1 (al desplegar | total sin detalle | detalle sin renglón): 0 | 0 | 0
grupos de pagos que se marcarían "¿Repetido?": 0
pares de citas vivas de la misma clienta el mismo día: 1
```

**Límite:** el respaldo es de antes de que la cabina instalara la v0.2.0 (2026-11-09). No contiene el uso real posterior: los cortes con la liga por pago y la cita duplicada del incidente. La instalación vuelve a hacer su propio respaldo antes de migrar.

**Lectura del último renglón:** al 5 de noviembre ya había un par de citas vivas de la misma clienta el mismo día. El detalle de esas citas mostrará el aviso nuevo. Puede ser legítimo; lo revisa la cosmetóloga.

## Lo que estas pruebas NO prueban (dicho para no sobrevenderlas)

- **T3, neto cero en el corte siguiente.** La aserción "el corte siguiente no cuenta los cancelados antes de cortar" no corrió: tras T2 no quedaba nada que cortar y `registrarCorte` rechaza un corte vacío. Lo que sí se afirma es que salen del pendiente sin generar ajuste. Que el corte los ligue por ambos lados está probado en la evidencia AJC: `historial … 90/90`, con el caso #2 de la auditoría AJC.
- **T6, "no cuenta como stock vendible".** La aserción es débil: también pasa si la segunda salida no era de tipo venta. Lo fuerte es que cada lote recibe su cantidad y que el bloqueado sigue bloqueado.
- **T1 con una salida repartida en dos lotes:** no se armó ese caso. La reversa usa `cancelarSalidaEnTx` por folio, la misma de la cancelación de inventario (evidencia 2026-11-04).
- **La interfaz:** no se ejecutó a mano.

## Pendiente

- **`APPLIED-MIGRATIONS.md`:** se agregan las filas cuando la instalación abra con v0.3.0 (`__drizzle_migrations` = 11 en un respaldo posterior).
- **Prueba de la interfaz (CSC-A2, punto 7).** El dueño decidió el 2026-12-01 que la cosmetóloga revise la versión publicada y que los fallos se atiendan con un release correctivo.
- **Después del release:** la cosmetóloga cancela el servicio duplicado del incidente con "Cancelar servicio…" (motivo "Cita duplicada").

## Verificación de contrato

`npm run typecheck` y `npm run build`: verdes el 2026-12-01, con el árbol completo de v0.3.0.
