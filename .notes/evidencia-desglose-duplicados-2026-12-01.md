# Evidencia para auditoría — Desglose por método del corte y avisos de duplicados (2026-12-01)

**Responde a:** [auditoria-desglose-duplicados-2026-12-01.md](auditoria-desglose-duplicados-2026-12-01.md). Veredicto: APTO CON CONDICIONES. Hallazgos: C0 / A1 / M2 / B6.

**Responsable:** sesión de Claude Code del 2026-12-01. Los comandos de git los corre el dueño.

**Contexto:** [analisis-crecimiento-corte-2026-12-01.md](analisis-crecimiento-corte-2026-12-01.md), oportunidades 1, 2 y 3a.

**PII:**
- Las pruebas usaron casos sintéticos y una copia de la BD de **demostración**, fuera del repo.
- Solo hay conteos.
- El cambio no agrega escrituras, IPC ni datos personales nuevos en pantalla: usa los que ya mostraba "Quién pagó".

## RESPUESTAS a los hallazgos

1. **DDP-A1 — La interfaz no se ha ejecutado. DIFERIDO por decisión del dueño.**
   - El dueño decidió el 2026-12-01 que la cosmetóloga revise la versión publicada y que los fallos se atiendan con un release correctivo.
   - Riesgo acotado: el cambio solo agrega avisos y casillas; ninguna escritura depende de él.
   - El peor caso es un botón que se quede deshabilitado. B1 se corrigió para que una consulta fallida no lo trabe (punto 4).
   - La lista de prueba manual de la auditoría (§6, pasos 1 a 7) es la guía para esa revisión.
2. **DDP-M1 — El aviso de descuadre podía esconder un descuadre real. CORREGIDO** como propone la auditoría, en `DesglosePorMetodo.tsx`. Ahora:
   - el renglón dice "No cuadra" y explica la diferencia **aunque esté plegado**;
   - un total sin ningún pago en el detalle cuenta como descuadre, con el texto "No hay pagos de X en el detalle…";
   - un método que está en el detalle y no en los totales se muestra como renglón con total $0, y por lo tanto como descuadre;
   - **no se juzga** si el detalle no está listo, ni si el corte no tiene ningún pago en el detalle. Ese caso lo explica el modal ("solo se conserva su total por método").
   - **Comprobación previa:** sobre la copia, la versión anterior ya cuadraba en los 115 renglones de los 92 cortes (`pruebaMetodos`). La consulta de la auditoría da `0 | 0 | 0` en la copia. Con datos así, el cambio no hace aparecer ningún aviso nuevo.
3. **DDP-M2 — Texto del aviso en cortes históricos. CORREGIDO el texto y VERIFICADO sobre el respaldo real.**
   - **Pendiente:** "Revísalo antes de hacer el corte."
   - **Historial:** "Este corte se registró con ese total; el detalle se arma con los pagos ligados a él y no coincide."
   - La consulta de la Decisión A, sobre una copia migrada del respaldo real del 2026-11-05, da `0 | 0 | 0`: ningún corte histórico mostrará el aviso. Ver "Respaldo real" en [evidencia-cancelar-servicio-cerrado-2026-12-01.md](evidencia-cancelar-servicio-cerrado-2026-12-01.md). Ese respaldo es anterior a la v0.2.0.
4. **DDP-B1 — Los avisos de cita dejaban pasar mientras la consulta cargaba. CORREGIDO.**
   - "Agendar cita" se desactiva mientras se revisa el día, si hay clienta y fecha (`NuevaCitaModal.tsx`).
   - "Cerrar cita" exige que la revisión haya terminado (`CierreCitaModal.tsx`).
   - Si la consulta **falla**, no se traba: aparece "No se pudo revisar si…" y se deja continuar. Es la regla de "avisar, no bloquear".
5. **DDP-B2 — Límites de la regla de pagos repetidos. ACEPTADO como recomienda la auditoría** ("Qué NO perseguir ahora").
   - Los límites están escritos en `shared/duplicados.ts` y en el análisis de crecimiento.
   - El aviso al momento de cobrar, que es la oportunidad 3b, cubrirá el caso de pagos que caen en cortes distintos.
6. **DDP-B3 — Cancelar el último pago de un método desplegado cierra de golpe el modal abierto. ACEPTADO por ahora:** no tiene efecto en los datos y se corrige si la revisión de la cosmetóloga lo confirma molesto.
7. **DDP-B4 — La casilla "es otra cita" no deja rastro en bitácora. ACEPTADO como recomienda la auditoría.**
8. **DDP-B5 — Error de carga mostrado como "sin detalle" y aviso instantáneo entre refrescos. CORREGIDO.**
   - **Error de carga:** el modal del historial dice "No se pudo cargar el detalle de este corte…" en rojo.
   - **Entre refrescos:** el pendiente solo compara cuando el resumen y el detalle están cargados y ninguno se está refrescando (`Corte.tsx`, `detalleListo`).
9. **DDP-B6 — Fricción al reagendar con dos citas legítimas el mismo día. ACEPTADO como recomienda la auditoría.**

## Pruebas

**Reglas puras (`shared/duplicados.ts`), 9 casos sintéticos:**

```text
OK    mismo clienta/día/método/monto: marca ambos lados (y el 300.001 redondea igual)
OK    otro método no se marca
OK    ventas sin clienta no se comparan
OK    ajustes y cancelados después no cuentan
OK    otro día no se marca
OK    un solo pago no se marca
OK    otras vivas del día excluyen la propia y las inactivas
OK    al crear (sin id) cuenta todas las vivas
OK    cerradas del día excluyen la propia
todas pasan
```

**Servicios reales en Electron, sobre la copia de la BD de demostración:**

```text
OK    cada método de cada corte cuadra con su detalle (115 renglones en 92 cortes; métodos: Efectivo, Transferencia, Tarjeta)
OK    pendiente: cada método cuadra con su detalle
  pagos marcados ¿Repetido? en el historial (datos demo): 0; en el pendiente: 0
todas pasan
```

**Qué NO prueba esto:** la copia no tiene ningún pago repetido, corte sin detalle ni par de citas cerradas el mismo día (auditoría, §3). Esas ramas solo están probadas en los casos sintéticos y por lectura del código.

## Pendiente

- La revisión de la interfaz por la cosmetóloga sobre la versión publicada (DDP-A1).
- En el respaldo real había 1 par de citas vivas de la misma clienta el mismo día: el aviso nuevo aparecerá en su detalle desde el primer día.

## Verificación de contrato

`npm run typecheck` y `npm run build`: verdes el 2026-12-01, después de las correcciones de este reporte.
