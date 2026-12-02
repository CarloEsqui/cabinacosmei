# Análisis de crecimiento — Corte de caja (2026-12-01)

**Para qué:** decidir hacia dónde crece el corte de caja después de v0.3.0, con base en lo que hace el mercado, lo que falla en negocios parecidos y lo que se puede traer de otras industrias.

**Origen:** reporte de la cosmetóloga, 2026-12-01:
- **(a)** una cita se capturó dos veces y se cobró dos veces;
- **(b)** en el corte "solo sale la cantidad", y quiere ver de quién es cada pago, por ejemplo qué pagos forman el total de Tarjeta.

**Método:** investigación de escritorio del 2026-12-01 (centros de ayuda, documentación de desarrolladores, foros y blogs de proveedores) contrastada con el código actual. Marcas:
- **[Dato]:** con fuente; si solo se vio el extracto del buscador, dice "extracto";
- **[Inferencia]:** juicio propio;
- **[No confirmado]:** no se encontró documentación pública.

**PII:** ninguna. No se usó ningún dato de la cabina.

---

## 1. Dónde está hoy el corte (v0.3.0)

- **Lo que ya hace:**
  - pendiente desde el último corte, con totales por método;
  - corte que congela los totales, e historial;
  - ajustes negativos por pagos cancelados después de cortados;
  - lista "Quién pagó" con cada pago, que abre su cita o venta.
- **Nuevo en v0.3.0:**
  - **Desglose desplegable por método.** Un toque en "Tarjeta" muestra los pagos que forman ese total. Si el detalle no suma el total, aparece un aviso.
  - **Marca "¿Repetido?"** para pagos con la misma clienta, día, método y monto, y aviso antes de cortar.
  - **Avisos de cita duplicada:**
    - al agendar o reagendar;
    - al cerrar una cita cuando la clienta ya tiene otra cerrada ese día;
    - en el detalle de cada cita.

  Todo avisa y nada bloquea.
- **Lo que no hace:**
  - conteo físico de efectivo, fondo de caja o diferencia;
  - cotejo contra la terminal o el banco;
  - revisión de pendientes antes de congelar el corte;
  - exportar el corte;
  - verificar transferencias.

## 2. Qué hace el mercado

| Producto | Cierre de caja | Detalle por pago | Duplicados | Fuente |
|---|---|---|---|---|
| Fresha | Fondo inicial, conteo por denominación, depósito a banco, entradas y salidas de efectivo con nota | Reporte aparte "Payment transactions": clienta, referencia de cita, método; filtra por método | [No confirmado] | [Dato] [register](https://www.fresha.com/help-center/knowledge-base/sales/104061-manage-your-register), [transactions](https://www.fresha.com/help-center/knowledge-base/reports/101492-payment-transactions-article-1) |
| Square | Esperado contra real, solo de efectivo; un reporte cerrado no se edita | Reportes aparte | [No confirmado] | [Dato, extracto] [cash drawer](https://squareup.com/help/us/en/article/8358) |
| Zenoti | Ajuste = real − esperado; opción para bloquear cobros si no se cerró el día anterior | [No confirmado] | [No confirmado] | [Dato, extracto] [register closure](https://help.zenoti.com/en/point-of-sale/point-of-sale-faqs/troubleshooting-common-register-closure-issues.html) |
| Mangomint | "Even, over, or short"; conteo imprimible | Actividad del cajón | [No confirmado] | [Dato] [closeout](https://www.mangomint.com/learn/cash-drawer-daily-close-out/) |
| DaySmart | Conteo por denominación; tarjetas como total, sumando vouchers a mano | No descrito | [No confirmado] | [Dato] [balancing](https://desktophelp.daysmartsalon.com/en/articles/9302222-cash-drawer-balancing-overview) |
| Phorest | Cash up; la tarjeta cuadra sola con su terminal integrada | Cotejar contra el reporte de transacciones | [No confirmado] | [Dato, extracto] [cash up](https://support.phorest.com/hc/en-us/articles/360017503060) |
| Shift4 Salon & Spa | X Report y Close Day por método | — | Diálogo "Duplicate Request": misma tarjeta y mismo monto en poco tiempo, se puede aceptar | [Dato, extracto] [duplicate](https://shift4.zendesk.com/hc/en-us/articles/17601680265363-Resolve-Duplicate-Request-Dialog) |
| AgendaPro (LATAM) | Apertura con fondo, arqueo; conciliación con terminal integrada | Responsable por cobro | Menciona "duplicidad en pagos cuando se realizan manualmente" como problema | [Dato, blog del proveedor] [control de caja](https://agendapro.com/blog/control-de-caja-en-salones-de-belleza/) |
| Toast (restaurantes) | Close Out Day: no deja cerrar con cuentas abiertas; Z Report; aprobación si la diferencia pasa un umbral | Z Report por método | — | [Dato] [Z report](https://support.toasttab.com/en/article/Close-Out-Day-Z-Report-Auto-Capture) |
| Vagaro, Boulevard, Mindbody, Clip | [No confirmado] | [No confirmado] | [No confirmado] | Sin documentación pública legible |

**Lectura [Inferencia]:**
- El estándar es "esperado contra contado", **solo para efectivo**. La tarjeta se cuadra integrando la terminal propia del proveedor.
- Ninguno de los que se pudieron verificar pone **en la pantalla del corte** qué pagos forman el total de tarjeta: lo mandan a un reporte aparte. Con el desglose desplegable, v0.3.0 está por delante en el punto (b).
- Los programas de citas evitan el traslape de la **profesional**, no la cita repetida de la misma **clienta**. Hay usuarios que piden justo ese aviso ([Optios](https://feedback.optios.net/nl/p/waarschuwing-voor-klant-op-de-online-booking-bij-meerdere-afspraken-op-dezelfde), extracto). Es un hueco del mercado, y v0.3.0 ya lo cubre.

## 3. Qué falla en negocios parecidos

Causas de descuadre más citadas [Dato]:
1. **Método de pago equivocado,** por ejemplo efectivo capturado como tarjeta ([Shopify](https://www.shopify.com/blog/balancing-a-cash-drawer); Square y Phorest, extracto).
2. **Pagos duplicados por captura manual** ([AgendaPro](https://agendapro.com/blog/control-de-caja-en-salones-de-belleza/)). En terminal, el doble cobro casi siempre viene del **reintento** tras un error ([Heartland](https://heartlandpos.zendesk.com/hc/en-us/articles/6949521573019-Duplicate-Transactions-and-Charges-for-HR), extracto).
3. **Anticipo y saldo que parecen duplicado** ([Phorest](https://www.phorest.com/?p=134745), extracto).
4. **Cobros hechos después del corte** y varios cortes en un día (Phorest y comunidad Square, extracto).
5. **Errores que no se pueden corregir** en un corte ya cerrado (comunidad Square, extracto).
6. **Comprobantes de transferencia falsos** en México. Se verifican con la clave de rastreo en el [CEP de Banxico](https://www.banxico.org.mx/cep/) (extracto).
7. **Fugas que se notan en la tendencia,** no en un día suelto: crecen las cancelaciones y los descuentos ([Yeo & Yeo](https://www.yeoandyeo.com/resource/stop-fraud-at-the-front-desk), extracto).

[Inferencia] Con una sola usuaria-dueña, el valor de los controles está en **cazar errores propios**, no robo. Por eso importan más el método equivocado, el duplicado y la transferencia sin verificar que el conteo a ciegas.

## 4. Pensamiento cruzado: ideas de otras industrias

| Industria | Qué hacen allá | Traducción a la cabina [Inferencia] |
|---|---|---|
| **Hoteles: night audit** | Antes de cerrar el día contable, revisan folios, tarifas y pagos, y marcan discrepancias "for follow-up" ([Mews](https://mews.com/en/blog/hotel-night-audit-automation)) | **Revisión del día antes del corte:** una lista de excepciones (posibles duplicados, citas atendidas con saldo, tarjeta o transferencia sin comprobante, anticipos de citas canceladas, ajustes). Cada una se resuelve o se marca "revisado". |
| **Restaurantes: Close Out Day / corte X y Z** | El Z definitivo sale solo cuando todo cuadra; el X es preliminar ([Toast](https://support.toasttab.com/en/article/Close-Out-Day-Z-Report-Auto-Capture)) | Lo pendiente ya funciona como un X. Hay que hacerlo explícito ("vista previa") y que "Hacer corte" pase por la revisión del día. |
| **Facturación médica: duplicate claim detection** | Dos niveles: el duplicado **exacto** se rechaza y el **posible** se retiene para revisión humana. Clave: misma paciente, fecha, procedimiento y proveedor ([CMS](https://www.cms.gov/Research-Statistics-Data-and-Systems/Monitoring-Programs/Medicare-FFS-Compliance-Programs/Recovery-Audit-Program/Approved-RAC-Topics-Items/0091-Exact-Duplicate-Claims), [TRICARE](https://manuals.health.mil/pages/DisplayManualHtmlFile/2023-09-25/AsOf/TO15/C8S9.html), extracto) | Es el modelo que sigue v0.3.0: "misma clienta, mismo día" es el "posible duplicado" y se deja a revisión humana. Siguiente nivel: "fuerte" = mismo destino (misma cita o venta), monto y método en pocos minutos, avisado en el momento de cobrar. |
| **Procesadores de pago: idempotencia y ventanas** | Stripe repite la respuesta de la primera petición con la misma clave ([Stripe](https://docs.stripe.com/api/idempotent_requests)); Clover marca `POTENTIAL_DUPLICATE` con la misma tarjeta en 1 h ([Clover](https://docs.clover.com/docs/checking-for-duplicate-payments)); Braintree usa 30 s ([Braintree](https://developer.paypal.com/braintree/articles/control-panel/transactions/duplicate-checking)) | Hoy los botones de cobro se desactivan mientras guardan (`isPending`): eso cubre el doble clic. Una clave de idempotencia en la BD solo se justifica si aparece un duplicado que no venga de capturar dos veces. |
| **Cuentas por pagar: three-way match** | Se paga solo si coinciden orden, recepción y factura, con tolerancia ([Microsoft](https://learn.microsoft.com/en-us/dynamics365/finance/accounts-payable/three-way-matching-policies), extracto) | **Triple cotejo de tarjeta:** app ↔ cierre de la terminal ↔ depósito en el banco. El primer paso, app ↔ terminal, es barato: un campo con el total del cierre de la terminal y la diferencia contra "Tarjeta". |
| **Gasolineras y farmacias: corte por turno con soportes** | Se anexan el cierre del POS y los vouchers; los vales se cuadran como usados contra emitidos, buscando folios repetidos ([Cursa](https://cursa.app/es/pagina/control-de-medios-de-pago-efectivo-tarjetas-transferencias-y-vales), extracto) | Aplica directo a las tarjetas de regalo y cupones en diseño: folio único, canje validado y "emitidos contra canjeados" en el corte. |
| **Fintech: velocity rules** | Conteo y monto por llave dentro de una ventana, con umbrales ajustados a datos reales ([Stripe](https://stripe.com/gb/resources/more/what-is-a-velocity-check-in-payments-what-businesses-should-know), extracto) | Panel mensual de cancelaciones, descuentos y ajustes, que avisa si suben frente al promedio. |
| **Banca mexicana: CEP / SPEI** | La clave de rastreo prueba que la transferencia se acreditó | Campo "clave de rastreo" en pagos por transferencia: avisa si se repite y marca "verificado" con fecha. |

## 5. Hoja de ruta propuesta

Orden: primero lo que ataca los dos problemas reportados, luego lo que previene los descuadres más frecuentes y al final la conciliación avanzada. Esfuerzo: S = días, M = 1–2 semanas, L = más.

| # | Oportunidad | Estado | Esfuerzo | Impacto | ¿Gate / auditoría? |
|---|---|---|---|---|---|
| 1 | Desglose por método con la lista de pagos | **Hecho en v0.3.0** | S | Alto | Auditoría DDP (Dinero) |
| 2 | Aviso de cita posiblemente duplicada (agendar, cerrar, detalle) | **Hecho en v0.3.0** | S | Alto | Auditoría DDP |
| 3a | Pago repetido marcado en el corte (clienta, día, método y monto) | **Hecho en v0.3.0** | S | Alto | Auditoría DDP |
| 3b | Aviso **al cobrar** de pago repetido fuerte (misma cita o venta, monto y método) y de **sobrepago** | Siguiente | S | Alto | Auditoría (cobros.ts) |
| 4 | **Revisión del día antes del corte** (night audit): excepciones que se resuelven o se marcan "revisado" | Siguiente | M | Alto | Gate 001 si guarda "revisado" en BD |
| 5 | **Cotejo de tarjeta contra la terminal:** total del cierre de la terminal y diferencia | Siguiente | S–M | Alto | Gate 001 (columna nueva en `cortes`) |
| 6 | Clave de rastreo en transferencias, con aviso de repetida y estado "verificado" | Después | S | Medio–Alto | Gate 001 (columnas en `pagos`) |
| 7 | Conteo de efectivo: fondo, contado contra esperado, nota si hay diferencia | Después | M | Medio | Gate 001 |
| 8 | Corte imprimible y exportable (PDF o CSV) para el contador | Después | S–M | Medio | Auditoría (PII en exportación) |
| 9 | Aviso al abrir la app si hay pagos de días anteriores sin cortar | Después | S | Bajo–Medio | — |
| 10 | Panel mensual de cancelaciones, descuentos y ajustes contra el promedio | Después | M | Medio–Bajo | — |
| 11 | Conciliación con el banco (tercer cotejo de tarjeta) | Más adelante | L | Medio | Gate 001 |
| 12 | Tarjetas de regalo y cupones: emitidos contra canjeados | Con su diseño | M | Medio | Ya en investigación (2026-11-04) |
| 13 | Clientas duplicadas: aviso por mismo teléfono y fusión | Más adelante | M | Bajo–Medio | Gate 001 (fusionar datos) |

**Recomendación [Inferencia]:** el siguiente paquete es **3b + 4 + 5**.
- La revisión del día es el contenedor natural de los avisos de duplicado y sobrepago.
- El cotejo contra la terminal ataca la causa de descuadre más citada (método equivocado).
- Combinados, convierten el corte de "registrar totales" en "cerrar el día con confianza". Ningún competidor verificado lo ofrece así para una terminal no integrada.

## 6. Decisiones de diseño tomadas en v0.3.0

- **Avisar, no bloquear.** Es el modelo de dos niveles de la facturación médica y el de Shift4 y Clover: el aviso se puede aceptar. En una cabina hay casos legítimos, como dos servicios el mismo día o dos abonos iguales.
- **Regla de cita duplicada más amplia que la del mercado:** cualquier otra cita viva de la misma clienta ese día, no solo con el mismo servicio u horario. En una cabina de una sola persona, dos citas el mismo día de la misma clienta son raras y vale la pena verlas.
- **Regla de pago repetido:** clienta + día + método + monto exacto (redondeado al centavo). No se comparan las ventas sin clienta ni los cobros ya cancelados. Los umbrales (por ejemplo ±$1 o ventana de minutos) se ajustan cuando haya datos reales.
- **Sin cambios en la BD ni en el servidor:** son funciones puras sobre datos que la pantalla ya carga (`shared/duplicados.ts`).

## 7. Limitaciones

- No hay documentación pública legible del cierre de caja de Vagaro, Boulevard, Clip ni Mindbody.
- Varias páginas (Phorest, Zenoti, Mercado Pago, Heartland, TRICARE) solo se vieron en el extracto del buscador.
- AgendaPro y Mercado Pago son blogs del propio proveedor, con tono promocional.
- La cifra de pérdida "entre 3 % y 10 %" que da AgendaPro no tiene fuente original y no se usa aquí.
- Lo fiscal (CFDI global) queda fuera: se confirma con el contador.
