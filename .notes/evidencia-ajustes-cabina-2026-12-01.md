# Evidencia para auditoría — Ajustes de cabina: ficha clínica, detalle del corte y "Se vende en mostrador" (2026-12-01)

**Responde a:** [auditoria-ajustes-cabina-2026-12-01.md](auditoria-ajustes-cabina-2026-12-01.md). Veredicto: APTO CON CONDICIONES. Hallazgos: C0 / A1 / M4 / B6.

**Responsable:** sesión de Claude Code del 2026-12-01. Los comandos de git y la generación de migraciones (`npm run db:generate`) los corre el dueño.

**PII:**
- Las pruebas corrieron sobre una copia de la BD de **demostración**: 20 clientas `demo-…`, fuera del repo.
- Este reporte solo lleva conteos y códigos. La fila de ejemplo del arnés se imprime enmascarada.
- No se leyó ninguna BD de la instalación real.

## RESPUESTAS a los hallazgos

1. **AJC-A1 — `schema.ts` con columnas de CIT-C1 sin migración. RESUELTO.**
   - El dueño generó `drizzle/0010_cancelar_servicio.sql` con `npm run db:generate`: 4 `ALTER TABLE … ADD`, sin recrear la tabla.
   - El arnés volvió a correr con la carpeta `drizzle/` **real del repo**: un `diff -r` entre la copia y el repo no muestra diferencias.
   - Resultado: `0009 y 0010 aplicadas por migrate() (11 registros)`. Las cuatro columnas existen.
   - CIT-C1 tiene su propia auditoría y evidencia ([evidencia-cancelar-servicio-cerrado-2026-12-01.md](evidencia-cancelar-servicio-cerrado-2026-12-01.md)).
   - Se publica todo junto en v0.3.0: la Decisión A de la auditoría queda en "una sola publicación con las dos migraciones, cada una con su auditoría".
2. **AJC-M1 — La cita abierta desde el corte era una copia de un solo uso. CORREGIDO** como propone la auditoría.
   - `PagosDelCorte.tsx:31-35` guarda solo `citaAbiertaId` y lee la cita con `useQuery(["citas","una",id])`. El servicio filtra por `citaId` (nuevo en `citasFiltroSchema`, `min(1)`).
   - `invalidarDinero` invalida el prefijo `"citas"`, y desde 2026-12-01 también `"corteHistorial"`.
   - Si la cita ya no existe, aparece un toast (en un `useEffect`) en lugar de un modal vacío.
3. **AJC-M2 — Comentario y mensaje falsos sobre los cortes anteriores a la 0005. CORREGIDO en el texto; la verificación sobre datos reales queda PENDIENTE.**
   - `corte.ts:256-258` ahora dice que la 0005 sí ligó esos pagos y que un corte sin filas es un corte que no tuvo pagos de dinero.
   - El mensaje del modal es "Este corte no tiene pagos registrados en detalle; solo se conserva su total por método".
   - Desde 2026-12-01 hay una red en pantalla: si los pagos de un método no suman su total, el desglose lo dice (ver la auditoría DDP).
   - Las dos consultas de §6 se corrieron sobre una copia migrada del respaldo real del 2026-11-05: 0 cortes que no cuadran y 0 cortes sin pagos ligados. Ver "Respaldo real" en [evidencia-cancelar-servicio-cerrado-2026-12-01.md](evidencia-cancelar-servicio-cerrado-2026-12-01.md).
4. **AJC-M3 — El cierre no ofrecía cómo marcar productos a la venta. CORREGIDO**, opción (a) de la Decisión B.
   - "Productos vendidos" del cierre lista solo los marcados y tiene el enlace "Elegir productos a la venta" (`CierreCitaModal.tsx:336-350`). Abre `ProductosALaVentaModal` fuera del modal del cierre, para que quede encima.
   - El mensaje del servidor ya no sugiere registrarlo "como usado": "… es de uso en cabina. Márcalo como "Se vende en mostrador" para venderlo." (`serviciosRealizados.ts:231`).
5. **AJC-M4 — El arnés probaba menos de lo que decía. CORREGIDO.** Las aserciones nuevas, con su salida:
   - `la ficha guardada (formato previo) se lee con sus respuestas reales (4 comparadas)`: compara respuestas conocidas, ya no la clave de `fichaVacia()`.
   - `cierre: CONSUMIR un producto de cabina sí se permite y el cierre termina`: exige que no haya error y que el servicio quede `cerrado`.
   - `hay una ficha guardada en la copia` y `hay un pago cortado para probar 'Cancelado después'`: si falta el caso, la prueba falla; ya no se salta en silencio.
   - `guardar sin cambios no crea una versión nueva`.
   - `cobro cortado y cancelado después: sigue en su corte marcado 'Cancelado después'`.
   - `filtro de fuente: un pago que no es dinero no aparece en el detalle`.
   - `IPC/zod: productoInputSchema …` y `IPC/zod: citasFiltroSchema acepta citaId y rechaza vacío`.
6. **AJC-B1 — Encabezado de la 0009. CORREGIDO.**
   - La advertencia cita el bloqueo real (`inventario.ts:620-622`).
   - Tiene las líneas TRANSACCIÓN y Convenciones, como la 0008.
   - La 0010 y este archivo de evidencia ya existen.
7. **AJC-B2 — Regla de `VERSION_FORMULARIO`. CORREGIDO.** `fichaClinica.ts:5-10` dice:
   - **quitar, renombrar o cambiar el sentido** de una clave sube la versión;
   - **agregar** una pregunta no la sube;
   - qué pasa si se sube: `leerVersion` trata las versiones viejas como "formato anterior".
8. **AJC-B3 — Fecha y hora de los ajustes. CORREGIDO.**
   - Un ajuste toma fecha y hora de `cancelado_at` (`corte.ts:215-216`) y se ordena por ese mismo campo (`:200`).
   - El arnés afirma `y aparece como ajuste negativo en el pendiente, fechado el día de la cancelación`.
9. **AJC-B4 — Las fichas existentes no tienen las dos respuestas nuevas. NOTA PARA EL DUEÑO.**
   - Al publicar hay que avisar a la cosmetóloga: las clientas con ficha necesitan que se les pregunte por enfermedad autoinmune y por procedimientos estéticos.
   - Mientras no se respondan, esas dos preguntas no encienden Precaución, aunque el contador de pendientes sí las cuenta.
10. **AJC-B5 — `tipos_producto.se_vende` frente a la marca por producto. ACEPTADO como recomienda la auditoría** ("Qué NO perseguir ahora"). Se reabre si la cosmetóloga confunde las dos casillas.
11. **AJC-B6 — Repetir una venta omite en silencio las líneas que ya no están a la venta. ACEPTADO como recomienda la auditoría.** No tiene efecto en dinero y está declarado en el encabezado de la 0009.

## Corrida final (servicios reales en Electron, copia de la BD de demostración, `drizzle/` del repo)

```text
OK    0009 y 0010 aplicadas por migrate() (11 registros)
OK    columna se_vende_mostrador NOT NULL default false
OK    arrancan todos sin marcar
OK    pendiente: nº de cobros = cantidadPagos
OK    pendiente: nº de ajustes = cantidadAjustes
OK    pendiente: suma del detalle = total neto
OK    historial: todos los cortes con detalle cuadran (90/90; 0 sin pagos ligados)
OK    cada fila trae a quién: clienta, o venta (con o sin referencia)
OK    descripción nunca vacía; ventas con folio VTA-
OK    cada fila abrible (cita o venta)
OK    hay un pago cortado para probar 'Cancelado después'
OK    cobro cortado y cancelado después: sigue en su corte marcado 'Cancelado después'
OK    y aparece como ajuste negativo en el pendiente, fechado el día de la cancelación
OK    filtro de fuente: un pago que no es dinero no aparece en el detalle
OK    resumenInventario expone seVendeMostrador
OK    venta de producto de cabina se rechaza en el servidor
OK    marcado, la venta pasa
OK    actualizar sin el campo conserva la marca
OK    bitácora registra marcar y desmarcar
OK    producto inexistente se rechaza
OK    cierre: vender producto de cabina se rechaza
OK    cierre rechazado deja el servicio abierto
OK    cierre: CONSUMIR un producto de cabina sí se permite y el cierre termina
OK    IPC/zod: productoInputSchema acepta seVendeMostrador y lo deja opcional
OK    IPC/zod: citasFiltroSchema acepta citaId y rechaza vacío
OK    ficha vieja sin las claves nuevas → 'sin responder'
OK    las dos encienden Precaución
OK    hay una ficha guardada en la copia
OK    la ficha guardada (formato previo) se lee con sus respuestas reales (4 comparadas)
OK    guardar sin cambios no crea una versión nueva
OK    sus versiones previas también se leen
todas pasan
```

31 de 31. La BD de prueba se descarta al terminar.

## Pendiente antes de dar el release por verificado

- **Prueba de la interfaz.** El dueño decidió el 2026-12-01 que la cosmetóloga revise la versión publicada y que los fallos se atiendan con un release correctivo.
- **`APPLIED-MIGRATIONS.md`:** la fila de la 0009 se agrega cuando la instalación abra con v0.3.0 (`__drizzle_migrations` = 11).

## Verificación de contrato

`npm run typecheck` y `npm run build`: verdes el 2026-12-01, con el árbol completo de v0.3.0.
