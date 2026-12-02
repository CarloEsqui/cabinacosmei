# Gate 001 — Architecture Gate: Cancelar servicio cerrado (CIT-C1) (2026-12-01)

**Fecha:** 2026-12-01 · **Diseño evaluado:** [spec-cancelar-servicio-cerrado-2026-12-01.md](spec-cancelar-servicio-cerrado-2026-12-01.md)
(§2 problema, §5 alcance, §6 requisitos, §7 reglas, §10 datos, §11 autorización, §15 restricciones,
§17 decisiones del dueño Q-001…Q-003, §18 criterios, §21 diseño técnico).
**Repo:** `main` @ `b7df5dd` con el árbol de trabajo sin commitear (casilla "Se vende en mostrador"
y detalle del corte). Journal de migraciones hasta idx 8 (`0008_venta_mostrador`).
**Disparadores:** cambio de propiedad de datos (primer escritor de `servicios_realizados.estatus =
'cancelado'`, primer uso de `permitirLigadasAServicio`, un orquestador fuera de `cobros.ts` dispara
cancelaciones de pagos), cambio de BD en una tabla padre de cuatro FKs, API interna importante
(`saldoServicio`, `estadoCuentaCita`, `CitaRow`, `recalcularEstatusEnTx`), acoplamiento (una
transacción cruza cobros, inventario, citas y bitácora) y caro de revertir (no hay reactivación).
Superficies críticas: Dinero, Migraciones, PII.
**Método:** solo lectura. Leí `PROJECT.md`, el spec completo, `electron/services/{cobros,
serviciosRealizados,inventario,corte,citas,ventasMostrador,fichasClinicas,comprobantes}.ts`,
`electron/db/{schema,index}.ts`, `drizzle/0004` y `0008`, `drizzle/meta/_journal.json`,
`APPLIED-MIGRATIONS.md`, los filtros de `reportesFinanzas`, `reportesResumen`, `dashboard`,
`reportesServiciosDetalle`, `reportesClientesDetalle`, `reportesInventarioDetalle` y `reportesAgenda`,
los consumidores en `src/pages/agenda/{CitaDetalleModal,PagosDeCita}.tsx`, y las reglas heredadas
(COB-M1, COB-B4, DES-M1, VEN-M1, FIC-B7, grupo de salidas, Decisión C del plan). No se abrió ninguna
base real ni respaldo. No se ejecutó nada: ni build, ni arnés, ni `db:generate`. Sin PII.

```text
Architecture Gate
Decision:
PASS WITH CONDITIONS
Summary:
El diseño resuelve el problema de §2 y nada más: una reversa completa, atómica y sin borrado de un
servicio cerrado, que es lo que pide la Decisión C del plan. Reutiliza las piezas que ya existen
(cancelarPagoEnTx, cancelarSalidaEnTx con permitirLigadasAServicio, la liga del corte) y copia el
patrón de ventasMostrador.cancelarVenta. Verifiqué en código que el orden de la transacción es
correcto, que el corte ya convierte un pago cortado en ajuste y uno sin cortar en neto cero sin
cambios, que la reversa de inventario no consulta `productos` (no choca con la 0009), y que todos
los lectores agregados de `servicios_realizados` filtran `estatus = 'cerrado'`. Ratifico el
reemplazo de la rama "cancelar descuentos" de DES-M1 por el documento congelado de VEN-M1. No hay
ninguna condición de FAIL del canon. Hay ocho condiciones: una decisión del dueño sin registro
escrito, la secuencia de migraciones (la 0009 todavía no existe como archivo), dos guardias que
faltan, una definición de saldo que no falla cerrado, y un hueco de PII con las notas del servicio
cancelado.
Blocking Issues:
Ninguno.
Conditions:
1. Antes de implementar: las "decisión 1" y "decisión 2" del dueño que citan FR-002, FR-003 y FR-005
   quedan escritas y fechadas en §17 del spec (cancelar todos los pagos vigentes, incluidos los
   anticipos ya aplicados; preguntar por el inventario cada vez, una sola pregunta por ticket). Hoy
   §17 solo registra Q-001…Q-003, y la Decisión C del plan (plan-accion:109-111) dice que las
   salidas se revierten, sin la opción de conservarlas. Verificar:
   `grep -n "Decisión 1\|Decisión 2" .notes/spec-cancelar-servicio-cerrado-2026-12-01.md` muestra
   ambas en §17 con fecha. Si el dueño decide otra cosa, este Gate se vuelve a correr.
2. Antes de generar la 0010: existe `drizzle/0009_*.sql` con su entrada idx 9 en el journal y su
   snapshot, y contiene solo la columna `productos.se_vende_mostrador`. Hoy `schema.ts` ya tiene
   la columna pero no hay archivo 0009: `db:generate` metería las cinco columnas en una sola
   migración. Después, la 0010 cumple:
   `grep -v '^--' drizzle/0010_*.sql | grep -c "ALTER TABLE \`servicios_realizados\` ADD"` → 4;
   `grep -v '^--' drizzle/0010_*.sql | grep -c "__new_\|DROP TABLE\|UPDATE \|INSERT \|productos"` → 0;
   `when` de idx 8 < idx 9 < idx 10 en `drizzle/meta/_journal.json`.
3. Antes del release: la 0009 y la 0010 se aplican sobre una copia del respaldo real y la evidencia
   registra solo conteos: `PRAGMA integrity_check` = ok; `PRAGMA foreign_key_check` vacío; conteo de
   `servicios_realizados` igual antes y después; `COUNT(*) WHERE cancelado_at IS NOT NULL` = 0;
   existe el archivo `cabina_antes_de_migrar_*`. Además
   `SELECT "on_delete" FROM pragma_foreign_key_list('servicios_realizados') WHERE "from" = 'cancelado_por'`
   devuelve `SET NULL`, o el spec declara que se acepta `NO ACTION` como en la 0004
   (`0004_cancelacion_inventario.sql:71,75` salió sin `ON DELETE`).
4. `saldoServicio` no recibe el estatus como parámetro opcional: un lector que no lo pase no debe
   compilar (misma convención que `MontosTicket`, Gate de descuentos, condición 4). Con el estatus
   opcional, `obtenerDetalle` (`serviciosRealizados.ts:499`) y `citas.ts:36` devolverían el total
   como saldo de un servicio cancelado cuyo `estatus_pago` quedó congelado en `pendiente` o
   `parcial`. Verificar: `npm run typecheck` en verde y
   `grep -rn "saldoServicio(" electron` muestra el estatus en cada llamada; T1 comprueba
   `obtenerDetalle(...).saldoPendiente = 0` para el servicio cancelado.
5. §21.4 y la fila T5 del arnés agregan dos guardias que hoy faltan:
   a) `citas.descartarMantenimiento` (`citas.ts:404-416`) escribe `proxima_cita_sugerida` sin mirar
      el estatus; sobre un servicio cancelado rompe FR-004 (campo congelado). Debe rechazar.
   b) `cancelarServicioCerradoEnTx` rechaza si algún pago vigente tiene `fuente <> 'dinero'`. El
      corte solo entiende dinero y la Parte B aún no define esa reversa; debe fallar cerrado, no
      cancelar en silencio.
   Verificar: T5 incluye `descartarMantenimiento` y un pago de prueba con otra `fuente`; ambos
   rechazan y el conteo de filas no cambia.
6. PII (superficie crítica): el spec declara por escrito qué pasa con las notas (`observaciones`) y
   las fotos de un servicio cancelado después de cancelarlo. Con el diseño actual quedan en BD y en
   disco, no se ven en ninguna pantalla (`CitaDetalleModal.tsx:87,169-178` solo las muestra con
   `servicioRealizadoId`, que será NULL), `actualizarObservacionesServicio` rechaza
   (`serviciosRealizados.ts:520`) y `borrarFicha` borra las fotos pero conserva las notas. Es decir:
   notas de salud sin camino para consultarlas ni vaciarlas. Verificar: el spec tiene, en §10 o §17,
   o un camino de borrado con su fila en el arnés, o el riesgo aceptado por el dueño con fecha.
7. La evidencia de implementación incluye el censo de lectores y dos invariantes nuevos, todos en 0:
   a) salida de `grep -n "from(serviciosRealizados)\|Join(serviciosRealizados" -r electron/services`
      con cada línea clasificada como "filtra cerrado" o "por id, permitido"; cualquier lector
      agregado sin filtro es rechazo.
   b) `SELECT COUNT(*) FROM (SELECT cita_id FROM servicios_realizados WHERE cita_id IS NOT NULL GROUP BY cita_id HAVING COUNT(*) > 1)`
      = 0 en el arnés y en la copia del respaldo. No hay índice único en `cita_id`
      (`schema.ts:272`) y el join de `listarCitas` con `IN ('cerrado','cancelado')` duplicaría la
      cita.
   c) caché de descuentos igual a la suma de descuentos `aplicado`, también en cancelados:
      `SELECT COUNT(*) FROM servicios_realizados s WHERE ABS(s.descuento_servicio + s.descuento_productos - COALESCE((SELECT SUM(d.monto) FROM descuentos_servicio d WHERE d.servicio_realizado_id = s.id AND d.estatus = 'aplicado'), 0)) > 0.005`
      = 0.
8. Antes de integrar: T1–T12 y AC-008 corridos en el arnés y registrados en
   `.notes/evidencia-cancelar-servicio-cerrado-<fecha>.md` (solo conteos, montos y códigos);
   `npm run typecheck` y `npm run build` en verde; auditoría de superficie crítica (Dinero,
   Migraciones, PII) respondida con evidencia; y `spec-descuentos-2026-11-06.md` lleva un addendum
   que diga que DES-M1 se cumple en CIT-C1 por documento congelado (este Gate), no cancelando
   descuentos. Verificar: `grep -n "CIT-C1" .notes/spec-descuentos-2026-11-06.md` muestra el
   addendum; existe el archivo de evidencia con las 12 filas y los invariantes en 0.
Key Risks:
- Irreversible por diseño (BR-006): un pago cancelado no se descancela y el stock devuelto se puede
  vender de inmediato. La única defensa es la confirmación de FR-005 más el PIN.
- "No, se usaron" tampoco tiene vuelta: las salidas quedan `vigente` ligadas a un servicio
  cancelado y Movimientos las seguirá rechazando (`inventario.ts:745-747`). Un error ahí solo se
  corrige con una entrada de ajuste.
- `estadoCuentaCita` devolverá `cerrada: false` para un servicio cancelado. `PagosDeCita.tsx:80,
  101-103,118` usa `cerrada` para decidir si pinta el ticket y rotula "Anticipos": sin tratar el
  tercer estado, un servicio cancelado sin pagos no mostraría nada. No hay AC para la vista de
  FR-007; conviene una prueba manual de tres casos (pago cancelado antes, cero pagos, con descuento).
- La guardia de congelado en `recalcularEstatusEnTx` depende del orden (paso 4 antes del 5). T2
  lo cubre (`estatus_pago` sigue `pagado`); un reordenamiento futuro lo rompería sin error.
- Cancelar cambia reportes de meses cerrados (BR-009) y la cita pasa de "Asistió" a "Cancelada" en
  el reporte de agenda. Qué registros cuentan fiscalmente sigue pendiente con el contador
  (PROJECT.md, CFF art. 30).
- Interacción con la 0009: todos los productos arrancan sin marcar. Si se cancela por "Error al
  capturar" y se vuelve a cerrar en otra cita, `cerrarCita` rechazará los productos vendidos que no
  estén marcados. Es la regla nueva, con mensaje claro, pero aparecerá justo después del release.
- Las referencias de línea del spec a `serviciosRealizados.ts` están desplazadas unas 16 líneas por
  el cambio de la 0009 (por ejemplo `:290` hoy es `:306`). Ambos cambios tocan `cerrarCita`,
  `schema.ts`, `shared/schemas.ts`, `shared/types.ts` y el contrato IPC.
- La instalación real sigue sin filas verificadas en `APPLIED-MIGRATIONS.md` (0000–0003 pendientes,
  0004–0008 sin fila). El spec condiciona el release a la fila de la 0008.
Accepted Trade-offs:
- Descuentos `aplicado` y cachés congeladas en un servicio cancelado (reemplazo de DES-M1,
  ratificado abajo).
- `estatus_pago` congelado con el valor que tenía; deja de ser "derivado" para un cancelado
  (desvío de COB-B4 declarado en §21.6, mismo criterio que la venta cancelada).
- Sin CHECK en `estatus` (convención de 0004–0008); el valor nuevo vive en zod y en código.
- Lo vendido que se conserva sigue contando como salida tipo venta en inventario (Q-002).
- Fotos y notas ocultas de la ficha y conservadas (Q-003), sujeto a la condición 6.
- Una sola pregunta de inventario por ticket; sin cancelación parcial ni reactivación.
- Migración aditiva en vez de guardar motivo y decisión solo en bitácora (Q-001).
Recommended Next Step:
Carlos registra en §17 las decisiones 1 y 2 y resuelve la condición 6. Se genera y commitea la 0009
sola. Con eso, engineering implementa CIT-C1, genera la 0010 y corre el arnés; la auditoría de
superficie crítica va antes del PR.
```

## Análisis de soporte

### Entradas requeridas

| Entrada | Estado |
|---|---|
| Problema | §2, con incidente real descrito sin PII |
| Especificación | §1–§20 |
| Arquitectura existente | Inspeccionada en el repo (ver Método) |
| Diseño propuesto | §21 |
| Restricciones | §15 y PROJECT.md |
| Decisiones del dueño por escrito | Q-001…Q-003 sí (§17, 2026-12-01). Las "decisión 1" y "decisión 2" que citan FR-002/FR-003/FR-005 no tienen registro: condición 1 |

Evalué tomando FR-002 y FR-003 como la intención del dueño tal como la transcribe el spec. Si al
registrarlas cambia alguna, el veredicto no vale para esa parte y el Gate se repite.

### Las diez dimensiones

1. **Alineación con el problema.** Bien. Cubre el incidente (AC-001: pago ya cancelado, inventario
   doble) y la reversa completa de la Decisión C. No agrega "Reabrir" ni edición.
2. **Encaje con el sistema.** Bien. Mismo esqueleto que `cancelarVenta`
   (`ventasMostrador.ts:215-260`): PIN fuera, estado dentro de la transacción, documento primero,
   pagos por `cancelarPagoEnTx`, salidas por folio con `s.folio ?? s.id`. Datos de cancelación en
   el documento, como `ventas_mostrador`, `pagos` y salidas.
3. **Límites.** Claros: `serviciosRealizados.ts` orquesta y es dueño del estatus; `cobros.ts` sigue
   siendo el único escritor y lector de `pagos`; `inventario.ts` resuelve el grupo de salidas. Un
   punto débil: `saldoServicio` con estatus opcional (condición 4).
4. **Acoplamiento.** Sin dependencias nuevas de dirección. La transacción cruza cuatro módulos, lo
   mismo que ya hace `cerrarCita`. El acoplamiento por orden (paso 4 antes del 5) queda como riesgo.
5. **Modelo de datos.** Cuatro columnas nullable, sin backfill, sin recrear la tabla padre. Correcto
   no recrearla: `pagos` y `descuentos_servicio` apuntan con `restrict`
   (`0008_venta_mostrador.sql:151,185`) y `migrate()` corre con `foreign_keys = ON`
   (`electron/db/index.ts:19,26`). `respaldarAntesDeMigrar` cubre la copia previa. Pendiente la
   secuencia 0009 → 0010 (condición 2) y el `ON DELETE` real (condición 3).
6. **Seguridad.** Modelo explícito: PIN verificado en el main antes de la transacción, motivo
   obligatorio, zod en el IPC, bitácora por códigos. Sin roles nuevos. Hueco de PII en notas y fotos
   (condición 6).
7. **Escalabilidad.** No aplica: una cabina, decenas de filas por transacción.
8. **Modos de fallo.** Todo o nada en una transacción síncrona. Doble clic y concurrencia: el
   estatus se relee dentro de la transacción y `pagosEsperados` protege lo confirmado; el proceso
   main es único y better-sqlite3 serializa. Faltan dos fallos intencionales (condición 5).
9. **Reversibilidad.** La migración es aditiva y barata. La operación es difícil de revertir por
   diseño; por eso la evidencia exigida es el arnés completo más invariantes (condiciones 7 y 8).
10. **Complejidad.** La mínima que cumple. La alternativa sin migración se descartó con razón: el
    detalle tendría que leer bitácora, sin precedente.

### Puntos que se pidió revisar

**Orden de la transacción.** Verificado contra el código:
- Paso 4 antes del 5 es necesario: `cancelarPagoEnTx` llama a `recalcularEstatusEnTx`
  (`cobros.ts:590`), que hoy reescribe `estatus_pago` (`:372-378`). Con el servicio ya `cancelado`
  y la guardia nueva, no escribe.
- La comparación de `pagosEsperados` (paso 2) y la decisión de inventario (paso 3) van antes de
  cualquier escritura.
- Paso 6: `cancelarSalidaEnTx` falla el grupo entero si alguna fila ya estaba cancelada
  (`inventario.ts:744`). Como las salidas ligadas a un servicio no se pueden cancelar por otro
  camino, un grupo es todo vigente o todo cancelado; el paso 3 solo toma vigentes.
- El paso 8 no escribe nada; cumple COB-B4 a la letra y sirve de punto único si algún día se
  descongela.

**Ajustes del corte.** `calcularPendiente` (`corte.ts:43-62`) y `ligarPagosACorteEnTx`
(`cobros.ts:408-428`) ya hacen lo que dice §9, sin cambios: pago cortado y luego cancelado es ajuste
negativo en el siguiente corte; pago sin cortar sale del pendiente y en el próximo corte queda con
`corte_id = corte_cancelacion_id` (neto cero). Los cortes pasados guardan su total en su propia fila.
El detalle por pago del árbol de trabajo (`corte.ts`, `filasDetalle`) une el servicio sin filtrar
estatus, así que seguirá mostrando de quién era el pago cancelado. Consistente.

**No cancelar descuentos ni cachés (DES-M1 frente a VEN-M1): se ratifica.** Razones:
- DES-M1 ofrecía dos ramas (cancelar descuentos, o recalcular `total_productos` y reaplicar) para
  proteger un invariante: que un descuento no quede vigente sobre ventas que ya no existen. Fue
  escrito antes de que el dueño decidiera VEN-M1 (decisión B (a) de la auditoría de la venta): un
  documento cancelado conserva su neto.
- Cancelar los descuentos pondría la caché en 0 y el ticket cancelado mostraría el bruto, que es
  exactamente el defecto que VEN-M1 corrigió en la venta.
- El invariante se cumple por otro camino, verificado: `descuentosDelRango` une con
  `estatus = 'cerrado'` (`cobros.ts:897`); `aplicarDescuento` y `quitarDescuento` rechazan lo que no
  esté `cerrado` (`:837`, `:874`); ningún lector de ventas, cartera o margen ve un cancelado.
- No se rompe ningún invariante almacenado: al no tocar nada, la caché sigue siendo la suma de los
  descuentos `aplicado` (condición 7c lo mide).
- Costo: el texto literal de DES-M1 deja de ser verdad con inventario devuelto (descuento de
  productos `aplicado` sobre salidas `cancelada`). Se acepta porque el documento entero está anulado;
  la condición 8 exige dejarlo escrito en el spec de descuentos.

**Migración sin recrear `servicios_realizados`.** Correcto y obligatorio (dimensión 5). El grep duro
de §21.2 es la verificación adecuada; la condición 2 lo amplía para la 0009.

**Anticipos de la cita.** Al cerrar, `aplicarAnticiposEnTx` liga todos los anticipos cobrados al
servicio (`cobros.ts:383-398`) y `registrarAnticipo` rechaza citas que no estén programadas o
confirmadas (`:512`). Por eso el conjunto "de la cita sin servicio" del paso 2 es vacío en la
práctica y la inclusión es solo defensiva. El anticipo cancelado conserva `cita_id`, así que
`citaTienePagos` sigue impidiendo borrar la cita. "Anticipos sin aplicar" del corte no cambia
(`corte.ts:64-68` exige `servicio_realizado_id IS NULL`). AC-003 lo cubre.

**Lectores de `servicios_realizados`.** Censo de hoy:

| Lector | Filtro | Resultado |
|---|---|---|
| `cobros.saldosPorCliente` `:131` | cerrado | excluye |
| `cobros.descuentosDelRango` `:897` | cerrado | excluye |
| `reportesFinanzas` `:86`, `:144` | cerrado | excluye |
| `reportesResumen` `:61`, `:226` | cerrado | excluye |
| `dashboard` `:29` | cerrado | excluye |
| `reportesServiciosDetalle` `:38` | cerrado | excluye |
| `reportesClientesDetalle` `:64` | cerrado | excluye |
| `citas.listarMantenimientosNoProgramados` `:365` | cerrado | excluye |
| `fichasClinicas.listarTratamientos` `:274` | cerrado | excluye |
| `citas.listarCitas` `:92` | cerrado | cambia según §21.4 |
| `cobros.estadoCuentaCita` `:610` | cerrado | cambia según §21.4 |
| `serviciosRealizados.obtenerDetalle` | por id | cambia según §21.4 |
| `comprobantes.listarComprobantesCita` `:126` | por cita | sigue listando (intencional) |
| `fichasClinicas.borrarFicha` `:503-508` | por clienta, sin estatus | sigue borrando fotos (intencional) |
| `corte.filasDetalle` (árbol de trabajo) | join por pago | sigue mostrando (intencional) |
| `citas.descartarMantenimiento` `:404` | por id, **escribe** | falta guardia (condición 5a) |
| `fichasClinicas.fotosServicio`, `quitarFoto`, `miniatura`, `vistaFoto` | por id | sin guardia; inalcanzables desde la UI (condición 6) |

`citas.servicio_origen_id` no lo lee ni lo escribe ningún servicio hoy; no hay efecto.

**Idempotencia y concurrencia.** Suficiente: "ya cancelado" y "no cerrado" dentro de la transacción;
`cerrarCita` pasa a rechazar todo lo que no sea `abierto`; `abrirCierre` deja de devolver el
servicio cancelado; `reactivarCita` y `eliminarCita` ganan guardia. Confirmé que sin la guardia de
`eliminarCita` un servicio cancelado sin pagos, con salidas canceladas y sin archivos llegaría al
`delete` de `citas.ts:310`.

**Conflicto con la 0009 (fuera de este Gate).** No hay conflicto de lógica: `cancelarSalidaEnTx`
(`inventario.ts:714-795`) solo consulta salidas y lotes, nunca `productos.activo` ni
`se_vende_mostrador`, así que devolver al inventario productos que ya no están marcados para venta
funciona. Hay dos fricciones, ya listadas: la 0009 no existe aún como archivo de migración
(condición 2) y volver a cerrar un ticket cancelado exigirá marcar sus productos vendidos.

### Lo que este veredicto no cubre

- La casilla "Se vende en mostrador" y su migración 0009: no se evaluaron.
- La Parte B (tarjetas de regalo y cupones): su Gate debe definir la reversa de un pago con
  `fuente <> 'dinero'`; hasta entonces aplica la condición 5b.
- La UI se revisó solo donde consume contratos que cambian; no se evaluó contra
  `docs/DISENO_BELLORA.md`.
- No se ejecutó el arnés ni se abrió ninguna base: todo lo afirmado sale de leer el código.
