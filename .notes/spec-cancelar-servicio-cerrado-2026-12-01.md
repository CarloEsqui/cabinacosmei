# Feature Specification — Cancelar servicio cerrado (CIT-C1) (2026-12-01)

## 1. Feature
**Nombre:** "Cancelar servicio" sobre una cita ya cerrada (reversa completa de un cierre, CIT-C1).
**Estado:** Implementada. Gate 001 PASS WITH CONDITIONS ([veredicto](gate-001-cancelar-servicio-cerrado-2026-12-01.md)); auditoría [CSC](auditoria-cancelar-servicio-cerrado-2026-12-01.md). Lo implementado manda sobre el texto original donde difieren: ver el addendum del final.
**Dueño:** Carlos.
**Relación:**
- Cierra **CIT-C1** ([auditoría de citas](auditoria-citas-2026-11-03.md), Decisión C;
  [plan](plan-accion-2026-11-03.md):109-111). Es "solo la reversa completa, sin Reabrir barato".
- Hereda por escrito, con su resolución en §21.6, estas reglas:
  - **COB-M1** y **COB-B4** ([cobro v2, parte A](auditoria-cobro-v2-parte-a-2026-11-05.md):75-81, 218-226, 237-243, 287, 312-314, 376-377);
  - **DES-M1** ([descuentos](auditoria-descuentos-2026-11-06.md):74-75, 138, 149, 185-192, 242; [spec](spec-descuentos-2026-11-06.md):335-343);
  - **VEN-M1** ([spec de la venta](spec-venta-mostrador-2026-11-06.md):491-494; [evidencia](evidencia-venta-mostrador-2026-11-06.md):44-51);
  - **FIC-B7** ([spec de la ficha](spec-ficha-clinica-2026-11-05.md):507-509; [auditoría](auditoria-ficha-clinica-2026-11-06.md):149, 261-263, 395);
  - la regla de grupo de salidas ([spec de cancelación de inventario](spec-cancelacion-inventario-2026-11-04.md):42-44, 64-69);
  - la Decisión C sobre una cita cerrada ([evidencia CIT-M1/M2](evidencia-cit-m1-m2-2026-11-04.md):34-36).

## 2. Problem
### Current Situation
Una cita cerrada no tiene reversa por ningún camino.
- `cerrarCita` (`serviciosRealizados.ts:179-419`) escribe todo en una transacción:
  - salidas `consumo_servicio` y `venta` ligadas al servicio (`:292-324`);
  - liga los anticipos de la cita (`:337`) y registra los pagos nuevos (`:338-349`);
  - marca el servicio `cerrado` con `precio`, `total_productos` y `proxima_cita_sugerida` (`:351-363`);
  - aplica los descuentos (`:367`) y deriva `estatus_pago` (`:370`);
  - pone la cita en `asistio` (`:372-381`).
- Después todo lo rechaza:
  - `eliminarCita` (`citas.ts:279-281`, `:289-291`), `cambiarEstadoCita` (`:218-224`) y `reactivarCita` (`:251-253`);
  - `cancelarSalidaEnTx` rechaza salidas ligadas a un servicio (`inventario.ts:745-747`).
- Solo se puede cancelar un pago suelto (`cobros.cancelarPago`, `cobros.ts:552-571`). Eso baja lo
  cobrado y **sube** el saldo: el servicio sigue siendo una venta.

### Problem
**Incidente real (2026-12):**
1. La cosmetóloga cerró dos veces la misma atención.
2. Usó "Cancelar pago" (motivo + PIN) en el pago del duplicado.
3. El duplicado quedó como venta sin cobrar. Aparece:
   - con saldo en Cuentas por cobrar (`reportesFinanzas.ts:84-87`, `:140-145`);
   - con insignia "Debe" en Agenda y Clientes (`Lista.tsx:37-39`, `:487`; `Clientes.tsx:663`, `:687`);
   - en las ventas del mes y en el saldo de la clienta (`cobros.ts:130-158`).
4. Además, el inventario quedó descontado dos veces.

### Impact
- La cartera muestra una deuda que no existe.
- Las ventas, el número de servicios y el ticket promedio salen inflados.
- El stock queda por debajo del real.
- El único remedio hoy sería editar la base a mano o reiniciar datos. Eso está prohibido por la
  regla de Dinero de PROJECT.md: se cancela, no se borra; CFF art. 30.

## 3. Desired Outcome
- Un servicio cerrado por error se cancela en un solo paso, con motivo y PIN.
- Sus pagos vigentes se cancelan junto con él. El corte lo refleja como hoy:
  - un pago que ya entró en un corte aparece como ajuste negativo en el siguiente;
  - un pago que no se había cortado no aparece en ningún corte.
- La usuaria decide si los productos del ticket regresan al inventario.
- El servicio deja de contar en ventas, cartera, saldo, reportes, mantenimientos y ficha.
- Nada se borra: el ticket cancelado se puede consultar, con sus pagos tachados, su motivo y su
  decisión de inventario.

## 4. Users and Roles
| Rol | Necesidad | Restricciones |
|---|---|---|
| Cosmetóloga (operadora única, app desbloqueada) | Deshacer un cierre hecho por error | PIN obligatorio (mismo mecanismo que `cancelarPago`, `cobros.ts:554`) y motivo obligatorio |
| Carlos (dueño) | Rastro auditable del dinero y del stock revertidos | Lee bitácora y reportes |

## 5. Scope
### In Scope
- Acción "Cancelar servicio" en el detalle de una cita cerrada (`CitaDetalleModal`). Es el mismo
  detalle que abren Agenda (Lista y Calendario) y la ficha de la clienta (§12).
- En una sola transacción:
  - cancela los pagos vigentes del servicio y de su cita;
  - devuelve o conserva el inventario, según lo que elija la usuaria;
  - pone el servicio en `cancelado` y la cita en `cancelada`.
- Una migración aditiva `0010`: datos de cancelación en `servicios_realizados` (§10, §21.2).
- Guardias para que un servicio cancelado no se vuelva a cerrar, cobrar, reactivar ni eliminar.
- Vista de solo lectura del servicio cancelado en el detalle de la cita.

### Out of Scope
- "Reabrir" o editar un cierre (descartado por el dueño, plan:109).
- Reactivar o deshacer una cancelación de servicio. Si el servicio sí ocurrió, se crea otra cita y
  se cierra de nuevo.
- Cancelar parcialmente: un solo producto, o solo el inventario sin el servicio.
- Elegir por producto si regresa o no al inventario. La pregunta es una sola para todo el ticket.
- Canjes de tarjeta de regalo o cupones (Parte B; aún no existen `tarjetasRegalo.ts` ni `cupones.ts`).
  El Gate de la Parte B debe decir qué hace esta reversa con un pago `fuente ≠ dinero`.
- Mover fotos o notas de un servicio a otro.

## 6. Functional Requirements
**FR-001 — Cancelar el servicio.**
Requisito: dado un servicio `cerrado`, con motivo, PIN y (si tiene productos) la decisión de
inventario, el sistema hace en **una** transacción lo descrito en §21.3. Si cualquier paso falla,
no queda nada escrito.
Por qué: COB-B4, DES-M1 y la Decisión C piden la reversa completa y atómica.

**FR-002 — Pagos.**
Requisito: cada pago `cobrado` del servicio (incluye los anticipos ya aplicados), o de su cita sin
servicio, pasa a `cancelado` por `cobros.cancelarPagoEnTx`. El motivo es
`Servicio SRV-#### cancelado: <motivo>`. Los pagos ya cancelados no se tocan.
Por qué: decisión 1 del dueño. `cancelarPagoEnTx` (`cobros.ts:577-599`) ya deja el rastro y el
corte (`ligarPagosACorteEnTx`, `cobros.ts:408-428`) ya lo convierte en ajuste.

**FR-003 — Inventario, a elección.**
Requisito: si el servicio tiene salidas vigentes, la usuaria elige "Sí, regresan al inventario" o
"No, se usaron". No hay opción preseleccionada.
- **Sí:** cada grupo folio + servicio se cancela con
  `cancelarSalidaEnTx(…, { permitirLigadasAServicio: true })` (`inventario.ts:714-795`). El lote
  recupera su stock y queda un movimiento `cancelacion_salida`.
- **No:** las salidas quedan `vigente` (fueron consumo real). La decisión queda en
  `servicios_realizados.inventario_devuelto = 0` y en la bitácora.
Por qué: decisión 2 del dueño (preguntar cada vez).

**FR-004 — Estado resultante.**
Requisito: el servicio queda así:
- `estatus = 'cancelado'`, con `cancelado_at`, `motivo_cancelacion`, `cancelado_por` e `inventario_devuelto`;
- `precio`, `total_productos`, las cachés de descuento, `estatus_pago`, `proxima_cita_sugerida` y
  `observaciones` **intactos** (congelados);
- su cita queda en `estado = 'cancelada'`.
Por qué: VEN-M1 (el documento cancelado conserva su neto) y §21.6.

**FR-005 — Confirmación con lo que va a pasar.**
Requisito: antes de confirmar, la usuaria ve:
- el total del ticket;
- la lista de pagos vigentes que se cancelarán (fecha, método, monto, y "ya cortado → ajuste en el
  próximo corte" cuando aplica);
- la lista de productos (insumos y vendidos);
- la pregunta de inventario;
- un aviso si el servicio tiene fotos o notas de tratamiento.

Con 0 pagos vigentes dice "No hay pagos vigentes: no se cancela dinero" (caso del incidente).
Por qué: decisión 1 del dueño.

**FR-006 — Concurrencia de lo confirmado.**
Requisito: la petición lleva los ids de los pagos que la usuaria vio (`pagosEsperados`). Dentro de
la transacción, si los pagos vigentes no son exactamente esos, se rechaza con "Los pagos de esta
cita cambiaron; revisa de nuevo" y no se escribe nada.
Por qué: lo que se confirma es lo que se cancela.

**FR-007 — Después de cancelar.**
Requisito: el servicio cancelado deja de aparecer en todos los lectores de dinero, conteo,
mantenimiento y ficha (§21.5). El detalle de la cita lo muestra en solo lectura:
- insignia "Servicio cancelado", fecha, motivo e inventario devuelto o conservado;
- ticket congelado, pagos tachados con su motivo;
- productos, con "regresó al inventario" cuando aplica;
- comprobantes.
Por qué: nada se borra (CFF art. 30), pero nada cuenta.

**FR-008 — Bloqueos posteriores.**
Requisito: sobre un servicio cancelado o su cita se rechaza, en el main, lo siguiente:
- volver a abrir o cerrar el cierre;
- abonar, aplicar o quitar descuento, subir foto o nota, subir comprobante;
- reactivar, eliminar, reagendar o cambiar el estado de la cita.

La UI no ofrece esas acciones.
Por qué: sin esto, `reactivarCita` (`citas.ts:248-253`) dejaría la cita `programada` con un servicio
cancelado, y `abrirCierre` (`serviciosRealizados.ts:105-110`) lo devolvería para cerrarlo de nuevo
(`cerrarCita` solo rechaza `cerrado`, `:188`, `:290`). Y `eliminarCita` (`citas.ts:287-311`)
borraría un servicio cancelado que tenga 0 pagos y 0 salidas vigentes (§21.4).

## 7. Business Rules
- **BR-001** — Nunca `DELETE` de servicio, cita, pagos, salidas, movimientos, descuentos ni archivos.
  Todo se cancela. La FK `pagos.servicio_realizado_id` ya es `restrict` (`0008_venta_mostrador.sql:34`,
  `:151`; `schema.ts:322-325`), y con eso COB-M1 queda cerrado por construcción.
- **BR-002** — Todo `update(pagos)` pasa por `cobros.ts` (Gate del cobro, condición 5). Todo pago
  se cancela con `cancelarPagoEnTx`. La lectura de los pagos vigentes también vive en `cobros.ts`
  (condición 6).
- **BR-003** — Las salidas ligadas al servicio solo se cancelan por grupo folio + servicio, resuelto
  dentro de la transacción (`inventario.ts:726-742`; spec de cancelación de inventario :64-69).
- **BR-004** — Un servicio cancelado es un documento congelado:
  - no se recalcula su `estatus_pago` ni su caché de descuentos (precedente de la venta, `cobros.ts:986-987`, `:1028-1029`);
  - sus descuentos quedan `aplicado` como parte del ticket cancelado (VEN-M1).
- **BR-005** — Un servicio cancelado no cuenta en ventas, cartera, saldo, conteos, descuentos
  otorgados, margen, mantenimientos ni ficha clínica. El filtro único es `estatus = 'cerrado'`, que
  todos los lectores ya aplican (§21.5). Su saldo es 0 por definición (`saldoServicio`).
- **BR-006** — La cancelación es definitiva: no hay "reactivar".
- **BR-007** — PIN obligatorio. Motivo obligatorio: chip "Cita duplicada", "Error al capturar" u
  "Otro" con texto de 3 a 120 caracteres. Sin nombres ni datos de salud.
- **BR-008** — La bitácora identifica a la clienta solo por código (CL-####) y al servicio por
  SRV-####. Nunca registra nombres (SEG-M5; PII de PROJECT.md).
- **BR-009** — Cancelar cambia reportes **retroactivamente**:
  - las ventas salen del mes en que ocurrió el servicio (igual que BR-007 de descuentos);
  - la "cobranza recibida" pierde esos pagos en su fecha original (igual que `cancelarPago` hoy);
  - los cortes pasados no cambian: el dinero ya cortado aparece como ajuste en el siguiente.

## 8. Primary Flow
1. En Agenda (Lista o Calendario) o en la ficha de la clienta, la usuaria abre la cita cerrada.
2. Al pie del detalle pica "Cancelar servicio…" (botón ghost, hover danger).
3. Se abre el panel en línea, con lo que exige FR-005.
4. Responde la pregunta de inventario, elige el motivo y escribe el PIN.
5. Pica "Cancelar servicio". El botón se deshabilita mientras se guarda.
6. Toast "Servicio cancelado." El detalle pasa a modo solo lectura. La lista muestra la cita
   "Cancelada", sin "Debe".

**Resultado esperado:**
- saldo y cartera bajan por el saldo del servicio;
- el pendiente de corte cambia como en §21.5;
- el stock regresa, si así se eligió;
- la bitácora tiene `servicio_cancelado`.

## 9. Alternative and Error Flows
- **Incidente: 0 pagos vigentes (el pago ya se canceló antes).** Funciona igual: `pagosEsperados = []`,
  no se toca ningún pago y el saldo de la clienta baja.
- **Pagos ya cortados.** Aparecen como ajuste negativo en el siguiente corte
  (`corte.ts:51-62`, `cobros.ts:409-419`). Los cortes pasados conservan su total.
- **Pago no cortado.** Sale del pendiente de corte. En el próximo corte gana `corte_id` y
  `corte_cancelacion_id` a la vez: neto cero (`cobros.ts:420-423`).
- **Servicio sin productos.** No se pregunta nada de inventario. `inventario_devuelto` queda NULL.
- **Lote bloqueado o caducado al devolver.**
  - El bloqueado recupera la cantidad y sigue bloqueado.
  - El caducado la recupera y aparece en caducados, no en stock vendible (`inventario.ts:756-760`, `:496`).
- **PIN incorrecto.** Se rechaza antes de la transacción. Nada cambia.
- **Doble clic o servicio ya cancelado.** Dentro de la transacción: "Este servicio ya estaba
  cancelado." (DIN-M2).
- **Servicio `abierto` (borrador).** "Este servicio no está cerrado." El borrador se resuelve con
  Cancelar o Eliminar cita, como hoy.
- **Pagos cambiaron entre abrir el panel y confirmar.** Rechazo de FR-006.
- **Falta la decisión de inventario con salidas vigentes.** "Elige si los productos regresan al
  inventario."
- **Servicio legado `cerrado` con `estatus_pago = 'cancelado'`** (cierre viejo, CIT-A2). Se puede
  cancelar igual. Su `estatus_pago` se queda como está.
- **Servicio sin cita** (`cita_id` NULL). Se omite el paso de la cita.
- **Fotos o notas de tratamiento.** La confirmación avisa: "Este servicio tiene N fotos y notas;
  dejarán de verse en la ficha clínica. Si son del tratamiento real, súbelas al otro servicio antes
  de cancelar."

## 10. Data
### Existing Data
- `servicios_realizados` (`schema.ts:259-291`):
  - `estatus` es texto **sin CHECK** (`abierto | cerrado`, `:284`), así que `'cancelado'` no exige migración;
  - `estatus_pago` es derivado (`:281-283`);
  - las cachés son `total_productos` y `descuento_*` (`:275`, `:279-280`).
- `pagos` (`:315-362`): `estatus`, `cancelado_at`, `motivo_cancelacion`, `cancelado_por`, `corte_id`, `corte_cancelacion_id`.
- `salidas_inventario` (`:176-212`): `estatus`, `cancelada_*`, `servicio_realizado_id` (FK set null, `:191-193`), `folio`.
- `lotes`, `movimientos` (`cancelacion_salida`), `descuentos_servicio` (FK restrict, `:403-405`).
- `citas.estado` (`:455`): incluye `cancelada`.
- `archivos`: comprobantes y fotos de tratamiento con `entidad_tipo = 'servicio_realizado'`.
- `servicios_productos_consumidos` (`:293-309`): vacía, nadie la escribe (COB-B5). No se toca.

### New Data Requirements
Migración `0010_cancelar_servicio.sql`, **aditiva**. Detalle en §21.2. Agrega cuatro columnas
nullable a `servicios_realizados`:

| Columna | Tipo | Significado |
|---|---|---|
| `cancelado_at` | integer (timestamp) | Cuándo se canceló |
| `motivo_cancelacion` | text | Chip o texto de "Otro" |
| `cancelado_por` | text → `usuarios(id)` ON DELETE set null | Quién (como `ventas_mostrador.cancelada_por`, `schema.ts:385`) |
| `inventario_devuelto` | integer (boolean) | 1 = regresó, 0 = se conservó, NULL = no aplica o no cancelado |

Valor nuevo de `estatus`: `'cancelado'`. Va en zod y en código; no lleva CHECK (convención de 0004-0008).

### Sensitive Data
- `motivo_cancelacion` es texto libre en "Otro". La UI pide "sin nombres ni datos de salud", con
  un tope de 120 caracteres. Llega a bitácora y a `pagos.motivo_cancelacion`.
- Las notas y fotos del servicio (datos de salud, PROJECT.md `pii`) se conservan. `borrarFicha`
  sigue borrando sus fotos, porque recorre todos los servicios de la clienta sin filtrar
  `estatus` (`fichasClinicas.ts:503-508`).

## 11. Authorization
| Acción | Rol | Condiciones |
|---|---|---|
| Cancelar servicio cerrado | Quien conoce el PIN (modelo único de PROJECT.md `roles`) | PIN verificado en el main (`auth.verificarPin`) antes de la transacción; motivo obligatorio; servicio `cerrado` |
| Ver el servicio cancelado | Operadora con la app desbloqueada | Solo lectura |
| Reactivar, eliminar, cobrar o editar un servicio cancelado o su cita | Nadie | Rechazado en el main (FR-008) |

## 12. UX Requirements
- **Dónde:** solo en `CitaDetalleModal`, que ya comparten Agenda Lista (`Lista.tsx:396`),
  Calendario (`Calendario.tsx:374`) y la ficha de la clienta (`Clientes.tsx:648`). Con eso se cumple
  "acciones donde se trabaja" en toda sección donde aparece la cita, sin duplicar la acción en filas.
  Cartera (`CarteraDrawer`) lista clientas, no citas: no aplica.
- **Botón:** "Cancelar servicio…" en la fila inferior de acciones, `ghost` + hover danger, como
  "Cancelar cita" (`CitaDetalleModal.tsx:231-253`; `docs/DISENO_BELLORA.md` §6). Solo cuando
  `estaCerrada`.
- **Panel en línea, no modal anidado.** Mismo estilo que `PanelCancelar` (`PagosDeCita.tsx:548-600`)
  y `PanelCancelarVenta` (`VentaDetalleModal.tsx:415-488`): borde `danger-500/40`, encabezado
  `text-xs uppercase`. Orden:
  1. texto: "El servicio no se borra: queda cancelado, deja de contar en ventas y saldos, y sus
     pagos se cancelan.";
  2. pagos que se cancelarán, o "No hay pagos vigentes";
  3. productos, con la pregunta "¿Los productos regresan al inventario?" como radio de dos opciones
     sin preselección;
  4. aviso de fotos o notas, si hay;
  5. chips de motivo: `MOTIVOS_CANCELACION_SERVICIO = ["Cita duplicada", "Error al capturar", "Otro"]`.
     "Otro" abre un input de 120 caracteres;
  6. PIN (password, solo dígitos);
  7. "Volver" y "Cancelar servicio" (`danger`). Se habilita con la decisión de inventario (si
     aplica), un motivo válido y PIN ≥ 4.
- **Errores:** `AlertaError` en línea, con el mensaje del main.
- **Éxito:** toast; `invalidarDinero` (`PagosDeCita.tsx:33-46`) más `inventarioResumen`,
  `movimientos`, `fichaTratamientos` y `detalleServicio`.
- **Cita con servicio cancelado:**
  - insignia de estado "Cancelada" y una insignia neutral "Servicio cancelado";
  - sin "Reactivar" ni "Eliminar", aunque `inactiva` sea verdadero (`CitaDetalleModal.tsx:90`, `:231-252`);
  - sin "Debe" ni "Cobrar" (`Lista.tsx:37-39` da `no_aplica`).
- **Accesibilidad:** chips con `aria-pressed`, como en ventas; radios con `<label>`; foco al primer
  control al abrir el panel.

## 13. Non-Functional Requirements
- **Security:** PIN en el main. El renderer solo manda id, motivo, decisión, `pagosEsperados` y PIN,
  validados con zod. El main recalcula todo.
- **Performance:** una transacción síncrona de better-sqlite3 con pocas decenas de filas.
- **Scalability:** no aplica (una cabina).
- **Reliability:** todo o nada (FR-001). Nada async dentro de la transacción: el PIN y `hoy` se
  calculan antes, como en `cerrarCita` (`serviciosRealizados.ts:251-255`).
- **Auditability:**
  - bitácora `servicio_cancelado` (§21.7), además de los `pago_cancelado` y `salida_cancelada` que ya escriben las funciones `EnTx`;
  - `servicio_cancelado` se agrega a `ACCIONES_SENSIBLES` (`Bitacora.tsx:13`);
  - el servicio guarda quién, cuándo, por qué y qué pasó con el inventario.

## 14. Integrations
| Sistema interno | Propósito | Dirección | Si falla |
|---|---|---|---|
| `cobros.cancelarPagoEnTx`, `recalcularEstatusEnTx`, lector nuevo de pagos vigentes | Cancelar dinero | escritura | Rollback total |
| `inventario.cancelarSalidaEnTx` (`permitirLigadasAServicio`) | Devolver stock | escritura | Rollback total |
| `corte.ts` | Ajustes en el siguiente corte | lectura, sin cambio | — |
| `citas.ts` | Guardias y `CitaRow` | lectura + guardias | Cita reactivable con servicio cancelado |
| `fichasClinicas.ts` | Excluir de "Tratamientos en cabina" | lectura, ya filtra `cerrado` (`:274`) | — |
| `auth.verificarPin` | PIN | lectura | Rechazo |
| `bitacora.registrarAccion` | Rastro | escritura | Rollback total |
| `reinicio.ts` | Borrado masivo | sin cambio (no hay tabla nueva) | — |

## 15. Constraints
- La `0010` corre sola al actualizar, en la única instalación real (superficie crítica
  Migraciones). Sale en el siguiente tag, después de verificar la fila de la `0008` en
  `APPLIED-MIGRATIONS.md`.
- `servicios_realizados` es tabla **padre** de cuatro FKs: `pagos`, `salidas_inventario`,
  `descuentos_servicio` y `citas.servicio_origen_id`. La `0010` **no puede recrearla** (§21.2).
- Repo público: la evidencia lleva solo conteos y códigos.
- No hay tests automatizados (PROJECT.md `verification`). La prueba es el arnés de Electron sobre
  una copia de la BD de desarrollo (§18, §21.8), más `npm run typecheck` y `npm run build`.

## 16. Assumptions
- **A-001** — El duplicado del incidente es una **segunda cita** de la misma clienta, cerrada por
  separado. `abrirCierre` devuelve el borrador existente por `cita_id` (`serviciosRealizados.ts:105-110`)
  y `cerrarCita` rechaza el segundo cierre de la misma cita dentro de la transacción (`:285-290`).
  Verificable con una consulta de solo lectura sobre un respaldo, reportando solo el conteo: citas
  `asistio` con servicio `cerrado`, misma clienta, misma fecha y hora. El diseño sirve igual si no
  fuera así.
- **A-002** — Todo pago `cobrado` de una cita cerrada ya está ligado al servicio:
  `aplicarAnticiposEnTx` liga todos al cerrar (`cobros.ts:383-398`) y `registrarAnticipo` rechaza
  citas cerradas (`cobros.ts:512-520`). Aun así, FR-002 incluye por seguridad los de `cita_id` sin
  servicio.
- **A-003** — Hoy todos los pagos son `fuente = dinero` (no existe la Parte B).

## 17. Open Questions

**Respondidas por el dueño (Carlos, 2026-12-01):**
- **Decisión 1 (pagos), 2026-12-01.** Pregunta: "si el servicio todavía tiene pagos vigentes, ¿qué hacemos?". Respuesta: "Se cancelan juntos". Es un solo paso con motivo y PIN; la confirmación muestra los pagos que se cancelarán; si ya entraron a un corte, salen como ajuste en el siguiente. Es la base de FR-002 y FR-003. Que esto incluya los anticipos ya aplicados al servicio es lectura del diseño: son pagos vigentes del servicio.
- **Decisión 2 (inventario), 2026-12-01.** Pregunta: "al cancelar un servicio cerrado, ¿qué pasa con los productos que descontó del inventario?". Respuesta: "Preguntar cada vez". Es la base de FR-005. Reemplaza lo que preveía la Decisión C del plan (`evidencia-cit-m1-m2-2026-11-04.md`), que solo revertía las salidas.
- **Decisión 3 (notas y fotos; condición 6 del Gate), 2026-12-01.** Pregunta: "si un servicio cancelado tenía notas de tratamiento o fotos, ¿qué hacemos?". Respuesta: "Borrarlas al cancelar". Esto **reemplaza la parte "se conservan" de Q-003.**
  - La confirmación avisa cuando el servicio tiene notas o fotos ("se borrarán").
  - Las `observaciones` del servicio se vacían y sus filas de fotos en `archivos` se borran, ambas dentro de la transacción.
  - Los archivos en disco se quitan **después** del commit (mismo patrón que `eliminarCita` con la carpeta del borrador). Si falla el borrado en disco, no se revierte la cancelación: queda registrado en la bitácora.
  - Los comprobantes de pago **no** se borran: son documentos contables (FR-009 del cobro).
  - El arnés necesita su fila de prueba: un servicio con notas y una foto, cancelado; después la BD no tiene sus notas ni sus filas de foto, y el archivo no existe en disco.
- **Q-001:** sí, se acepta la migración. Es la `0010`: la `0009` la toma la casilla "Se vende en mostrador" (`0009_productos_se_venden`), que va en el mismo release.
- **Q-002:** sí. Si se conserva el inventario, lo vendido sigue contando como salida tipo venta en los reportes de inventario, nunca en ventas ni en margen.
- **Q-003:** sí. Las fotos y notas del servicio cancelado se ocultan de la ficha (se conservan en disco y en BD) y la confirmación lo avisa.

Ninguna cambia la arquitectura. Cada una trae propuesta por defecto:
- **Q-001 (dueño) — ¿Se acepta la migración `0010`?** Propuesta: sí (§21.2). Alternativa sin
  migración (§21.2, "descartada"): el motivo y la decisión de inventario solo en bitácora, y el
  detalle no los muestra.
- **Q-002 (dueño) — Si se elige "No, se usaron", ¿qué pasa con los productos vendidos en el ticket?**
  Seguirían contando en Inventario → "salidas por tipo: venta" (unidades y costo,
  `reportesInventarioDetalle.ts:133-141`), aunque no hubo dinero. Nunca cuentan en ventas ni en
  margen. Propuesta: aceptarlo (es movimiento físico real). Si no, la pregunta solo aplicaría a
  insumos y lo vendido siempre regresaría.
- **Q-003 (dueño) — Fotos y notas de un servicio cancelado.** Dejan de verse en la ficha (FIC-B7,
  opción "excluir") y se conservan en disco y en BD. Propuesta: aceptarlo con el aviso de §9.

## 18. Acceptance Criteria
**AC-001 (incidente)**
- *Dado:* servicio cerrado de $500 con un consumo (folio S-, 2 lotes), su único pago ya cancelado,
  saldo $500 y cita `asistio`.
- *Cuando:* se cancela con "Cita duplicada", devolviendo el inventario.
- *Entonces:*
  - el servicio queda `cancelado` con `inventario_devuelto = 1`;
  - no cambia ningún pago;
  - las 2 filas del folio quedan `cancelada`, los lotes suben y hay 2 `cancelacion_salida`;
  - la cita queda `cancelada`;
  - el saldo de la clienta y la cartera bajan $500;
  - la fila de la cita no muestra "Debe";
  - el pendiente de corte no cambia.

**AC-002**
- *Dado:* servicio pagado de $750 (servicio $500 con 10 % de descuento = $450, más una crema vendida
  de $300). Lleva dos pagos: efectivo $300 ya cortado en K1 y tarjeta $450 sin cortar.
- *Cuando:* se cancela conservando el inventario.
- *Entonces:*
  - los dos pagos quedan `cancelado`;
  - el pendiente pierde $450 de tarjeta en cobros y gana un ajuste de −$300 en efectivo;
  - en K2, la tarjeta queda con corte y corte de cancelación iguales (neto cero) y el efectivo con
    `corte_cancelacion_id = K2`;
  - K1 no cambia;
  - las salidas siguen `vigente` y `inventario_devuelto = 0`;
  - el descuento sigue `aplicado`, las cachés no cambian y `estatus_pago` sigue `pagado`;
  - ventas del mes −$750, "descuentos otorgados" −$50.

**AC-003**
- *Dado:* un anticipo de $200 aplicado al cierre.
- *Cuando:* se cancela el servicio.
- *Entonces:* el anticipo queda `cancelado` y "anticipos sin aplicar" del corte no cambia.

**AC-004**
- *Dado:* un servicio ya cancelado.
- *Cuando:* se pide cancelarlo otra vez, o reactivar, eliminar, abonar, descontar, cerrar o subir
  foto.
- *Entonces:* el main rechaza y el conteo de filas de todas las tablas no cambia.

**AC-005**
- *Dado:* PIN incorrecto, `pagosEsperados` desactualizado, o salidas sin decisión de inventario.
- *Cuando:* se envía.
- *Entonces:* se rechaza sin escribir nada.

**AC-006**
- *Dado:* la función `EnTx` corriendo dentro de una transacción del arnés que lanza al final.
- *Cuando:* se ejecuta.
- *Entonces:* pagos, salidas, lotes, movimientos, cita, servicio y bitácora quedan idénticos al
  estado previo.

**AC-007**
- *Dado:* cualquier cancelación.
- *Cuando:* se lee la bitácora.
- *Entonces:* el detalle contiene `CL-####` y `SRV-####`, y no contiene el nombre ficticio de la
  clienta de prueba.

**AC-008** — Las consultas de invariantes de §21.8 dan 0.

## 19. Success
- El duplicado del incidente deja de aparecer en Cuentas por cobrar, en "Debe", en ventas y en el
  saldo de su clienta.
- El stock vuelve a coincidir con el físico.
- Todo sin tocar la BD a mano y con rastro en bitácora.

## 20. References
- Código: `electron/services/serviciosRealizados.ts`, `cobros.ts`, `inventario.ts`, `corte.ts`,
  `citas.ts`, `ventasMostrador.ts` (precedente `cancelarVenta`, `:211-260`), `fichasClinicas.ts`,
  `comprobantes.ts`, `electron/db/schema.ts`, `electron/ipc/index.ts`.
- UI: `src/pages/agenda/CitaDetalleModal.tsx`, `PagosDeCita.tsx`, `Lista.tsx`, `useAccionesCita.ts`,
  `src/pages/Clientes.tsx`, `src/components/ventas/VentaDetalleModal.tsx`, `docs/DISENO_BELLORA.md`.
- Notas: las de §1, más `gate-001-cancelacion-inventario-2026-11-04.md`:91, 167, 197 y
  `gate-001-modulo-cobro-2026-11-04.md`:328.

## Readiness
- Problema, alcance, reglas, autorización, bordes y AC: escritos.
- Q-001…Q-003 tienen propuesta y no cambian la arquitectura: Q-001 decide si existen 4 columnas;
  Q-002 y Q-003 solo cambian textos o un filtro.
- Listo para Gate 001 una vez que Carlos responda Q-001.

---

## 21. Diseño técnico propuesto (para el Gate)

### 21.1 Dueños y dirección de dependencias
- **Orquestador:** `serviciosRealizados.ts`. Es dueño de `servicios_realizados.estatus` y del
  cierre, y es el espejo de `cerrarCita` y de `ventasMostrador.cancelarVenta`.
  - `cancelarServicioCerrado(input, usuarioId)`: async; verifica PIN y `hoy`, luego abre la transacción.
  - `cancelarServicioCerradoEnTx(tx, …)`: síncrona; el arnés la usa para AC-006.
- **Llama a, sin dependencias nuevas de dirección:**
  - `cobros.ts`: `pagosVigentesDeServicio` (lector nuevo, condición 6), `cancelarPagoEnTx`, `recalcularEstatusEnTx`;
  - `inventario.cancelarSalidaEnTx` con la opción que ya existe para CIT-C1 (`inventario.ts:711-712`, `:720`, `:745`);
  - `bitacora.registrarAccion`.
- La cita la actualiza el orquestador (como `cerrarCita`, `:372-381`). `citas.ts` solo agrega
  guardias y el campo de lectura.

### 21.2 Migración `0010_cancelar_servicio.sql` (superficie crítica: Migraciones)
Generada con `npm run db:generate` desde `schema.ts`, con cabecera de plantilla Atlas como `0004`-`0008`:
```sql
ALTER TABLE `servicios_realizados` ADD `cancelado_at` integer;
ALTER TABLE `servicios_realizados` ADD `motivo_cancelacion` text;
ALTER TABLE `servicios_realizados` ADD `cancelado_por` text REFERENCES usuarios(id) ON DELETE set null;
ALTER TABLE `servicios_realizados` ADD `inventario_devuelto` integer;
```
- **Precedente:** `ADD … REFERENCES` sin recrear la tabla ya se hizo en `0004_cancelacion_inventario.sql:71,75`
  y `0005_cobro_v2.sql:105-110`.
- **Condición dura:** `grep -v '^--' drizzle/0010_*.sql | grep -c "__new_\|DROP TABLE\|UPDATE \|INSERT "` → 0.
  - Si drizzle-kit propusiera recrear `servicios_realizados`, se rechaza. Recrear una tabla padre
    con `foreign_keys = ON` dentro de `migrate()` dispara las FKs `restrict` de `pagos` y
    `descuentos_servicio`.
  - Salida en ese caso: declarar `cancelado_por` sin `.references()`.
  - Nota: en la `0004` drizzle omitió el `ON DELETE` declarado. Se verifica con `pragma_foreign_key_list`.
- **Sin backfill.** Las filas existentes quedan NULL y nada cambia de significado.
- **Verificación en la copia del respaldo real** (solo conteos):
  - `integrity_check` = ok;
  - `foreign_key_check` vacío;
  - el conteo de `servicios_realizados` es igual antes y después;
  - `COUNT(*) WHERE cancelado_at IS NOT NULL` = 0;
  - `respaldarAntesDeMigrar` deja la copia previa.
- **Alternativa descartada (sin migración):** solo `estatus = 'cancelado'`, con motivo y decisión
  en bitácora. Es más barata, pero el detalle tendría que leer bitácora para mostrar el motivo (sin
  precedente) y la decisión de inventario quedaría fuera del documento. Todas las cancelaciones de
  la casa guardan sus datos en el documento: `ventas_mostrador` `:382-385`, `pagos` `:349-352` y
  salidas `:198-201`.

### 21.3 La transacción, paso a paso
**Fuera de la transacción:**
- zod (`cancelarServicioInputSchema`, §21.7);
- `verificarPin` (si falla, error);
- `hoy = fechaLocalIso()`.

**Dentro de `db.transaction`, en este orden:**
1. Leer el servicio.
   - Si no existe → error.
   - Si `estatus = 'cancelado'` → "Este servicio ya estaba cancelado."
   - Si `estatus ≠ 'cerrado'` → "Este servicio no está cerrado."
2. `vigentes = cobros.pagosVigentesDeServicio(tx, s.id, s.citaId)`: `estatus = 'cobrado'` y
   (`servicio_realizado_id = s.id` o (`cita_id = s.citaId` y `servicio_realizado_id IS NULL`)).
   Si el conjunto de ids ≠ `pagosEsperados` → rechazo (FR-006).
3. `salidas` = vigentes con `servicio_realizado_id = s.id`. Si hay alguna y
   `devolverInventario === undefined` → rechazo.
4. **Primero el servicio:** `estatus = 'cancelado'`, `cancelado_at`, `motivo_cancelacion`,
   `cancelado_por`, `inventario_devuelto` (NULL si no hay salidas) y `updated_at`.
   - Va primero para que el `recalcularEstatusEnTx` que dispara cada `cancelarPagoEnTx` encuentre
     el documento congelado y no reescriba `estatus_pago` (§21.4).
5. Por cada pago de `vigentes`: `cancelarPagoEnTx(tx, id, "Servicio SRV-#### cancelado: <motivo>", usuarioId)`.
   - Cada llamada deja su `pago_cancelado`, y el corte lo verá como ajuste o como neto cero (§9).
6. Si `devolverInventario`:
   - un id por folio (mismo patrón que `ventasMostrador.ts:241-250`);
   - `cancelarSalidaEnTx(tx, id, "Servicio SRV-#### cancelado", hoy, usuarioId, { permitirLigadasAServicio: true })`.
   - El grupo folio + servicio se resuelve dentro (`inventario.ts:726-742`). Si alguna fila ya
     estaba cancelada, el grupo entero falla (`:744`) y la transacción revierte.
7. Si `s.citaId`: `citas.estado = 'cancelada'` y `updated_at`.
8. `recalcularEstatusEnTx(tx, s.id)`. Se cumple COB-B4 a la letra; no escribe nada (§21.4).
9. Bitácora `servicio_cancelado` (§21.7).

**Descuentos y caché:** no se tocan. La resolución DES-M1/VEN-M1 está en §21.6.

### 21.4 Cambios de guardia y de lectura (además del orquestador)
| Archivo | Cambio | Por qué |
|---|---|---|
| `cobros.ts:366-372` `recalcularEstatusEnTx` | Si `s.estatus = 'cancelado'` → devuelve `{ total, cobrado, saldo: 0, estatusPago: s.estatusPago }` sin escribir | Congelado (BR-004), igual que la venta (`:986-987`) |
| `cobros.ts:707-719` `recalcularCacheDescuentosEnTx` | Sale si el servicio está `cancelado` | VEN-M1, igual que `:1028-1029` |
| `cobros.ts:94-100` `saldoServicio` | Acepta `estatus` opcional; con `'cancelado'` devuelve 0 | BR-005; sigue siendo una sola definición del saldo |
| `cobros.ts` (nuevo) `pagosVigentesDeServicio` | Lector de §21.3 paso 2 | Condición 6 del Gate del cobro: `from(pagos)` solo en `cobros.ts`/`corte.ts` |
| `cobros.ts:605-663` `estadoCuentaCita` | Busca el servicio con `estatus IN ('cerrado','cancelado')`. Si está cancelado: `cerrada: false`, `servicioCancelado: { fecha, motivo, inventarioDevuelto }`, todos los pagos (también los cancelados), total congelado, `saldo: 0`, `anticipos: 0` | El detalle debe mostrar el ticket cancelado; hoy filtra `cerrado` (`:610`) y lo perdería |
| `serviciosRealizados.ts:105-110` `abrirCierre` | Si el existente está `cancelado` → error | FR-008 |
| `serviciosRealizados.ts:188`, `:290` `cerrarCita` | Rechazar `estatus ≠ 'abierto'` (no solo `cerrado`) | FR-008 |
| `serviciosRealizados.ts:425-485` `obtenerDetalle` | Si está cancelado: incluir salidas `cancelada` con `devuelto: true` (hoy filtra `vigente`, `:441`, `:458`) y los datos de cancelación | FR-007 |
| `citas.ts:89-92` `listarCitas` | Join con `estatus IN ('cerrado','cancelado')`. `servicioRealizadoId` solo si `cerrado` (no cambia su significado en `Lista.tsx:37-39` ni en `Clientes.tsx:663`); campo nuevo `servicioCanceladoId`; saldo solo de `cerrado` | UI de §12 |
| `citas.ts:244-263` `reactivarCita` | Rechazar si el servicio de la cita es `cancelado`: "El servicio de esta cita se canceló; agenda una cita nueva." | FR-008, BR-006 |
| `citas.ts:272-332` `eliminarCita` | Rechazar si el servicio es `cancelado`. Hoy, con 0 pagos, salidas solo canceladas y sin archivo, llegaría al `delete` de `:309`, dejaría las salidas canceladas con `servicio_realizado_id` NULL (FK set null) y borraría un documento | BR-001 |
| `comprobantes.ts:30-41` `subirComprobanteServicio` | Rechazar si el servicio es `cancelado` (la UI ya no lo ofrece: `PagosDeCita.tsx:184`) | FR-008, defensa |
| Ya cubiertos, sin cambio | `registrarAbono` (`cobros.ts:460`), `aplicarDescuento` (`:837`), `quitarDescuento` (`:874`), `subirFoto` (`fichasClinicas.ts:311`), `actualizarObservacionesServicio` (`serviciosRealizados.ts:504`), `actualizarCita` y `cambiarEstadoCita` (cita `cancelada`, `citas.ts:147`, `:222`), `registrarAnticipo` (`cobros.ts:512`) | — |
| `exigirSinDeudaHuerfanaEnTx` (`cobros.ts:1012-1021`) | No aplica: un servicio siempre tiene clienta | — |

### 21.5 Efecto en cada lector (todos filtran `estatus = 'cerrado'`, así que no cambian)
| Lector | Filtro | Efecto |
|---|---|---|
| Saldo de la clienta / Clientes / resumen (`cobros.saldosPorCliente` `:131`; `citas.resumenCliente` `:421-432`) | `cerrado` y `≠ cancelado` | Baja el saldo, `serviciosCerrados` −1 |
| Cuentas por cobrar y antigüedad (`reportesFinanzas.ts:86`, `:144`) | `cerrado` | Sale de la cartera |
| Ventas, clientas atendidas, ticket (`reportesResumen.ts:61-62`, `:226-227`; `dashboard.ts:29-31`) | `cerrado` | Sale de las ventas del mes del servicio (BR-009) |
| Servicios y clientes detalle (`reportesServiciosDetalle.ts:38-39`; `reportesClientesDetalle.ts:64-65`) | `cerrado` | Conteos −1 |
| Descuentos otorgados (`cobros.ts:897-898`) | `cerrado` | Salen sus descuentos |
| Margen, costo de lo vendido (`cobros.ts:202-222`) | Por ids de servicios `cerrado` | Sale |
| Cobranza recibida / cobrado hoy (`cobros.ts:228-240`) | Pagos `cobrado` por fecha de pago | Los pagos cancelados salen de su fecha original (BR-009) |
| Corte pendiente (`corte.ts:45-62`) | Pagos sin corte / cancelados con corte | Ver §9; cortes pasados intactos; el detalle del corte (`corte.ts:194`) sigue mostrando el servicio |
| Agenda (`reportesAgenda.ts:116-127`) | `citas.estado` | La cita pasa de "Asistió" a "Cancelada" (retroactivo) |
| Mantenimientos (`citas.ts:352-366`) | `cerrado` | Si era el último servicio de la clienta, manda el anterior (su sugerencia puede reaparecer: correcto). `proxima_cita_sugerida` se conserva congelada |
| Ficha clínica, "Tratamientos en cabina" (`fichasClinicas.ts:274`) | `cerrado` | Sale y la numeración se recorre (FIC-B7: excluir) |
| Inventario (`reportesInventarioDetalle.ts:43-46`, `:140`, `:159`; Movimientos) | Salidas `vigente` | Devuelto: salen y Movimientos muestra original + `cancelacion_salida`. Conservado: siguen contando (Q-002) |
| Comprobantes (`comprobantes.ts:122-135`) | Por `cita_id`, sin filtro de estatus | Se siguen listando |
| Lista y Clientes (`Lista.tsx:37-39`; `Clientes.tsx:663`) | `servicioRealizadoId` (solo `cerrado`) | `no_aplica`: sin "Debe" ni "Cobrar" |

### 21.6 Reglas heredadas y cómo se cumplen
- **COB-M1** (pagos huérfanos):
  - no hay `delete(serviciosRealizados)` nuevo;
  - la FK ya es `restrict` desde la `0008`;
  - `eliminarCita` gana la guardia de §21.4.
- **COB-B4** (estatus almacenado):
  - todo pago se cancela por `cancelarPagoEnTx`, que llama a `recalcularEstatusEnTx`;
  - el paso 8 lo vuelve a llamar;
  - no se escribe `precio` ni `total_productos`.
  - Desvío declarado: para un servicio `cancelado` la función no reescribe nada. Es un documento
    congelado, igual que la venta cancelada (`cobros.ts:986-987`).
- **DES-M1 frente a VEN-M1.**
  - DES-M1 (2026-11-06) pedía cancelar los descuentos o recalcular `total_productos`.
  - VEN-M1, registrada después en el spec y en la evidencia de la venta, dice que "cancelar un
    servicio cerrado no reescribe sus cachés de descuento".
  - Este diseño sigue VEN-M1: descuentos `aplicado`, cachés y `total_productos` congelados.
  - El invariante de DES-M1 ("un descuento de productos nunca puede quedar vigente sobre ventas que
    ya no existen") se cumple por BR-005: un servicio `cancelado` no entra a ningún lector de
    descuentos ni de ventas (`cobros.ts:897`), y aplicar o quitar descuento lo rechaza (`:837`, `:874`).
  - Que la base fantasma no viva no depende de la caché: depende del filtro `cerrado`, que ya es
    único.
  - El Gate debe ratificar este reemplazo de DES-M1.
- **FIC-B7:** se excluye (filtro existente) y la confirmación avisa (§9, Q-003).
- **Grupo de salidas** (spec de inventario :64-69): se resuelve dentro de la transacción y es todo
  o nada.

### 21.7 Contrato (IPC, esquema, tipos, bitácora)
- **IPC:** `serviciosRealizados:cancelar`, en `shared/ipc-contract.ts` y en `electron/ipc/index.ts`,
  junto a `:283-291`. Mismo patrón que `ventas:cancelar` (`:444-446`): `schema.parse(input)` y
  `usuarioActualId()`.
- **Esquema** (`shared/schemas.ts`, junto a `:263-268` y `:302-307`):
  ```ts
  cancelarServicioInputSchema = z.object({
    servicioRealizadoId: z.string().min(1),
    motivo: z.string().trim().min(3, "Elige o escribe el motivo.").max(120),
    devolverInventario: z.boolean().optional(),
    pagosEsperados: z.array(z.string().min(1)),
    pin: z.string().min(1, "Escribe el PIN de acceso."),
  });
  ```
- **Tipos** (`shared/types.ts`):
  - `CitaRow.servicioCanceladoId: string | null` (`:134-149`);
  - `EstadoCuentaCita.servicioCancelado?` (`:210-226`);
  - en `DetalleServicioRealizado` (`:180-195`): `cancelacion?` y `devuelto?` por línea de producto.
- **Bitácora:** `accion = 'servicio_cancelado'`, `entidad_tipo = 'servicio_realizado'`,
  `entidad_id = s.id`. Detalle:
  `SRV-#### · <fecha cita> · CL-#### · total $X · N pago(s) cancelado(s) $Y (K ya cortado(s)) · inventario devuelto|conservado|sin productos · motivo: <motivo>`.
  No lleva nombres.

### 21.8 Plan de pruebas (arnés de Electron, copia de la BD de desarrollo)
**Cómo:** como en la [evidencia de la ficha](evidencia-ficha-clinica-2026-11-06.md):10-17:
- bundle esbuild con los servicios reales;
- `node_modules/.bin/electron` sin ventana;
- copia nueva de la BD de desarrollo (datos ficticios) en el scratchpad por corrida, con `drizzle/`
  del repo (`cmp` contra el arnés; evidencia de la venta :157-158);
- PIN de prueba.

**Reporte:** solo conteos, montos y códigos.

| # | Preparación | Acción | Estado esperado en BD |
|---|---|---|---|
| T1 | AC-001 (incidente) | cancelar, devolver | servicio `cancelado`, `inventario_devuelto = 1`, `estatus_pago` sin cambio; 0 pagos cambiados; 2 salidas `cancelada`; lotes + q; 2 `cancelacion_salida`; cita `cancelada`; bitácora: 1 `servicio_cancelado`, 1 `salida_cancelada`; `saldosPorCliente` −500; `listarCitas`: saldo 0, `servicioRealizadoId` NULL, `servicioCanceladoId` = id |
| T2 | AC-002, luego `registrarCorte` | cancelar, conservar | montos de AC-002; `cortes` K1 idéntico; en K2 `total_ajustes` = −300 |
| T3 | AC-003 | cancelar | anticipo `cancelado`; `anticiposSinAplicar` = 0 antes y después |
| T4 | servicio cancelado | repetir T1; PIN malo; `pagosEsperados` viejo (abono entre lectura y envío); sin decisión con salidas; `abierto` | rechazo; conteo por tabla idéntico (pagos, salidas, lotes, movimientos, citas, servicios, bitácora) |
| T5 | servicio cancelado | `reactivarCita`, `eliminarCita`, `cambiarEstadoCita`, `actualizarCita`, `registrarAbono`, `aplicarDescuento`, `quitarDescuento`, `abrirCierre`, `cerrarCita`, `subirFoto`, `actualizarObservaciones`, `subirComprobanteServicio`, `registrarAnticipo` | todos rechazan; cita y servicio siguen existiendo |
| T6 | lote bloqueado y lote caducado en las salidas | cancelar, devolver | bloqueado sigue `bloqueado` con + q; caducado con + q y fuera del stock vendible |
| T7 | servicio legado `cerrado` / `estatus_pago = 'cancelado'` / $0 | cancelar | ok; `estatus_pago` sigue `cancelado` |
| T8 | servicio con notas y 2 fotos | cancelar; luego `borrarFicha` | `tratamientosEnCabina` lo excluye y renumera; `borrarFicha` borra sus 2 fotos |
| T9 | clienta cuyo último servicio se cancela | `listarMantenimientosNoProgramados` | manda el servicio cerrado anterior |
| T10 | `cancelarServicioCerradoEnTx` dentro de una transacción del arnés que lanza al final | — | todo idéntico (AC-006) |
| T11 | descuento de productos aplicado | cancelar, devolver | descuento `aplicado`; `descuento_productos` y `total_productos` sin cambio; `descuentosDelRango` lo excluye |
| T12 | cualquier corrida | bitácora | `detalle` contiene `CL-` y no el nombre ficticio (AC-007) |

**Invariantes, todos = 0 (AC-008):**
```sql
SELECT COUNT(*) FROM pagos p JOIN servicios_realizados s ON s.id = p.servicio_realizado_id
 WHERE s.estatus = 'cancelado' AND p.estatus = 'cobrado';
SELECT COUNT(*) FROM salidas_inventario x JOIN servicios_realizados s ON s.id = x.servicio_realizado_id
 WHERE s.estatus = 'cancelado' AND s.inventario_devuelto = 1 AND x.estatus = 'vigente';
SELECT COUNT(*) FROM servicios_realizados s JOIN citas c ON c.id = s.cita_id
 WHERE s.estatus = 'cancelado' AND c.estado <> 'cancelada';
SELECT COUNT(*) FROM servicios_realizados
 WHERE (estatus = 'cancelado') <> (cancelado_at IS NOT NULL);
```
Más `npm run typecheck` y `npm run build`, y los greps de la migración (§21.2).

### 21.9 Gate 001 — por qué se dispara
Disparadores del canon (`Atlas/gates/architecture.md`, "When required"):
- **Cambia la propiedad de datos:**
  - primer escritor de `servicios_realizados.estatus = 'cancelado'`;
  - primer uso de `permitirLigadasAServicio`;
  - un orquestador fuera de `cobros.ts` dispara cancelaciones de pagos;
  - `recalcularEstatusEnTx` y `recalcularCacheDescuentosEnTx` cambian de contrato (congelado).
- **Cambio de BD significativo:** `0010` sobre una tabla padre de cuatro FKs, que corre sola en la
  única instalación.
- **API interna importante:** cambian `saldoServicio`, `estadoCuentaCita`, `CitaRow` y
  `DetalleServicioRealizado`.
- **Acoplamiento:** una transacción cruza cobros, inventario, citas y bitácora.
- **Caro de revertir:** no hay reactivación. Un pago cancelado no se descancela. El ajuste queda
  en el corte siguiente. El stock devuelto puede venderse de inmediato.

Superficies críticas tocadas, que llevan auditoría antes de integrar:
- **Dinero:** `serviciosRealizados.ts`, `cobros.ts`.
- **Migraciones:** `drizzle/0010_*`, `electron/db/schema.ts`.
- **PII:** `comprobantes.ts` por la guardia; textos de bitácora.

Tras el release: fila `0010` en `APPLIED-MIGRATIONS.md`.

## Addendum 2026-12-01 — lo implementado (CSC-B4)
Donde este addendum y el texto de arriba difieren, manda el addendum.

- **Notas y fotos (Decisión 3; reemplaza FR-004 "observaciones intactas", §10 "Sensitive Data", Q-003 "se conservan" y el aviso de §9):**
  - al cancelar, `observaciones` queda NULL y las filas de fotos (`archivos`, `foto_antes`/`foto_despues`) se borran dentro de la transacción;
  - los archivos se quitan del disco después del commit;
  - si alguno no se puede quitar, la operación devuelve `fotosNoBorradas`, la interfaz lo dice y la bitácora deja `fotos_servicio_no_borradas` (CSC-M1);
  - los comprobantes no se tocan;
  - el aviso del panel sugiere subir antes las fotos al servicio correcto.
- **§21.3, pasos agregados:**
  - antes del paso 4, rechazo si algún pago vigente tiene `fuente <> 'dinero'` (Gate, condición 5b);
  - en el paso 4, `observaciones = NULL`;
  - después del paso 8, borrado de las filas de fotos (rutas devueltas para después del commit).
- **§21.4, guardia agregada:** `citas.descartarMantenimiento` rechaza un servicio cancelado (Gate, condición 5a).
- **`saldoServicio`** exige `estatus` (Gate, condición 4).
- **Vista del servicio cancelado (FR-007, CSC-M2):** `PagosDeCita` muestra el ticket congelado en solo lectura (desglose, total, cobrado, saldo 0, pagos tachados, comprobantes) y `CitaDetalleModal` muestra motivo, fecha y destino del inventario.
- **T8 (§21.8):** `borrarFicha` ya no tiene fotos de ese servicio que borrar; se prueba que la foto se va del disco y de la BD y que el comprobante se queda.
- **§12:** `CitaDetalleModal` se abre desde Agenda (lista y calendario), Clientes, Dashboard y Corte; la acción vive ahí, así que está en las cinco.
- **Bitácora:** `servicio_cancelado` y `fotos_servicio_no_borradas` están en `ACCIONES_SENSIBLES` (CSC-B1). El detalle dice exactamente qué se borró (CSC-B3).
