# Auditoría — Cancelar servicio cerrado (CIT-C1), implementación sin commitear — 2026-12-01 (CSC-*)

**Scope:** el delta sin commitear del árbol de trabajo sobre `main` @ `b7df5dd` que implementa
CIT-C1: `electron/db/schema.ts` (4 columnas y el estatus `cancelado`),
`electron/services/serviciosRealizados.ts`, `cobros.ts`, `citas.ts`, `comprobantes.ts`,
`reportesFinanzas.ts`, `electron/ipc/index.ts`, `electron/preload.ts`, `shared/ipc-contract.ts`,
`shared/schemas.ts`, `shared/types.ts`, y la interfaz `src/pages/agenda/CancelarServicioPanel.tsx`
(nuevo), `CitaDetalleModal.tsx` y `PagosDeCita.tsx`. Contra: el spec
`.notes/spec-cancelar-servicio-cerrado-2026-12-01.md` (decisiones 1 a 3 del dueño en §17) y las
ocho condiciones de `.notes/gate-001-cancelar-servicio-cerrado-2026-12-01.md`. Superficies
críticas tocadas: Dinero, Migraciones, PII. **No** se auditó: la migración `0009` y la casilla
"Se vende en mostrador", el detalle por pago del corte (`corte.ts`, `src/components/corte/`), el
addendum de la ficha clínica, ni la interfaz contra `docs/DISENO_BELLORA.md`. La migración `0010`
**no existe todavía**: se evaluó el cambio de `schema.ts` y lo que su verificación debe confirmar.

**Method:** solo lectura. Inspección de código con `git diff`, `grep` y `sed`; lectura crítica del
arnés ya corrido (`pruebaD.ts` y `salida-d.txt`, en el scratchpad de la sesión, fuera del repo) y
comparación byte a byte de sus migraciones contra `drizzle/` del repo; lectura de los snapshots de
drizzle; `npm run typecheck` (no escribe nada) corrido en esta auditoría: verde. No se corrió
`npm run build` (escribe artefactos), ni `db:generate`, ni el arnés, ni la app. No se abrió ninguna
base de datos.

**PII declaration:** la auditoría no tocó datos personales. No se consultó ninguna base ni
respaldo. Este reporte no contiene nombres, teléfonos ni contenido de notas; las personas
aparecen solo por rol.

**State as of:** 2026-12-01, árbol de trabajo posterior a la corrida del arnés (salida fechada
16:20 hora local). Journal de migraciones hasta idx 9 (`0009_productos_se_venden`, `when`
1796158384369 = 2026-12-01 20:53 UTC).

---

## 1. Executive summary

Veredicto: **la lógica implementada cumple el spec y las condiciones 1, 4, 5, 6 y 7 del Gate; el
cambio NO es integrable todavía** por dos hallazgos altos: falta la migración `0010` (CSC-A1) y la
evidencia exigida por la condición 8 está incompleta (CSC-A2). Ningún hallazgo crítico: no encontré
pérdida irreversible de dinero, ningún `DELETE` de documento contable, ni un cobro o saldo mal
calculado.

Conteo: **C 0 · A 2 · M 2 · B 5**.

1. **La transacción es CORRECTA y está en el orden del spec (§21.3).** Todo ocurre dentro de un
   solo `db.transaction` (`serviciosRealizados.ts:688`): validaciones sin escribir (`:589-611`),
   servicio primero (`:630-641`), pagos (`:644`), inventario (`:647-653`), cita (`:656-657`),
   recálculo (`:660`), filas de fotos (`:663`) y bitácora (`:670-680`). El servicio se congela antes
   de cancelar pagos, así que `recalcularEstatusEnTx` no reescribe `estatus_pago`
   (`cobros.ts:378-380`).
2. **El PIN se verifica en el main, antes de la transacción** (`serviciosRealizados.ts:685`), y el
   canal IPC valida con zod (`electron/ipc/index.ts:298-300`, `shared/schemas.ts:314-322`).
3. **La carrera de `pagosEsperados` está cubierta y falla cerrada** (`:599-602`): compara tamaño y
   pertenencia, dentro de la transacción y antes de cualquier escritura.
4. **La fuente distinta de dinero falla cerrada** (`:596-598`, condición 5b), antes de escribir.
5. **Nada de dinero se borra.** No hay `delete` nuevo de pagos, salidas, servicios ni descuentos
   (censo de escritores en §2). El único `delete` es el de filas de fotos del tratamiento
   (Decisión 3), filtrado por categoría (`:616-626`): los comprobantes no entran.
6. **Los pagos ya cortados salen como ajuste** sin tocar `corte.ts`: `cancelarPagoEnTx` solo marca
   el pago (`cobros.ts:590-598`), `calcularPendiente` lo lee como ajuste (`corte.ts:51-62`) y
   `ligarPagosACorteEnTx` le pone el corte de cancelación (`cobros.ts:418-432`).
7. **El censo de lectores (condición 7a) no tiene ningún "PROBLEM"** (§4.2): todo lector agregado
   de `servicios_realizados` filtra `estatus = 'cerrado'`.
8. **`saldoServicio` exige el estatus en el tipo** (`cobros.ts:98-104`, condición 4): las ocho
   llamadas lo pasan y `npm run typecheck` está verde.
9. **Las guardias de FR-008 existen en el main** para las trece acciones del spec más
   `descartarMantenimiento` (tabla en §2.3). La interfaz no ofrece ninguna acción que el servidor
   rechace.
10. **CSC-A1 — No existe `drizzle/0010_*.sql`.** `schema.ts` ya declara las columnas y el código
    las lee con `select()` completo. Un build de este árbol sin la `0010` rompe el cierre de citas
    y el detalle de pagos en la instalación real. Ni `typecheck` ni `build` lo detectan.
11. **CSC-A2 — La evidencia no prueba lo que el Gate pidió.** Falta T6; T9 es vacío; T2 no afirma
    `estatus_pago` congelado ni el corte K2; T8 solo prueba el camino donde el archivo NO se borra;
    el arnés corrió con una `0010` escrita a mano; no existe el archivo de evidencia; la interfaz
    nunca se ejecutó.
12. **CSC-M1 y CSC-M2** son de la superficie PII y de la vista de solo lectura (§5 y §6).

## 2. How the system actually works (reference)

### 2.1 La cancelación

```
IPC serviciosRealizados:cancelar            electron/ipc/index.ts:298-300 (zod + usuarioActualId)
  cancelarServicioCerrado                   serviciosRealizados.ts:684-699
    verificarPin  (fuera de la tx)          :685   auth.ts:46-55 (scrypt + timingSafeEqual)
    hoy = fechaLocalIso()                   :687
    db.transaction → ...EnTx                :688
      leer servicio; ya cancelado / no cerrado → error        :587-590
      vigentes = pagosVigentesDeServicio    :594   cobros.ts:1190-1202
      fuente <> 'dinero' → error            :596-598
      vigentes <> pagosEsperados → error    :599-602
      salidas vigentes sin decisión → error :605-612
      leer fotos (foto_antes / foto_despues):616-626
      UPDATE servicio: cancelado, datos de cancelación, observaciones = NULL   :630-641
      por cada pago: cancelarPagoEnTx       :644   cobros.ts:586-608
      si devolver: una salida por folio → cancelarSalidaEnTx   :647-653   inventario.ts:714-795
      UPDATE cita: cancelada                :656-657
      recalcularEstatusEnTx (no escribe)    :660   cobros.ts:378-380
      DELETE filas de fotos                 :663   archivos.ts:117-122
      bitácora servicio_cancelado           :670-680
    borrarArchivosFisicos (después del commit) :689   archivos.ts:128-145
    si falló alguno: bitácora fotos_servicio_no_borradas   :690-698
```

Saldo de un servicio cancelado = 0 por definición (`cobros.ts:102`). `estatus_pago`, `precio`,
`total_productos` y las cachés de descuento no se escriben en ningún paso.

**Diseño (no es bug):**
- La cita pasa de "Asistió" a "Cancelada" y los reportes cambian hacia atrás (BR-009).
- Con "No, sí se usaron" las salidas quedan `vigente` y lo vendido sigue contando como salida tipo
  venta en inventario (Q-002).
- Los descuentos quedan `aplicado` y las cachés congeladas (VEN-M1; addendum en
  `spec-descuentos-2026-11-06.md:350`).
- Las notas y las fotos se borran al cancelar (Decisión 3). Es irreversible; los respaldos previos
  las conservan.
- No hay reactivación.

**Bugs o huecos:** los hallazgos de §5.

### 2.2 Escritores (censo)

`grep "update(citas)|update(serviciosRealizados)|delete(...)|update(pagos)"` sobre `electron/`:
- `update(pagos)` sigue viviendo solo en `cobros.ts` (`:347`, `:395`, `:418`, `:429`, `:433`, `:590`).
  La regla BR-002 se cumple: el orquestador llama a `cancelarPagoEnTx`.
- `delete(serviciosRealizados)` solo en `citas.ts:326` (`eliminarCita`), ahora detrás de la guardia
  `:306-308`.
- Escritores de `servicios_realizados.estatus = 'cancelado'`: uno solo, `serviciosRealizados.ts:630`.
- `delete(archivos)` solo en `archivos.ts:120`.

### 2.3 Guardias sobre un servicio cancelado o su cita (FR-008)

| Acción | Dónde rechaza | Motivo del rechazo |
|---|---|---|
| Cancelar otra vez | `serviciosRealizados.ts:589` | estatus `cancelado`, dentro de la tx |
| `abrirCierre` | `serviciosRealizados.ts:114` | guardia nueva |
| `cerrarCita` | `:194` y `:313` (dentro de la tx) | solo `abierto` se cierra |
| `registrarAbono` | `cobros.ts:469` | estatus distinto de `cerrado` |
| `aplicarDescuento` | `cobros.ts:860` | idem |
| `quitarDescuento` | `cobros.ts:897` | idem |
| `registrarAnticipo` | `cobros.ts:521-523` | la cita está `cancelada` |
| `subirFoto` | `fichasClinicas.ts:311` | estatus distinto de `cerrado` |
| `actualizarObservacionesServicio` | `serviciosRealizados.ts:546` | idem |
| `subirComprobanteServicio` | `comprobantes.ts:33-34` | guardia nueva |
| `reactivarCita` | `citas.ts:264-266` | guardia nueva |
| `eliminarCita` | `citas.ts:306-308` | guardia nueva, dentro de la tx |
| `cambiarEstadoCita` | `citas.ts:231-233` | la cita está `cancelada` |
| `actualizarCita` (reagendar) | `citas.ts:156-158` | idem |
| `descartarMantenimiento` | `citas.ts:423-425` | guardia nueva (condición 5a) |

Cuatro de ellas (`quitarDescuento`, `subirFoto`, `registrarAnticipo`,
`actualizarCita`) se verificaron leyendo el código; el arnés no las ejercita (CSC-A2).

### 2.4 Interfaz

- El botón "Cancelar servicio…" vive solo en `CitaDetalleModal.tsx:256-275` y solo cuando
  `estaCerrada` (`:88`). Ese modal es el detalle compartido por Agenda lista (`Lista.tsx:396`),
  Calendario (`Calendario.tsx:374`), Clientes (`Clientes.tsx:648`), Dashboard (`Dashboard.tsx:420`)
  y Corte (`src/components/corte/PagosDelCorte.tsx:102`). La regla "acciones donde se trabaja" se
  cumple: las filas de la lista solo ofrecen Cerrar y Cobrar (`Lista.tsx:487-499`), nada que un
  servicio cancelado pueda recibir.
- El panel lista los pagos que se cancelarán con su total (`CancelarServicioPanel.tsx:90-116`),
  obliga a elegir inventario cuando hay productos, sin preselección (`:35`, `:58`, `:118-146`),
  avisa de notas y fotos (`:148-155`), pide motivo y PIN (`:157-196`) y deshabilita el botón
  mientras guarda (`:202`).
- Con servicio cancelado: sin "Reactivar" ni "Eliminar" (`CitaDetalleModal.tsx:93`, `:277-299`),
  sin abono, anticipo ni descuento (`PagosDeCita.tsx:76-79`), sin subir comprobante (`:186`), sin
  notas ni fotos (`CitaDetalleModal.tsx:193`), sin "Debe" ni "Cobrar" (`Lista.tsx:38`,
  `Clientes.tsx:663`; `citas.ts:64-65` deja `servicioRealizadoId` en null).
- Al terminar, el panel cierra el modal (`CitaDetalleModal.tsx:273`), así que ninguna sección queda
  mostrando una fila vieja. El detalle del corte se refresca por prefijo de llave
  (`PagosDeCita.tsx:38-40`; `Corte.tsx:33`, `:297`).

## 3. Data origin

| Data | Origin | Status |
|---|---|---|
| `servicios_realizados.cancelado_at`, `motivo_cancelacion`, `cancelado_por`, `inventario_devuelto` | `schema.ts:296-301`; migración `0010` aún sin generar | PROBLEMA: columnas declaradas sin migración (CSC-A1) |
| `servicios_realizados.estatus = 'cancelado'` | texto sin CHECK; único escritor `serviciosRealizados.ts:630` | OK |
| Snapshot `drizzle/meta/0009_snapshot.json` | generado con la `0009`; `servicios_realizados` tiene 20 columnas, ninguna de las 4 nuevas | OK: `db:generate` todavía verá las 4 como diferencia |
| Journal idx 8 y 9 | `when` 1793994957745 < 1796158384369 | OK |
| BD del arnés | copia de la BD de desarrollo migrada con `0010_prueba_cancelar_servicio.sql`, escrita a mano en el scratchpad (`when` 1796300000000) | VERIFICAR: no es la migración que se publicará (CSC-A2) |
| Migraciones `0000`-`0009` del arnés | `cmp` contra el repo: idénticas las diez | OK |
| Pagos, salidas, lotes, citas de prueba | creados por el arnés con los servicios reales, datos ficticios | OK |
| Fotos de prueba (T8) | filas insertadas por SQL con ruta fuera de la carpeta de datos | VERIFICAR: solo prueba el camino de fallo |
| Decisiones 1, 2 y 3 del dueño | spec §17, fechadas 2026-12-01 | OK (condición 1 y 6) |
| Archivo de evidencia `.notes/evidencia-cancelar-servicio-cerrado-<fecha>.md` | no existe | PROBLEMA (condición 8) |

## 4. Case by case

### 4.1 Las ocho condiciones del Gate

| # | Condición | Estado | Evidencia |
|---|---|---|---|
| 1 | Decisiones 1 y 2 escritas y fechadas en §17 | Cumplida | spec §17, tres decisiones con fecha |
| 2 | `0009` existe sola; después la `0010` con exactamente 4 `ADD` | Mitad | `0009` existe, una sola sentencia `ALTER TABLE productos`, idx 9 y snapshot presentes. `0010` ausente (CSC-A1) |
| 3 | `0009` y `0010` aplicadas sobre copia del respaldo real | Pendiente | corresponde antes del release; lista en §6 |
| 4 | `saldoServicio` con estatus obligatorio | Cumplida | `cobros.ts:98-104`; 8 llamadas (`citas.ts:40`, `reportesFinanzas.ts:98`, `:160`, `cobros.ts:161`, `:388`, `:472`, `:675`, `serviciosRealizados.ts:516`); typecheck verde; el arnés afirma `saldoPendiente = 0` en `obtenerDetalle` |
| 5a | `descartarMantenimiento` rechaza | Cumplida | `citas.ts:423-425`; arnés T5 |
| 5b | fuente distinta de dinero falla cerrada | Cumplida | `serviciosRealizados.ts:596-598`; arnés T5b con conteos idénticos |
| 6 | Qué pasa con notas y fotos | Cumplida en spec y código; fila del arnés parcial | Decisión 3; `:637`, `:663`, `:689`. El arnés no prueba que el archivo desaparezca del disco (CSC-A2) |
| 7a | Censo de lectores | Cumplida aquí | §4.2, sin "PROBLEM" |
| 7b | Ninguna cita con más de un servicio | Cumplida en el arnés (0); falta en la copia del respaldo | `salida-d.txt`, invariantes `[0,0,0,0,0,0]` |
| 7c | Caché de descuentos = suma de `aplicado` | Cumplida en el arnés (0) | idem |
| 8 | T1-T12 registrados, typecheck y build, auditoría, addendum DES-M1 | Incompleta | addendum presente (`spec-descuentos-2026-11-06.md:350`); typecheck verde; build no corrido aquí; archivo de evidencia ausente; T6 falta, T9 vacío, T2 y T8 parciales (CSC-A2) |

### 4.2 Censo de lectores (condición 7a)

Salida de `grep -n "from(serviciosRealizados)\|Join(serviciosRealizados" -r electron/services`
(40 líneas), cada una clasificada.

| Línea | Clasificación | Nota |
|---|---|---|
| `citas.ts:143` | por id (cita), permitido | `servicioDeCita`: alimenta guardias |
| `citas.ts:300` | por id (cita), permitido | `eliminarCita`; guardia `:306` |
| `citas.ts:378` | filtra cerrado | mantenimientos, `:381` |
| `citas.ts:423` | por id, permitido | guardia de `descartarMantenimiento` |
| `reportesClientesDetalle.ts:60` | filtra cerrado | `:64` |
| `fichasClinicas.ts:272` | filtra cerrado | tratamientos en cabina, `:274` |
| `fichasClinicas.ts:307` | por id, permitido | `subirFoto` rechaza si no está cerrado, `:311` |
| `fichasClinicas.ts:478` | por id, permitido | solo el código para la bitácora |
| `fichasClinicas.ts:506` | por clienta sin estatus, permitido (intencional) | `borrarFicha`: borra fotos de todos sus servicios; no agrega dinero ni conteos |
| `corte.ts:194` | join por pago sin estatus, permitido (intencional) | los montos salen de `pagos`; solo rotula de quién era el pago |
| `reportesFinanzas.ts:85` | filtra cerrado | `:87` |
| `reportesFinanzas.ts:142` | filtra cerrado | `:146` |
| `reportesResumen.ts:58` | filtra cerrado | `:61` |
| `reportesResumen.ts:223` | filtra cerrado | `:226` |
| `cobros.ts:148` | filtra cerrado | `saldosPorCliente`, `:135` |
| `cobros.ts:372` | por id, permitido | `recalcularEstatusEnTx`, congelado `:378` |
| `cobros.ts:455` | por id, permitido | `registrarAbono` |
| `cobros.ts:468` | por id, permitido | rechaza si no está cerrado, `:469` |
| `cobros.ts:526` | por id (cita) y filtra cerrado | guardia de `registrarAnticipo` |
| `cobros.ts:619` | por id (cita), `IN (cerrado, cancelado)`, permitido | `estadoCuentaCita`: cambio de diseño (§21.4); saldo 0 si cancelado |
| `cobros.ts:729` | por id, permitido | caché congelada, `:730` |
| `cobros.ts:775` | por id, permitido | `aplicarDescuentoEnTx`; sus dos llamadores validan estatus |
| `cobros.ts:858` | por id, permitido | rechaza si no está cerrado, `:860` |
| `cobros.ts:865` | por id, permitido | relectura tras aplicar |
| `cobros.ts:895` | por id, permitido | rechaza si no está cerrado, `:897` |
| `cobros.ts:916` | filtra cerrado | `descuentosDelRango`, `:920` |
| `dashboard.ts:26` | filtra cerrado | `:29` |
| `serviciosRealizados.ts:62` | todos los códigos, permitido | consecutivo `SRV-`: debe contar también los cancelados para no reutilizar un código |
| `serviciosRealizados.ts:110` | por id (cita), permitido | `abrirCierre`; guardia `:114` |
| `serviciosRealizados.ts:155` | por id, permitido | relectura tras crear |
| `serviciosRealizados.ts:165` | por id, permitido | carpeta del servicio |
| `serviciosRealizados.ts:189` | por id, permitido | `cerrarCita`; guardia `:194` |
| `serviciosRealizados.ts:309` | por id, permitido | dentro de la tx; guardia `:313` |
| `serviciosRealizados.ts:438` | por id, permitido | relectura tras cerrar |
| `serviciosRealizados.ts:452` | por id, permitido | `obtenerDetalle` |
| `serviciosRealizados.ts:542` | por id, permitido | notas; rechaza si no está cerrado |
| `serviciosRealizados.ts:587` | por id, permitido | la cancelación |
| `reportesServiciosDetalle.ts:34` | filtra cerrado | `:38` |
| `comprobantes.ts:33` | por id, permitido | guardia nueva |
| `comprobantes.ts:129` | por id (cita) sin estatus, permitido (intencional) | sigue listando comprobantes |

**Lector que el grep del Gate NO ve** (CSC-B5): `citas.ts:98-101`, el `leftJoin` de `listarCitas`,
partido en varias líneas. Es justo el lector que cambió: une con `IN ('cerrado','cancelado')`. Lo
clasifico "por id (cita), permitido": `mapear` deja `servicioRealizadoId` en null y saldo 0 para el
cancelado (`citas.ts:38-65`). También quedan fuera del patrón `migracionCarpetas.ts:24` (reescribe
rutas de todas las filas, correcto) y `reinicio.ts:23` (borrado masivo, sin cambio).

Lectores indirectos revisados aparte: `cobros.costoProductosVendidos` (`:207-227`) recibe ids de
servicios ya filtrados por `cerrado`; `cobros.cobrosDeDinero` (`:233-245`) y `corte.ts:45-68` leen
`pagos` por estatus; los reportes de inventario leen salidas `vigente`. Ninguno cuenta un servicio
cancelado como venta, cartera ni margen.

### 4.3 El arnés, prueba por prueba (31 líneas OK)

| Prueba del spec | Cobertura | Qué prueba de verdad y qué no |
|---|---|---|
| T1 | Parcial | Sí: estatus, `inventario_devuelto`, 0 pagos cambiados, 2 salidas canceladas, stock regresa, cita cancelada, `listarCitas`, `saldosPorCliente`, `obtenerDetalle`, `estadoCuentaCita`. No afirma: `estatus_pago` sin cambio, los 2 movimientos `cancelacion_salida`, los conteos de bitácora, el pendiente de corte. El ticket usa 1 pieza por producto: el caso de un folio repartido en 2 lotes (AC-001) no se ejercita |
| T2 | Parcial, con huecos de dinero | Sí: ajuste de -300 en el pendiente y en el detalle, salidas vigentes, `inventario_devuelto = 0`. No afirma: `estatus_pago` congelado, K1 idéntico, `total_ajustes` de K2 (registra el corte y no revisa nada), el segundo pago sin cortar con corte y corte de cancelación iguales, descuento `aplicado`, ventas del mes. El escenario tiene un solo pago, no los dos de AC-002 |
| T3 | Casi completa | Sí: anticipo y pago cancelados juntos, `inventario_devuelto` NULL. No afirma `anticiposSinAplicar` antes y después |
| T4 | Completa | Repetición, PIN malo, pagos distintos, sin decisión, servicio abierto; conteos idénticos. Las tres del medio solo afirman "lanzó algo", no el mensaje |
| T5 | Parcial | 10 acciones rechazan y los conteos no cambian. Faltan `actualizarCita`, `quitarDescuento`, `subirFoto` y `registrarAnticipo`. La de comprobante usa una ruta inexistente: lanzaría igual sin la guardia, así que no la prueba. Solo se afirma que hubo error, no cuál |
| T5b (condición 5b) | Completa | Mensaje y conteos |
| T6 | **Falta** | Ningún lote bloqueado ni caducado |
| T7 | Completa para lo que dice | Ojo: pasa por la rama `estatus_pago = 'cancelado'` de la guardia, no por la de servicio cancelado; no sirve como prueba del congelado |
| T8 | Parcial | Sí: notas en NULL y 2 filas de foto borradas. La ruta de prueba está fuera de la carpeta de datos: prueba el camino donde el archivo NO se borra y queda constancia. No prueba que un archivo real desaparezca del disco (lo pide la Decisión 3), ni que un comprobante del mismo servicio sobreviva, ni `tratamientosEnCabina`, ni `borrarFicha` |
| T9 | **Vacía** | Solo afirma que ninguna sugerencia viene de un servicio cancelado. Todas las citas son de la misma clienta de prueba y T4 deja una cita `programada` de hoy: `listarMantenimientosNoProgramados` descarta a esa clienta completa (`citas.ts:390-400`). La afirmación pasaría con cualquier código. No construye "se cancela el último y manda el anterior" |
| T10 | Completa | Falla al final y todo queda igual. El servicio no tenía fotos: el `delete` de archivos no entra en la reversa probada |
| T11 | Casi completa | Descuento `aplicado` y cachés iguales. No afirma que `descuentosDelRango` lo excluya |
| T12 | Completa | Código de clienta presente y nombre ficticio ausente, en una fila |
| AC-008 + 7b + 7c | Completa en el arnés | Seis invariantes en 0 |

Además: el arnés llama a los servicios directo, sin pasar por el IPC ni por zod; los límites del
motivo (3 a 120) no se ejercitan. Y ninguna prueba toca la interfaz.

## 5. Active risks — with detonation dates

### 5.1 CSC-A1 (Alto, bloquea la integración) — no existe la migración `0010`
`schema.ts:296-301` declara cuatro columnas y `drizzle/` termina en la `0009`. Drizzle arma
`select()` con todas las columnas del esquema: `estadoCuentaCita` (`cobros.ts:617-621`),
`abrirCierre` (`serviciosRealizados.ts:108-112`), `cerrarCita` (`:187-191`), `registrarAbono`
(`cobros.ts:455`) y `servicioDeCita` (`citas.ts:143`) fallarían con "no such column" en cualquier
base sin esas columnas. Efecto en la instalación real: no se puede cerrar una cita ni ver o
registrar pagos hasta otro release. No hay pérdida de datos, por eso no es crítico; sí detiene la
operación de la cabina.
**Detonación:** el día que se haga un tag `vX.Y.Z` con este árbol sin la `0010`. `npm run typecheck`
y `npm run build` pasan igual; nada mecánico lo detiene.
El cambio de esquema en sí es correcto: cuatro columnas nullable, sin default ni NOT NULL, una con
`REFERENCES usuarios(id)`; SQLite las admite con `ALTER TABLE ... ADD` sin recrear la tabla
(precedente `0004_cancelacion_inventario.sql:71,75` y `0005_cobro_v2.sql:105-110`).

### 5.2 CSC-A2 (Alto) — evidencia incompleta para una operación irreversible
Detalle en §4.3. Lo que queda sin prueba y toca dinero, stock o datos sensibles:
- el congelado de `estatus_pago` depende del orden (servicio antes que pagos). Lo verifiqué
  leyendo `serviciosRealizados.ts:630-644` y `cobros.ts:378-380`, pero ninguna prueba lo afirma;
  el Gate lo nombró como riesgo y dio por hecho que T2 lo cubría. Un reordenamiento futuro lo
  rompería sin error;
- el corte K2 (ajuste) y el pago sin cortar con neto cero;
- T6: lote bloqueado o caducado al devolver;
- que el archivo de una foto desaparezca del disco y el comprobante no;
- la interfaz completa: la BD de desarrollo no tiene las columnas (CSC-A1), así que la prueba
  manual con `npm run dev` que exige PROJECT.md no pudo ocurrir;
- la migración: el arnés usó una `0010` propia con `ON DELETE set null`; la generada puede salir
  sin `ON DELETE`, como la `0004`.
**Detonación:** no tiene fecha; se materializa en el primer uso real de un camino no probado.

### 5.3 CSC-M1 (Medio, PII) — fotos que no se borran del disco, sin aviso a la usuaria
Las filas de `archivos` se borran dentro de la transacción (`serviciosRealizados.ts:663`) y los
archivos después (`:689`). Si un archivo no se puede quitar, queda una fila en bitácora con el
conteo (`:690-698`) y nada más: la función devuelve `void`, el panel cierra el modal y la usuaria
se queda con que "se borraron" (`CancelarServicioPanel.tsx:152-153`). El archivo, que es dato de
salud, queda en disco sin fila que lo señale; ya no hay forma de encontrarlo desde la app. El
precedente `borrarFicha` sí devuelve `archivosNoBorrados` a la interfaz (`fichasClinicas.ts:499`).
Dos variantes del mismo hueco:
- si `obtenerConfig` lanza dentro de `borrarArchivosFisicos` (`archivos.ts:130`), el IPC devuelve
  error con la cancelación ya confirmada; el reintento responde "ya estaba cancelado" y no queda
  ni la constancia en bitácora;
- si la app se cierra entre el commit y el borrado, los archivos quedan huérfanos sin rastro.
La Decisión 3 acepta "queda registrado en la bitácora"; lo que falta es que la usuaria se entere y
que el caso de excepción deje constancia.

### 5.4 CSC-M2 (Medio) — la vista del servicio cancelado no muestra el ticket congelado
FR-007 pide ticket congelado, pagos tachados y comprobantes. `estadoCuentaCita` devuelve
`cerrada: false` para el cancelado (`cobros.ts:660`) y `PagosDeCita` usa `cerrada` para pintar el
desglose de descuentos y Total / Cobrado / Saldo (`PagosDeCita.tsx:101-113`): no aparecen. Solo se
ve el total en una línea (`CitaDetalleModal.tsx:176`); el precio bruto y los descuentos del ticket
cancelado no se pueden consultar. Además, con cero filas de pago el componente devuelve `null`
(`PagosDeCita.tsx:80`) y con él desaparece la lista de comprobantes (`:186`). El Gate lo anotó como
riesgo ("un servicio cancelado sin pagos no mostraría nada"); solo se corrigió el rótulo (`:118`).
El documento sigue íntegro en la BD: es un hueco de consulta, no de datos.

### 5.5 Hallazgos bajos
- **CSC-B1** — `servicio_cancelado` y `fotos_servicio_no_borradas` no están en `ACCIONES_SENSIBLES`
  (`src/pages/configuracion/Bitacora.tsx:13`); el spec §13 lo pide. El evento sí se registra.
- **CSC-B2** — el panel se aparta de FR-005 y §12 en detalles:
  - `listo` no espera a la consulta de fotos (`CancelarServicioPanel.tsx:47-50`, `:58`): si aún
    no carga o falla, el aviso de borrado no aparece y el botón ya está habilitado;
  - mientras carga la cuenta dice "No tiene pagos vigentes" (`:52`, `:91-92`), aunque el botón
    sigue deshabilitado;
  - no lista los productos ni el total del ticket dentro del panel (están arriba, en el modal);
  - "ya cortado" es una nota general (`:109-113`), no por pago;
  - falta la frase del spec §9 sobre subir las fotos al otro servicio antes de cancelar;
  - no hay toast "Servicio cancelado." (spec §8, paso 6): el modal solo se cierra;
  - invalida la llave `mantenimientos` (`:72`); la real es `mantenimientosNoProgramados`
    (`Dashboard.tsx:74`, `Citas.tsx:18`), así que esa lista no se refresca.
- **CSC-B3** — el texto de bitácora dice "notas y N foto(s) borradas" cuando hubo notas o fotos
  (`serviciosRealizados.ts:669`): afirma notas borradas aunque no hubiera, y "0 foto(s)" cuando
  solo había notas.
- **CSC-B4** — el spec no refleja lo implementado: FR-004 dice `observaciones` intactas; §10
  "Sensitive Data" y Q-003 dicen "se conservan"; §9 conserva el aviso viejo; §21.3 no tiene los
  pasos de notas, fotos ni la fuente; §21.4 no lista `descartarMantenimiento`; la fila T8 de §21.8
  espera que `borrarFicha` borre las fotos; el estado sigue "Draft. Pendiente de Gate"; §12 nombra
  tres secciones y el modal se usa en cinco.
- **CSC-B5** — el grep de la condición 7a no ve joins partidos en varias líneas y se le escapa
  `citas.ts:98-101`. Para futuros censos: `grep -n -A1 "Join($"` o buscar `serviciosRealizados,` a
  inicio de línea.

### 5.6 Causa raíz
La implementación siguió el diseño; lo que falta es el cierre: la migración que hace real el
esquema y la evidencia de los caminos que el Gate marcó como caros de revertir. Los dos hallazgos
medios vienen de tratar al servicio cancelado como "no cerrado" en la interfaz en lugar de darle
su tercer estado.

## 6. Proposed corrective plan

- **Step 0 — NOW:** no etiquetar ni integrar este árbol hasta que exista `drizzle/0010_*.sql` y
  pase la verificación de abajo (CSC-A1).
- **Decision A — CSC-M1:** cuando una foto no se pudo quitar del disco, ¿se avisa a la usuaria en
  pantalla (como `borrarFicha`) o basta la bitácora? Avisar exige que el IPC devuelva el conteo.
- **Decision B — CSC-M2:** ¿el detalle del servicio cancelado debe mostrar el desglose completo
  (bruto, descuentos, cobrado) o basta el total? Con el desglose se cumple FR-007 a la letra.
- **Decision C — condición 3:** si la `0010` generada sale sin `ON DELETE` en `cancelado_por`, ¿se
  acepta `NO ACTION` como en la `0004` o se corrige a mano? Debe quedar escrito en el spec.
- **Proposed change (CSC-A1):**
  1. generar la `0010` con `npm run db:generate` y agregar la cabecera de plantilla sin tocar los
     `--> statement-breakpoint`;
  2. correr la verificación de abajo;
  3. volver a correr el arnés con `drizzle/` del repo (`cmp` de las once migraciones) y descartar
     la copia migrada con la `0010` de prueba.
- **Proposed change (CSC-A2):** completar el arnés y registrar el archivo de evidencia:
  1. T2 con los dos pagos de AC-002: afirmar `estatus_pago` sin cambio, K1 idéntico, K2 con
     ajuste de -300, y el pago sin cortar con corte y corte de cancelación iguales;
  2. T6 con un lote bloqueado y uno caducado;
  3. T8 con un archivo real dentro de la carpeta de datos de la copia y un comprobante: el
     archivo de la foto ya no existe, el comprobante sí; más `tratamientosEnCabina` y `borrarFicha`;
  4. T9 con otra clienta sin citas futuras y dos servicios cerrados con sugerencia;
  5. T5 con las cuatro acciones que faltan, afirmando el mensaje; comprobante con un archivo que
     sí exista;
  6. T1 con una salida repartida en dos lotes;
  7. prueba manual de la interfaz con `npm run dev` sobre una BD de prueba: pago cancelado antes,
     cero pagos, con descuento, con fotos.
- **Proposed change (CSC-M1):** envolver el borrado físico para que una excepción no convierta en
  error una cancelación ya confirmada, y devolver el conteo de no borrados.
- **Proposed change (CSC-M2):** que `PagosDeCita` trate `servicioCancelado` como tercer estado:
  pintar el ticket congelado y no devolver `null`.
- **Proposed change (CSC-B1 a B5):** agregar las dos acciones a `ACCIONES_SENSIBLES`; ajustar el
  panel; corregir el texto de bitácora; poner el spec al día.

**Pending manual verification** (pasteable, solo lectura, con resultado esperado)

Sobre el archivo de la `0010`, en la raíz del repo:

```sh
grep -v '^--' drizzle/0010_*.sql | grep -c "ALTER TABLE \`servicios_realizados\` ADD"
grep -v '^--' drizzle/0010_*.sql | grep -c "__new_\|DROP TABLE\|UPDATE \|INSERT \|productos\|PRAGMA"
grep -c "statement-breakpoint" drizzle/0010_*.sql
ls drizzle/meta/0010_snapshot.json
git --no-pager diff --stat drizzle/meta/0009_snapshot.json drizzle/0009_productos_se_venden.sql
```

Esperado, en orden: `4`; `0`; `3` o más (una sentencia por bloque: better-sqlite3 rechaza dos
sentencias en un mismo bloque y la app no abriría); el archivo existe; sin diferencias respecto a
lo que se commitee de la `0009`. Además, en `drizzle/meta/_journal.json` la entrada idx 10 debe
tener `when` mayor que 1796158384369: drizzle solo aplica una migración cuyo `when` supera el de la
última aplicada, y una base que ya aplicó la `0009` saltaría en silencio una `0010` más vieja.

Sobre una copia del respaldo real ya migrada (solo conteos al reporte):

```sql
-- La tabla no se recreó ni perdió filas
PRAGMA integrity_check;
-- Expected: ok
PRAGMA foreign_key_check;
-- Expected: 0 filas
SELECT COUNT(*) FROM servicios_realizados;
-- Expected: el mismo número que antes de migrar
SELECT COUNT(*) FROM servicios_realizados WHERE cancelado_at IS NOT NULL OR estatus = 'cancelado';
-- Expected: 0
-- Las 4 columnas existen y son nullable
SELECT name, "notnull", dflt_value FROM pragma_table_info('servicios_realizados')
 WHERE name IN ('cancelado_at','motivo_cancelacion','cancelado_por','inventario_devuelto');
-- Expected: 4 filas, notnull = 0, dflt_value NULL
-- Acción de la FK (condición 3)
SELECT "on_delete" FROM pragma_foreign_key_list('servicios_realizados') WHERE "from" = 'cancelado_por';
-- Expected: SET NULL, o NO ACTION aceptado por escrito en el spec
-- Las cuatro FKs hijas siguen apuntando a la tabla
SELECT COUNT(*) FROM pragma_foreign_key_list('pagos') WHERE "table" = 'servicios_realizados';
-- Expected: 1
-- Condición 7b en datos reales
SELECT COUNT(*) FROM (SELECT cita_id FROM servicios_realizados WHERE cita_id IS NOT NULL
 GROUP BY cita_id HAVING COUNT(*) > 1);
-- Expected: 0 (si no, listarCitas duplicaría la cita)
-- Condición 7c en datos reales
SELECT COUNT(*) FROM servicios_realizados s
 WHERE ABS(s.descuento_servicio + s.descuento_productos - COALESCE((SELECT SUM(d.monto)
   FROM descuentos_servicio d WHERE d.servicio_realizado_id = s.id AND d.estatus = 'aplicado'), 0)) > 0.005;
-- Expected: 0
```

Y debe existir junto a la base el archivo `cabina_antes_de_migrar_*`.

Después de una cancelación de prueba, en la copia del arnés:

```sql
-- Congelado: el estatus de pago no cambió al cancelar un servicio pagado
SELECT estatus, estatus_pago FROM servicios_realizados WHERE id = :servicio_pagado_cancelado;
-- Expected: cancelado | pagado
-- Pago sin cortar: tras el siguiente corte K2 queda en neto cero
SELECT COUNT(*) FROM pagos WHERE id = :pago_sin_cortar AND corte_id = :k2 AND corte_cancelacion_id = :k2;
-- Expected: 1
-- Lote bloqueado sigue bloqueado con su cantidad de vuelta
SELECT estado FROM lotes WHERE id = :lote_bloqueado;
-- Expected: bloqueado
-- Los comprobantes del servicio cancelado siguen ahí
SELECT COUNT(*) FROM archivos WHERE entidad_tipo = 'servicio_realizado'
  AND entidad_id = :servicio AND categoria = 'comprobante';
-- Expected: el mismo número que antes de cancelar
```

No corrido en esta auditoría: `npm run build` (escribe artefactos). Esperado: verde.

## 7. What follows

1. Dueño genera la `0010` en su máquina → ingeniería corre los greps y revisa el journal (CSC-A1).
2. Ingeniería completa el arnés con la `0010` real y registra
   `.notes/evidencia-cancelar-servicio-cerrado-<fecha>.md` con las doce filas (CSC-A2).
3. Dueño responde las decisiones A, B y C → ingeniería prepara los cambios de CSC-M1 y CSC-M2.
4. Ingeniería corrige CSC-B1 a CSC-B5 y pone el spec al día.
5. Prueba manual de la interfaz con `npm run dev` sobre una BD de prueba.
6. `npm run typecheck` y `npm run build` en verde; esta auditoría se responde hallazgo por
   hallazgo en el reporte de evidencia, conservando los códigos.
7. Antes del release: `0009` y `0010` sobre una copia del respaldo real (condición 3). Después del
   release: fila de la `0010` en `APPLIED-MIGRATIONS.md`.
