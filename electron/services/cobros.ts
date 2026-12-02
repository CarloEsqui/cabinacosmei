import { randomUUID } from "node:crypto";
import { and, eq, gte, inArray, isNotNull, isNull, lte, ne, or } from "drizzle-orm";
import { getDb } from "../db";
import { pagos, serviciosRealizados, citas, clientes, salidasInventario, descuentosServicio, ventasMostrador } from "../db/schema";
import { verificarPin } from "./auth";
import { tieneComprobante, tieneComprobanteVenta } from "./archivos";
import { existeSeleccion } from "./seleccionesArchivo";
import { obtenerConfig } from "./config";
import { registrarAccion } from "./bitacora";
import { fechaLocalIso } from "../../shared/fechas";
import type {
  AbonoInput,
  AnticipoInput,
  CancelarPagoInput,
  DescuentoCaptura,
  DescuentoInput,
  LineaPago,
  QuitarDescuentoInput,
} from "../../shared/schemas";
import { requiereEvidencia } from "../../shared/schemas";
import { calcularDescuento, etiquetaMotivo, validarDescuento } from "../../shared/descuentos";
import type { DescuentoRow, EstadoCuentaCita, PagoRow } from "../../shared/types";

/**
 * Módulo de cobro v2 (spec .notes/spec-modulo-cobro-2026-11-04.md, migración 0005).
 *
 * ÚNICO escritor de la tabla `pagos` (Gate 001 del cobro, condición 5): el cierre de cita, el
 * corte, los abonos, los anticipos y las cancelaciones pasan por aquí. Y ÚNICA definición de total,
 * cobrado y saldo (condición 6): todo lector de dinero usa `totalTicket`, `cobradoPorServicio`,
 * `saldoServicio` y `saldosPorCliente` en vez de sumar por su cuenta.
 *
 * También es el ÚNICO escritor de `descuentos_servicio` y de la caché `descuento_servicio` /
 * `descuento_productos` de `servicios_realizados` (Gate de descuentos, condición 4).
 *
 * Venta de mostrador (migración 0008; Gate de la venta, condiciones 4 y 5): también es el ÚNICO
 * escritor de `ventas_mostrador.estatus_pago` y `ventas_mostrador.descuento`, y la única definición
 * del neto de una venta (`totalVenta`). La cabecera la escribe ventasMostrador.ts, que llama aquí.
 *
 * Dependencias: este módulo no importa ventasMostrador.ts ni los módulos de la Parte B (tarjetas de
 * regalo, cupones); ellos lo llaman a él (Gate, condición 5).
 */

type Db = ReturnType<typeof getDb>;
// Estructural: acepta `db` o el `tx` de una transacción (como inventario.ts y bitacora.ts).
interface DbOTx {
  select: Db["select"];
  insert: Db["insert"];
  update: Db["update"];
}

export type EstatusPago = "pagado" | "parcial" | "pendiente";

/** Tolerancia para comparar dinero en REAL (BR-002, FR-003). */
export const TOLERANCIA = 0.005;

/** BR-007: todo monto se redondea a 2 decimales en el servidor antes de guardar y de comparar. */
export function redondearDinero(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

// ---------------------------------------------------------------------------
// Definición única de total, cobrado y saldo (FR-008)
// ---------------------------------------------------------------------------

/**
 * Lo que todo lector de dinero selecciona de `servicios_realizados`. Los descuentos son OBLIGATORIOS
 * en el tipo: un lector que los olvide no compila (Gate de descuentos, condición 4).
 */
export interface MontosTicket {
  precio: number | null;
  totalProductos: number | null;
  descuentoServicio: number;
  descuentoProductos: number;
}

/**
 * Total del ticket = (precio − descuento del servicio) + (productos − descuento de productos).
 * FR-002 del cobro y BR-003 de descuentos: una sola definición.
 */
export function totalTicket(s: MontosTicket): number {
  return redondearDinero(
    (s.precio ?? 0) - s.descuentoServicio + (s.totalProductos ?? 0) - s.descuentoProductos,
  );
}

/** FR-003. Un total de $0 sin pagos queda "pagado": no se debe nada. */
export function derivarEstatusPago(total: number, cobrado: number): EstatusPago {
  if (cobrado >= total - TOLERANCIA) return "pagado";
  if (cobrado > 0) return "parcial";
  return "pendiente";
}

/**
 * Saldo de un servicio. El "cancelado" legado de estatus_pago (cierre viejo) no debe nada, y un
 * servicio con estatus "cancelado" (0010, CIT-C1) tampoco: su estatus_pago queda congelado. El
 * estatus es OBLIGATORIO (Gate de CIT-C1, condición 4): un lector que no lo pase no compila.
 */
export function saldoServicio(
  s: MontosTicket & { estatusPago: string; estatus: string },
  cobrado: number,
): number {
  if (s.estatusPago === "cancelado" || s.estatus === "cancelado") return 0;
  return Math.max(0, redondearDinero(totalTicket(s) - cobrado));
}

/** Σ pagos cobrados LIGADOS a cada servicio. No incluye anticipos aún sin aplicar. */
export function cobradoPorServicio(db: Pick<DbOTx, "select">, servicioIds: string[]): Map<string, number> {
  const mapa = new Map<string, number>();
  if (servicioIds.length === 0) return mapa;
  const filas = db
    .select({ servicioRealizadoId: pagos.servicioRealizadoId, monto: pagos.monto })
    .from(pagos)
    .where(and(eq(pagos.estatus, "cobrado"), inArray(pagos.servicioRealizadoId, servicioIds)))
    .all();
  for (const p of filas) {
    if (!p.servicioRealizadoId) continue;
    mapa.set(p.servicioRealizadoId, redondearDinero((mapa.get(p.servicioRealizadoId) ?? 0) + p.monto));
  }
  return mapa;
}

export interface SaldoCliente {
  serviciosCerrados: number;
  totalServicios: number;
  totalCobrado: number;
  saldo: number;
}

/**
 * Saldo por clienta = Σ saldos de sus servicios CERRADOS no cancelados (FR-008, AC-006). No resta
 * anticipos de citas sin cerrar ni dinero que no pertenezca a un servicio. `clienteIds` vacío o
 * ausente = todas las clientas.
 */
export function saldosPorCliente(db: Pick<DbOTx, "select">, clienteIds?: string[]): Map<string, SaldoCliente> {
  const condiciones = [eq(serviciosRealizados.estatus, "cerrado"), ne(serviciosRealizados.estatusPago, "cancelado")];
  if (clienteIds && clienteIds.length > 0) condiciones.push(inArray(serviciosRealizados.clienteId, clienteIds));
  const servicios = db
    .select({
      id: serviciosRealizados.id,
      clienteId: serviciosRealizados.clienteId,
      precio: serviciosRealizados.precio,
      totalProductos: serviciosRealizados.totalProductos,
      descuentoServicio: serviciosRealizados.descuentoServicio,
      descuentoProductos: serviciosRealizados.descuentoProductos,
      estatusPago: serviciosRealizados.estatusPago,
      estatus: serviciosRealizados.estatus,
    })
    .from(serviciosRealizados)
    .where(and(...condiciones))
    .all();
  const cobrado = cobradoPorServicio(db, servicios.map((s) => s.id));

  const mapa = new Map<string, SaldoCliente>();
  const vacio = () => ({ serviciosCerrados: 0, totalServicios: 0, totalCobrado: 0, saldo: 0 });
  for (const s of servicios) {
    const c = cobrado.get(s.id) ?? 0;
    const acc = mapa.get(s.clienteId) ?? vacio();
    acc.serviciosCerrados += 1;
    acc.totalServicios = redondearDinero(acc.totalServicios + totalTicket(s));
    acc.totalCobrado = redondearDinero(acc.totalCobrado + c);
    acc.saldo = redondearDinero(acc.saldo + saldoServicio(s, c));
    mapa.set(s.clienteId, acc);
  }

  // Ventas de mostrador vigentes con clienta (0008; spec de la venta §22.5): su total y su saldo
  // cuentan en el saldo de la clienta. No cuentan como "servicios cerrados".
  const condVentas = [eq(ventasMostrador.estatus, "vigente"), isNotNull(ventasMostrador.clienteId)];
  if (clienteIds && clienteIds.length > 0) condVentas.push(inArray(ventasMostrador.clienteId, clienteIds));
  const ventas = db
    .select({
      id: ventasMostrador.id,
      clienteId: ventasMostrador.clienteId,
      totalProductos: ventasMostrador.totalProductos,
      descuento: ventasMostrador.descuento,
      estatus: ventasMostrador.estatus,
    })
    .from(ventasMostrador)
    .where(and(...condVentas))
    .all();
  const cobradoVentas = cobradoPorVenta(db, ventas.map((v) => v.id));
  for (const v of ventas) {
    if (!v.clienteId) continue;
    const c = cobradoVentas.get(v.id) ?? 0;
    const acc = mapa.get(v.clienteId) ?? vacio();
    acc.totalServicios = redondearDinero(acc.totalServicios + totalVenta(v));
    acc.totalCobrado = redondearDinero(acc.totalCobrado + c);
    acc.saldo = redondearDinero(acc.saldo + saldoVenta(v, c));
    mapa.set(v.clienteId, acc);
  }
  return mapa;
}

/**
 * Ingreso del SERVICIO, sin productos vendidos y neto de su descuento. Solo para reportes por tipo
 * de servicio (ingreso por hora, margen por servicio), donde una crema vendida en el ticket no es
 * ingreso del facial. Para "ventas" y saldos se usa `totalTicket`.
 */
export function ingresoDelServicio(s: { precio: number | null; descuentoServicio: number }): number {
  return redondearDinero((s.precio ?? 0) - s.descuentoServicio);
}

/**
 * Costo de los productos vendidos EN EL TICKET (salidas tipo venta con precio de venta, cobro v2),
 * por servicio. Va en el margen junto con su ingreso (`totalProductos`): las ventas anteriores a
 * la 0005 no tienen precio de venta ni ingreso en el ticket, así que tampoco cuentan su costo.
 */
export function costoProductosVendidos(db: Pick<DbOTx, "select">, servicioIds: string[]): Map<string, number> {
  const mapa = new Map<string, number>();
  if (servicioIds.length === 0) return mapa;
  const filas = db
    .select({ srId: salidasInventario.servicioRealizadoId, valor: salidasInventario.valor })
    .from(salidasInventario)
    .where(
      and(
        inArray(salidasInventario.servicioRealizadoId, servicioIds),
        eq(salidasInventario.tipoSalida, "venta"),
        eq(salidasInventario.estatus, "vigente"),
        isNotNull(salidasInventario.precioUnitarioVenta),
      ),
    )
    .all();
  for (const f of filas) {
    if (!f.srId) continue;
    mapa.set(f.srId, (mapa.get(f.srId) ?? 0) + (f.valor ?? 0));
  }
  return mapa;
}

/**
 * Dinero cobrado en un rango de fechas de pago (inclusivo): cobranza, métodos de pago, "Cobrado
 * hoy". Solo `fuente = dinero` (BR-010) y solo pagos vigentes.
 */
export function cobrosDeDinero(
  db: Pick<DbOTx, "select">,
  desde: string,
  hasta: string,
): { fecha: string; metodoPago: string; monto: number }[] {
  return db
    .select({ fecha: pagos.fecha, metodoPago: pagos.metodoPago, monto: pagos.monto })
    .from(pagos)
    .where(
      and(eq(pagos.fuente, "dinero"), eq(pagos.estatus, "cobrado"), gte(pagos.fecha, desde), lte(pagos.fecha, hasta)),
    )
    .all();
}

/** Pagos vigentes ligados a un servicio, para su detalle. */
export function pagosCobradosDeServicio(db: Pick<DbOTx, "select">, servicioId: string) {
  return db
    .select({ fecha: pagos.fecha, monto: pagos.monto, metodoPago: pagos.metodoPago })
    .from(pagos)
    .where(and(eq(pagos.servicioRealizadoId, servicioId), eq(pagos.estatus, "cobrado")))
    .orderBy(pagos.createdAt)
    .all();
}

/**
 * ¿La cita tiene CUALQUIER pago (anticipo o del servicio), vigente o cancelado? Un pago es
 * documento contable (CFF art. 30): una cita con pagos no se borra, se cancela (FR-009).
 */
export function citaTienePagos(db: Pick<DbOTx, "select">, citaId: string, servicioId?: string): boolean {
  const fila = db
    .select({ id: pagos.id })
    .from(pagos)
    .where(servicioId ? or(eq(pagos.citaId, citaId), eq(pagos.servicioRealizadoId, servicioId)) : eq(pagos.citaId, citaId))
    .get();
  return Boolean(fila);
}

/** Σ anticipos cobrados de una cita que todavía no se aplican a un servicio. */
export function anticiposSinAplicar(db: Pick<DbOTx, "select">, citaId: string): number {
  const filas = db
    .select({ monto: pagos.monto })
    .from(pagos)
    .where(and(eq(pagos.citaId, citaId), isNull(pagos.servicioRealizadoId), eq(pagos.estatus, "cobrado")))
    .all();
  return redondearDinero(filas.reduce((acc, p) => acc + p.monto, 0));
}

// ---------------------------------------------------------------------------
// Escritura dentro de transacciones (las usan el cierre y el corte)
// ---------------------------------------------------------------------------

interface RegistrarPagosInput {
  /** Null solo en un pago de venta de mostrador sin clienta (BR-002 de la venta). */
  clienteId: string | null;
  servicioRealizadoId?: string | null;
  citaId?: string | null;
  ventaMostradorId?: string | null;
  concepto: "servicio" | "anticipo" | "venta_mostrador";
  lineas: LineaPago[];
  /** BR-003 / Decisión D: día en que se cobra, nunca la fecha de la cita. */
  fecha: string;
  usuarioId?: string;
}

/**
 * Inserta 1..N pagos `cobrado` de dinero. Valida monto > 0 (redondeado) y método configurado.
 * `metodosValidos` viene de la config, leída FUERA de la transacción (obtenerConfig es async).
 */
export function registrarPagosEnTx(tx: DbOTx, input: RegistrarPagosInput, metodosValidos: string[]): string[] {
  // BR-002 de la venta de mostrador (Gate de la venta, condición 3): un pago tiene clienta, salvo
  // que pertenezca a una venta de mostrador. La regla vive aquí y no en un CHECK para que la Parte B
  // (venta_tarjeta) la extienda sin recrear `pagos` otra vez.
  if (input.concepto === "venta_mostrador" && !input.ventaMostradorId) {
    throw new Error("Un pago de venta de mostrador debe pertenecer a una venta.");
  }
  if (input.concepto !== "venta_mostrador" && input.ventaMostradorId) {
    throw new Error("Solo un pago de venta de mostrador se liga a una venta.");
  }
  if (!input.clienteId && input.concepto !== "venta_mostrador") {
    throw new Error("Este pago necesita una clienta.");
  }
  const ids: string[] = [];
  for (const linea of input.lineas) {
    const monto = redondearDinero(linea.monto);
    const metodo = linea.metodoPago.trim();
    if (monto <= 0) throw new Error("Cada pago debe ser mayor a $0.");
    if (!metodosValidos.includes(metodo)) {
      throw new Error(`"${metodo}" no es un método de pago configurado (${metodosValidos.join(", ")}).`);
    }
    const id = randomUUID();
    tx.insert(pagos)
      .values({
        id,
        clienteId: input.clienteId,
        servicioRealizadoId: input.servicioRealizadoId || null,
        citaId: input.citaId || null,
        ventaMostradorId: input.ventaMostradorId || null,
        concepto: input.concepto,
        fuente: "dinero",
        fecha: input.fecha,
        monto,
        metodoPago: metodo,
        estatus: "cobrado",
        usuarioId: input.usuarioId || null,
      })
      .run();
    ids.push(id);
  }
  return ids;
}

/** Liga un comprobante ya guardado a sus pagos (solo trazabilidad; los lista `archivos`). */
export function ligarComprobanteEnTx(tx: Pick<DbOTx, "update">, pagoIds: string[], archivoId: string) {
  if (pagoIds.length === 0) return;
  tx.update(pagos).set({ comprobanteArchivoId: archivoId }).where(inArray(pagos.id, pagoIds)).run();
}

/** COB-A2: el anticipo quedó registrado pero su comprobante no se pudo guardar. */
export function registrarAnticipoSinComprobanteGuardado(citaId: string, motivo: string, usuarioId?: string) {
  const db = getDb();
  const cita = db.select().from(citas).where(eq(citas.id, citaId)).get();
  const cliente = cita
    ? db.select({ codigo: clientes.codigoCliente }).from(clientes).where(eq(clientes.id, cita.clienteId)).get()
    : undefined;
  registrarAccion(db, {
    usuarioId,
    accion: "cobro_sin_comprobante",
    entidadTipo: "cita",
    entidadId: citaId,
    detalle: `${cita ? `${cita.fecha} ${cita.hora} · ` : ""}${cliente?.codigo ?? "clienta"} · anticipo registrado; el comprobante no se pudo guardar (${motivo}).`,
  });
}

export function sumaLineas(lineas: LineaPago[]): number {
  return redondearDinero(lineas.reduce((acc, l) => acc + redondearDinero(l.monto), 0));
}

/** BR-005: el estatus de pago lo escribe SOLO esta función, derivado de total y pagos. */
export function recalcularEstatusEnTx(tx: DbOTx, servicioId: string) {
  const s = tx.select().from(serviciosRealizados).where(eq(serviciosRealizados.id, servicioId)).get();
  if (!s) throw new Error("El servicio realizado no existe.");
  const total = totalTicket(s);
  const cobrado = cobradoPorServicio(tx, [servicioId]).get(servicioId) ?? 0;
  // Legado, o servicio cancelado (CIT-C1): el documento queda congelado y no se vuelve a evaluar,
  // igual que una venta cancelada (recalcularEstatusVentaEnTx).
  if (s.estatusPago === "cancelado" || s.estatus === "cancelado") {
    return { total, cobrado, saldo: 0, estatusPago: s.estatusPago };
  }
  const estatusPago = derivarEstatusPago(total, cobrado);
  if (estatusPago !== s.estatusPago) {
    tx.update(serviciosRealizados)
      .set({ estatusPago, updatedAt: new Date() })
      .where(eq(serviciosRealizados.id, servicioId))
      .run();
  }
  return { total, cobrado, saldo: saldoServicio({ ...s, estatusPago }, cobrado), estatusPago };
}

/** FR-005: al cerrar la cita, sus anticipos cobrados se ligan al servicio y cuentan como pagado. */
export function aplicarAnticiposEnTx(tx: DbOTx, citaId: string, servicioId: string, usuarioId?: string): number {
  const monto = anticiposSinAplicar(tx, citaId);
  if (monto <= 0) return 0;
  tx.update(pagos)
    .set({ servicioRealizadoId: servicioId })
    .where(and(eq(pagos.citaId, citaId), isNull(pagos.servicioRealizadoId), eq(pagos.estatus, "cobrado")))
    .run();
  registrarAccion(tx, {
    usuarioId,
    accion: "anticipo_aplicado",
    entidadTipo: "servicio_realizado",
    entidadId: servicioId,
    detalle: `Anticipo $${monto.toFixed(2)} aplicado al cierre`,
  });
  return monto;
}

/**
 * Liga del corte (BR-006, BR-011; Gate, condiciones 5 y 8). Se llama dentro de la transacción de
 * registrarCorte, DESPUÉS de insertar el corte K y de calcular su resumen:
 *  1) pagos ya cortados y cancelados después → corte_cancelacion_id = K (ajuste negativo en K);
 *  2) todo pago de dinero sin corte → corte_id = K; si además está cancelado (creado y cancelado
 *     en el mismo periodo) → también corte_cancelacion_id = K: neto cero, nunca un ajuste en el
 *     corte siguiente.
 */
export function ligarPagosACorteEnTx(tx: DbOTx, corteId: string): void {
  tx.update(pagos)
    .set({ corteCancelacionId: corteId })
    .where(
      and(
        eq(pagos.fuente, "dinero"),
        eq(pagos.estatus, "cancelado"),
        isNotNull(pagos.corteId),
        isNull(pagos.corteCancelacionId),
      ),
    )
    .run();
  tx.update(pagos)
    .set({ corteId, corteCancelacionId: corteId })
    .where(and(eq(pagos.fuente, "dinero"), eq(pagos.estatus, "cancelado"), isNull(pagos.corteId)))
    .run();
  tx.update(pagos)
    .set({ corteId })
    .where(and(eq(pagos.fuente, "dinero"), eq(pagos.estatus, "cobrado"), isNull(pagos.corteId)))
    .run();
}

// ---------------------------------------------------------------------------
// Operaciones de la UI (IPC cobros:*)
// ---------------------------------------------------------------------------

function textoLineas(lineas: LineaPago[]): string {
  return lineas.map((l) => `${l.metodoPago.trim()} $${redondearDinero(l.monto).toFixed(2)}`).join(" + ");
}

/**
 * FR-004: abono a un servicio cerrado con saldo, desde el detalle de la cita. Mismo control que el
 * cierre (addendum 2026-11-05): sin comprobante y no en efectivo, exige la confirmación explícita.
 */
export async function registrarAbono(input: AbonoInput, usuarioId?: string): Promise<void> {
  if (input.ventaMostradorId) return registrarAbonoVenta(input.ventaMostradorId, input, usuarioId);
  if (!input.servicioRealizadoId) throw new Error("Falta el servicio del abono.");
  const db = getDb();
  const servicio = db.select().from(serviciosRealizados).where(eq(serviciosRealizados.id, input.servicioRealizadoId)).get();
  if (!servicio) throw new Error("El servicio realizado no existe.");

  const sinEvidencia = !(await tieneComprobante(servicio.id)) && requiereEvidencia(input.lineas);
  if (sinEvidencia && !input.sinComprobanteAceptado) {
    throw new Error("Este cobro no es en efectivo y no tiene comprobante. Súbelo o confirma que continúas sin evidencia.");
  }
  const { metodosPago } = await obtenerConfig();
  const hoy = fechaLocalIso();

  db.transaction((tx) => {
    // Los chequeos de estado van DENTRO de la transacción (DIN-M2): dos abonos simultáneos no
    // pueden pasar ambos el "saldo suficiente".
    const s = tx.select().from(serviciosRealizados).where(eq(serviciosRealizados.id, servicio.id)).get()!;
    if (s.estatus !== "cerrado") throw new Error("Solo se registran abonos en citas ya cerradas.");
    if (s.estatusPago === "cancelado") throw new Error("Este servicio está marcado como cancelado; no admite pagos.");
    const cobrado = cobradoPorServicio(tx, [s.id]).get(s.id) ?? 0;
    const saldo = saldoServicio(s, cobrado);
    if (saldo <= TOLERANCIA) throw new Error("Este servicio ya está pagado por completo.");
    const suma = sumaLineas(input.lineas);
    if (suma > saldo + TOLERANCIA) throw new Error(`El pago excede lo que se debe ($${saldo.toFixed(2)}).`);

    registrarPagosEnTx(
      tx,
      { clienteId: s.clienteId, servicioRealizadoId: s.id, concepto: "servicio", lineas: input.lineas, fecha: hoy, usuarioId },
      metodosPago,
    );
    const r = recalcularEstatusEnTx(tx, s.id);
    registrarAccion(tx, {
      usuarioId,
      accion: "pago_registrado",
      entidadTipo: "servicio_realizado",
      entidadId: s.id,
      detalle: `${s.codigoServicio} · abono ${textoLineas(input.lineas)} · queda $${r.saldo.toFixed(2)}${sinEvidencia ? " · sin comprobante (aceptado)" : ""}`,
    });
    if (sinEvidencia) {
      registrarAccion(tx, {
        usuarioId,
        accion: "cobro_sin_comprobante",
        entidadTipo: "servicio_realizado",
        entidadId: s.id,
        detalle: `${s.codigoServicio} · abono: cobro sin efectivo y sin comprobante (aceptado).`,
      });
    }
  });
}

/**
 * FR-005: anticipo sobre una cita programada o confirmada. La cita aún no tiene servicio ni carpeta
 * donde subir comprobante, así que un anticipo que no es en efectivo siempre pide la confirmación
 * explícita (addendum 2026-11-05).
 */
export async function registrarAnticipo(input: AnticipoInput, usuarioId?: string): Promise<string[]> {
  const db = getDb();
  // Con comprobante elegido (se adjunta al terminar, ver comprobantes.ts) sí hay evidencia. El token
  // se verifica contra el main: uno falso o vencido no cuenta (COB-M2).
  const sinEvidencia = requiereEvidencia(input.lineas) && !existeSeleccion(input.comprobanteToken);
  if (sinEvidencia && !input.sinComprobanteAceptado) {
    throw new Error("Este anticipo no es en efectivo. Confirma que continúas sin comprobante.");
  }
  const { metodosPago } = await obtenerConfig();
  const hoy = fechaLocalIso();

  return db.transaction((tx) => {
    const cita = tx.select().from(citas).where(eq(citas.id, input.citaId)).get();
    if (!cita) throw new Error("La cita no existe.");
    if (cita.estado !== "programada" && cita.estado !== "confirmada") {
      throw new Error("Solo se registran anticipos en citas programadas o confirmadas.");
    }
    const cerrado = tx
      .select({ id: serviciosRealizados.id })
      .from(serviciosRealizados)
      .where(and(eq(serviciosRealizados.citaId, cita.id), eq(serviciosRealizados.estatus, "cerrado")))
      .get();
    if (cerrado) throw new Error("Esta cita ya se cerró; registra el pago como abono.");

    const ids = registrarPagosEnTx(
      tx,
      { clienteId: cita.clienteId, citaId: cita.id, concepto: "anticipo", lineas: input.lineas, fecha: hoy, usuarioId },
      metodosPago,
    );
    const cliente = tx.select({ codigo: clientes.codigoCliente }).from(clientes).where(eq(clientes.id, cita.clienteId)).get();
    registrarAccion(tx, {
      usuarioId,
      accion: "anticipo_registrado",
      entidadTipo: "cita",
      entidadId: cita.id,
      detalle: `${cita.fecha} ${cita.hora} · ${cliente?.codigo ?? "clienta"} · ${textoLineas(input.lineas)}${sinEvidencia ? " · sin comprobante (aceptado)" : ""}`,
    });
    if (sinEvidencia) {
      registrarAccion(tx, {
        usuarioId,
        accion: "cobro_sin_comprobante",
        entidadTipo: "cita",
        entidadId: cita.id,
        detalle: `${cita.fecha} ${cita.hora} · ${cliente?.codigo ?? "clienta"} · anticipo: sin efectivo y sin comprobante (aceptado).`,
      });
    }
    return ids;
  });
}

/**
 * FR-006 / BR-001 / BR-009: cancela un pago (nunca lo borra), siempre con PIN y motivo. Si ya se
 * había cortado, el próximo corte lo muestra como ajuste negativo (ligarPagosACorteEnTx).
 */
export async function cancelarPago(input: CancelarPagoInput, usuarioId?: string): Promise<void> {
  const db = getDb();
  if (!(await verificarPin(input.pin))) throw new Error("El PIN de acceso no es correcto.");

  db.transaction((tx) => {
    const pago = tx.select().from(pagos).where(eq(pagos.id, input.pagoId)).get();
    if (!pago) throw new Error("El pago no existe.");
    if (pago.ventaMostradorId) {
      const v = tx.select().from(ventasMostrador).where(eq(ventasMostrador.id, pago.ventaMostradorId)).get();
      if (!v) throw new Error("La venta no existe.");
      if (v.estatus !== "vigente") throw new Error("Esta venta ya está cancelada.");
      // BR-003 de la venta (§23): sin clienta no hay crédito, aunque tenga nombre de referencia.
      // Cancelar un pago la dejaría debiendo: se cancela la venta completa.
      if (!v.clienteId) {
        throw new Error("Esta venta no tiene clienta y no puede quedar debiendo: cancela la venta completa.");
      }
    }
    cancelarPagoEnTx(tx, pago.id, input.motivo, usuarioId);
  });
}

/**
 * Cancela un pago sin pedir PIN: quien llama ya lo verificó (cancelarPago, o cancelarVenta, que lo
 * pide una sola vez para todos sus pagos). Recalcula el estatus del servicio o de la venta.
 */
export function cancelarPagoEnTx(tx: DbOTx, pagoId: string, motivo: string, usuarioId?: string) {
  const pago = tx.select().from(pagos).where(eq(pagos.id, pagoId)).get();
  if (!pago) throw new Error("El pago no existe.");
  if (pago.estatus !== "cobrado") throw new Error("Este pago ya estaba cancelado.");
  tx.update(pagos)
    .set({
      estatus: "cancelado",
      canceladoAt: new Date(),
      motivoCancelacion: motivo.trim(),
      canceladoPor: usuarioId || null,
    })
    .where(eq(pagos.id, pago.id))
    .run();
  if (pago.servicioRealizadoId) recalcularEstatusEnTx(tx, pago.servicioRealizadoId);
  if (pago.ventaMostradorId) recalcularEstatusVentaEnTx(tx, pago.ventaMostradorId);
  registrarAccion(tx, {
    usuarioId,
    accion: "pago_cancelado",
    entidadTipo: "pago",
    entidadId: pago.id,
    detalle: `${pago.metodoPago} $${pago.monto.toFixed(2)}${pago.corteId ? " (ya cortado: ajuste en el próximo corte)" : ""} · motivo: ${motivo.trim()}`,
  });
}

/**
 * Pagos y saldo de una cita, antes o después de cerrarla: anticipos (cita_id) y pagos del servicio
 * cerrado de esa cita. Lo usa el detalle de la cita.
 */
export async function estadoCuentaCita(citaId: string): Promise<EstadoCuentaCita> {
  const db = getDb();
  // CIT-C1: también el servicio cancelado, para que el detalle muestre su ticket congelado.
  const servicio = db
    .select()
    .from(serviciosRealizados)
    .where(and(eq(serviciosRealizados.citaId, citaId), inArray(serviciosRealizados.estatus, ["cerrado", "cancelado"])))
    .get();

  const filas = db
    .select()
    .from(pagos)
    .where(servicio ? or(eq(pagos.citaId, citaId), eq(pagos.servicioRealizadoId, servicio.id)) : eq(pagos.citaId, citaId))
    .orderBy(pagos.createdAt)
    .all();

  const lista: PagoRow[] = filas.map((p) => ({
    id: p.id,
    fecha: p.fecha,
    monto: p.monto,
    metodoPago: p.metodoPago,
    estatus: p.estatus,
    concepto: p.concepto,
    motivoCancelacion: p.motivoCancelacion,
    enCorte: p.corteId !== null,
  }));

  if (!servicio) {
    return {
      pagos: lista,
      cerrada: false,
      total: null,
      cobrado: 0,
      saldo: 0,
      anticipos: anticiposSinAplicar(db, citaId),
      precioBruto: null,
      descuentoServicio: 0,
      totalProductos: 0,
      descuentoProductos: 0,
      descuentos: [],
    };
  }
  const cobrado = cobradoPorServicio(db, [servicio.id]).get(servicio.id) ?? 0;
  const cancelado = servicio.estatus === "cancelado";
  return {
    pagos: lista,
    cerrada: !cancelado,
    ...(cancelado
      ? {
          servicioCancelado: {
            fecha: servicio.canceladoAt ? fechaLocalIso(servicio.canceladoAt) : null,
            motivo: servicio.motivoCancelacion,
            inventarioDevuelto: servicio.inventarioDevuelto,
          },
        }
      : {}),
    servicioRealizadoId: servicio.id,
    estatusPago: servicio.estatusPago,
    tieneComprobante: await tieneComprobante(servicio.id),
    total: totalTicket(servicio),
    cobrado,
    saldo: saldoServicio(servicio, cobrado),
    anticipos: 0,
    precioBruto: redondearDinero(servicio.precio ?? 0),
    descuentoServicio: servicio.descuentoServicio,
    totalProductos: redondearDinero(servicio.totalProductos ?? 0),
    descuentoProductos: servicio.descuentoProductos,
    descuentos: descuentosVigentes(db, servicio.id),
  };
}

// ---------------------------------------------------------------------------
// Descuentos del ticket (spec .notes/spec-descuentos-2026-11-06.md, migración 0006)
// ---------------------------------------------------------------------------

function mapearDescuento(d: typeof descuentosServicio.$inferSelect): DescuentoRow {
  return {
    id: d.id,
    aplicaA: d.aplicaA as DescuentoRow["aplicaA"],
    modo: d.modo as DescuentoRow["modo"],
    valor: d.valor,
    base: d.base,
    monto: d.monto,
    motivo: d.motivo,
    motivoDetalle: d.motivoDetalle,
  };
}

/** Descuentos aplicados (no cancelados) de un servicio. */
export function descuentosVigentes(db: Pick<DbOTx, "select">, servicioId: string): DescuentoRow[] {
  return db
    .select()
    .from(descuentosServicio)
    .where(and(eq(descuentosServicio.servicioRealizadoId, servicioId), eq(descuentosServicio.estatus, "aplicado")))
    .orderBy(descuentosServicio.createdAt)
    .all()
    .map(mapearDescuento);
}

/** Base de un descuento: el precio del servicio o el total de productos vendidos, ambos brutos. */
function baseDescuento(s: { precio: number | null; totalProductos: number | null }, aplicaA: string): number {
  return redondearDinero(aplicaA === "servicio" ? (s.precio ?? 0) : (s.totalProductos ?? 0));
}

function textoDescuento(d: { aplicaA: string; modo: string; valor: number; monto: number; motivo: string }): string {
  const valor = d.modo === "porcentaje" ? `${d.valor} %` : `$${d.valor.toFixed(2)}`;
  return `${d.aplicaA === "servicio" ? "servicio" : "productos"} ${valor} = −$${d.monto.toFixed(2)} · ${etiquetaMotivo(d.motivo)}`;
}

/**
 * La caché de `servicios_realizados` se recalcula desde la tabla, nunca de forma incremental: así el
 * invariante de AC-007 (caché = Σ monto aplicado por base) se cumple por construcción.
 */
function recalcularCacheDescuentosEnTx(tx: DbOTx, servicioId: string) {
  // CIT-C1 (VEN-M1): la caché de un servicio cancelado queda congelada.
  const actual = tx.select({ estatus: serviciosRealizados.estatus }).from(serviciosRealizados).where(eq(serviciosRealizados.id, servicioId)).get();
  if (actual?.estatus === "cancelado") return;
  const filas = tx
    .select({ aplicaA: descuentosServicio.aplicaA, monto: descuentosServicio.monto })
    .from(descuentosServicio)
    .where(and(eq(descuentosServicio.servicioRealizadoId, servicioId), eq(descuentosServicio.estatus, "aplicado")))
    .all();
  const suma = (base: string) =>
    redondearDinero(filas.filter((f) => f.aplicaA === base).reduce((acc, f) => acc + f.monto, 0));
  tx.update(serviciosRealizados)
    .set({ descuentoServicio: suma("servicio"), descuentoProductos: suma("productos"), updatedAt: new Date() })
    .where(eq(serviciosRealizados.id, servicioId))
    .run();
}

/** Cancela (nunca borra) un descuento y recalcula la caché. No toca el estatus de pago. */
function cancelarDescuentoEnTx(
  tx: DbOTx,
  d: typeof descuentosServicio.$inferSelect,
  codigoServicio: string,
  motivo: string,
  usuarioId?: string,
) {
  tx.update(descuentosServicio)
    .set({ estatus: "cancelado", canceladoAt: new Date(), motivoCancelacion: motivo })
    .where(eq(descuentosServicio.id, d.id))
    .run();
  // Desde la 0008 el descuento es de un servicio O de una venta (CHECK de exactamente uno).
  if (d.ventaMostradorId) recalcularCacheDescuentoVentaEnTx(tx, d.ventaMostradorId);
  else if (d.servicioRealizadoId) recalcularCacheDescuentosEnTx(tx, d.servicioRealizadoId);
  registrarAccion(tx, {
    usuarioId,
    accion: "descuento_quitado",
    entidadTipo: d.ventaMostradorId ? "venta_mostrador" : "servicio_realizado",
    entidadId: d.ventaMostradorId ?? d.servicioRealizadoId ?? undefined,
    detalle: `${codigoServicio} · ${textoDescuento(d)} · motivo: ${motivo}`,
  });
}

/**
 * Aplica un descuento manual dentro de una transacción. El servidor calcula el monto sobre la base
 * ACTUAL de la fila (el cierre la escribe antes de llamar aquí). Si ya había uno vigente en esa
 * base, lo cancela primero (BR-001). No recalcula el estatus de pago: lo hace quien llama, después
 * de sus propias validaciones (BR-005 / BR-006).
 */
export function aplicarDescuentoEnTx(tx: DbOTx, servicioId: string, d: DescuentoCaptura, usuarioId?: string) {
  const s = tx.select().from(serviciosRealizados).where(eq(serviciosRealizados.id, servicioId)).get();
  if (!s) throw new Error("El servicio realizado no existe.");
  if (d.aplicaA !== "servicio" && d.aplicaA !== "productos") throw new Error("Base de descuento no válida.");
  if (d.modo !== "porcentaje" && d.modo !== "monto") throw new Error("Tipo de descuento no válido.");
  if (!["primera_visita", "promocion", "cortesia", "otro"].includes(d.motivo)) throw new Error("Motivo no válido.");
  const detalle = d.motivoDetalle?.trim() || null;
  if (d.motivo === "otro" && !detalle) throw new Error("Escribe el motivo del descuento.");

  const base = baseDescuento(s, d.aplicaA);
  const error = validarDescuento({ modo: d.modo, valor: d.valor, base });
  if (error) throw new Error(d.aplicaA === "productos" ? `Productos: ${error}` : error);
  const monto = calcularDescuento({ modo: d.modo, valor: d.valor, base });

  const previo = tx
    .select()
    .from(descuentosServicio)
    .where(
      and(
        eq(descuentosServicio.servicioRealizadoId, s.id),
        eq(descuentosServicio.aplicaA, d.aplicaA),
        eq(descuentosServicio.tipo, "manual"),
        eq(descuentosServicio.estatus, "aplicado"),
      ),
    )
    .get();
  if (previo) cancelarDescuentoEnTx(tx, previo, s.codigoServicio, "Reemplazado por otro descuento", usuarioId);

  const fila = {
    id: randomUUID(),
    servicioRealizadoId: s.id,
    tipo: "manual",
    aplicaA: d.aplicaA,
    modo: d.modo,
    valor: d.valor,
    base,
    monto,
    motivo: d.motivo,
    motivoDetalle: detalle,
    estatus: "aplicado",
    usuarioId: usuarioId || null,
  };
  tx.insert(descuentosServicio).values(fila).run();
  recalcularCacheDescuentosEnTx(tx, s.id);
  registrarAccion(tx, {
    usuarioId,
    accion: "descuento_aplicado",
    entidadTipo: "servicio_realizado",
    entidadId: s.id,
    detalle: `${s.codigoServicio} · ${textoDescuento(fila)}${detalle ? ` (${detalle})` : ""}`,
  });
}

/**
 * FR-005: aplicar o cambiar un descuento en un servicio YA CERRADO, desde el detalle de la cita.
 * Sin PIN (BR-008, decisión de Carlos 2026-11-06). BR-005: el total no puede quedar por debajo de
 * lo ya cobrado; todo se valida dentro de la transacción (DIN-M2).
 */
export async function aplicarDescuento(input: DescuentoInput, usuarioId?: string): Promise<void> {
  const db = getDb();
  if (input.ventaMostradorId) {
    const ventaId = input.ventaMostradorId;
    db.transaction((tx) => {
      const v = tx.select().from(ventasMostrador).where(eq(ventasMostrador.id, ventaId)).get();
      if (!v) throw new Error("La venta no existe.");
      if (v.estatus !== "vigente") throw new Error("Esta venta está cancelada.");
      aplicarDescuentoVentaEnTx(tx, v.id, input.descuento, usuarioId);
      const despues = tx.select().from(ventasMostrador).where(eq(ventasMostrador.id, v.id)).get()!;
      const total = totalVenta(despues);
      const cobrado = cobradoPorVenta(tx, [v.id]).get(v.id) ?? 0;
      if (cobrado > total + TOLERANCIA) {
        throw new Error(
          `Con este descuento el total quedaría en $${total.toFixed(2)}, pero ya se cobraron $${cobrado.toFixed(2)}. ` +
            "Para descontar más, primero cancela un pago.",
        );
      }
      exigirSinDeudaHuerfanaEnTx(tx, v.id);
      recalcularEstatusVentaEnTx(tx, v.id);
    });
    return;
  }
  if (!input.servicioRealizadoId) throw new Error("Falta el servicio del descuento.");
  const servicioRealizadoId = input.servicioRealizadoId;
  db.transaction((tx) => {
    const s = tx.select().from(serviciosRealizados).where(eq(serviciosRealizados.id, servicioRealizadoId)).get();
    if (!s) throw new Error("El servicio realizado no existe.");
    if (s.estatus !== "cerrado") throw new Error("El descuento de una cita abierta se aplica al cerrarla.");
    if (s.estatusPago === "cancelado") throw new Error("Este servicio está marcado como cancelado.");

    aplicarDescuentoEnTx(tx, s.id, input.descuento, usuarioId);

    const despues = tx.select().from(serviciosRealizados).where(eq(serviciosRealizados.id, s.id)).get()!;
    const total = totalTicket(despues);
    const cobrado = cobradoPorServicio(tx, [s.id]).get(s.id) ?? 0;
    if (cobrado > total + TOLERANCIA) {
      throw new Error(
        `Con este descuento el total quedaría en $${total.toFixed(2)}, pero ya se cobraron $${cobrado.toFixed(2)}. ` +
          "Para descontar más, primero cancela un pago.",
      );
    }
    recalcularEstatusEnTx(tx, s.id);
  });
}

/** FR-006: quitar un descuento de un servicio cerrado. Se cancela con motivo; nunca se borra. */
export async function quitarDescuento(input: QuitarDescuentoInput, usuarioId?: string): Promise<void> {
  const db = getDb();
  db.transaction((tx) => {
    const d = tx.select().from(descuentosServicio).where(eq(descuentosServicio.id, input.descuentoId)).get();
    if (!d) throw new Error("El descuento no existe.");
    if (d.estatus !== "aplicado") throw new Error("Este descuento ya se había quitado.");
    if (d.ventaMostradorId) {
      const v = tx.select().from(ventasMostrador).where(eq(ventasMostrador.id, d.ventaMostradorId)).get();
      if (!v) throw new Error("La venta no existe.");
      if (v.estatus !== "vigente") throw new Error("Esta venta está cancelada.");
      cancelarDescuentoEnTx(tx, d, v.folio, input.motivo?.trim() || "Sin motivo", usuarioId);
      exigirSinDeudaHuerfanaEnTx(tx, v.id);
      recalcularEstatusVentaEnTx(tx, v.id);
      return;
    }
    if (!d.servicioRealizadoId) throw new Error("El descuento no tiene servicio.");
    const s = tx.select().from(serviciosRealizados).where(eq(serviciosRealizados.id, d.servicioRealizadoId)).get();
    if (!s) throw new Error("El servicio realizado no existe.");
    if (s.estatus !== "cerrado") throw new Error("Solo se quitan descuentos de citas cerradas.");
    cancelarDescuentoEnTx(tx, d, s.codigoServicio, input.motivo?.trim() || "Sin motivo", usuarioId);
    recalcularEstatusEnTx(tx, s.id);
  });
}

/**
 * "Descuentos otorgados" de un rango (FR-008; Gate de descuentos, condición 10). Una sola
 * definición: fecha del SERVICIO (BR-007), mismo filtro de servicios que las ventas (cerrado y no
 * cancelado) y solo descuentos aplicados. Nunca devuelve `motivo_detalle` (texto libre).
 */
export function descuentosDelRango(
  db: Pick<DbOTx, "select">,
  desde: string,
  hasta: string,
): { motivo: string; aplicaA: string; monto: number }[] {
  const deServicios = db
    .select({ motivo: descuentosServicio.motivo, aplicaA: descuentosServicio.aplicaA, monto: descuentosServicio.monto })
    .from(descuentosServicio)
    .innerJoin(serviciosRealizados, eq(serviciosRealizados.id, descuentosServicio.servicioRealizadoId))
    .where(
      and(
        eq(descuentosServicio.estatus, "aplicado"),
        eq(serviciosRealizados.estatus, "cerrado"),
        ne(serviciosRealizados.estatusPago, "cancelado"),
        gte(serviciosRealizados.fecha, desde),
        lte(serviciosRealizados.fecha, hasta),
      ),
    )
    .all();
  // Ventas de mostrador vigentes, por la fecha de la venta (0008; spec de la venta §22.5).
  const deVentas = db
    .select({ motivo: descuentosServicio.motivo, aplicaA: descuentosServicio.aplicaA, monto: descuentosServicio.monto })
    .from(descuentosServicio)
    .innerJoin(ventasMostrador, eq(ventasMostrador.id, descuentosServicio.ventaMostradorId))
    .where(
      and(
        eq(descuentosServicio.estatus, "aplicado"),
        eq(ventasMostrador.estatus, "vigente"),
        gte(ventasMostrador.fecha, desde),
        lte(ventasMostrador.fecha, hasta),
      ),
    )
    .all();
  return [...deServicios, ...deVentas];
}

// ---------------------------------------------------------------------------
// Venta de mostrador (migración 0008; spec .notes/spec-venta-mostrador-2026-11-06.md §22.3)
// ---------------------------------------------------------------------------

/** Lo que todo lector de dinero selecciona de `ventas_mostrador`. */
export interface MontosVenta {
  totalProductos: number;
  descuento: number;
}

/** Neto de una venta = productos − descuento. ÚNICA definición (Gate de la venta, condición 5). */
export function totalVenta(v: MontosVenta): number {
  return redondearDinero(v.totalProductos - v.descuento);
}

/** Saldo de una venta. Una venta cancelada no debe nada. */
export function saldoVenta(v: MontosVenta & { estatus: string }, cobrado: number): number {
  if (v.estatus !== "vigente") return 0;
  return Math.max(0, redondearDinero(totalVenta(v) - cobrado));
}

/** Σ pagos cobrados de cada venta. */
export function cobradoPorVenta(db: Pick<DbOTx, "select">, ventaIds: string[]): Map<string, number> {
  const mapa = new Map<string, number>();
  if (ventaIds.length === 0) return mapa;
  const filas = db
    .select({ ventaId: pagos.ventaMostradorId, monto: pagos.monto })
    .from(pagos)
    .where(and(eq(pagos.estatus, "cobrado"), inArray(pagos.ventaMostradorId, ventaIds)))
    .all();
  for (const p of filas) {
    if (!p.ventaId) continue;
    mapa.set(p.ventaId, redondearDinero((mapa.get(p.ventaId) ?? 0) + p.monto));
  }
  return mapa;
}

/** Costo (no precio) de los productos de cada venta vigente de mostrador, para el margen. */
export function costoVentasMostrador(db: Pick<DbOTx, "select">, ventaIds: string[]): Map<string, number> {
  const mapa = new Map<string, number>();
  if (ventaIds.length === 0) return mapa;
  const filas = db
    .select({ ventaId: salidasInventario.ventaMostradorId, valor: salidasInventario.valor })
    .from(salidasInventario)
    .where(
      and(
        inArray(salidasInventario.ventaMostradorId, ventaIds),
        eq(salidasInventario.tipoSalida, "venta"),
        eq(salidasInventario.estatus, "vigente"),
      ),
    )
    .all();
  for (const f of filas) {
    if (!f.ventaId) continue;
    mapa.set(f.ventaId, (mapa.get(f.ventaId) ?? 0) + (f.valor ?? 0));
  }
  return mapa;
}

/** Estatus de pago de una venta: lo escribe SOLO esta función (Gate de la venta, condición 4). */
export function recalcularEstatusVentaEnTx(tx: DbOTx, ventaId: string) {
  const v = tx.select().from(ventasMostrador).where(eq(ventasMostrador.id, ventaId)).get();
  if (!v) throw new Error("La venta no existe.");
  const total = totalVenta(v);
  const cobrado = cobradoPorVenta(tx, [ventaId]).get(ventaId) ?? 0;
  // Una venta cancelada conserva el estatus que tenía; no se vuelve a evaluar.
  if (v.estatus !== "vigente") return { total, cobrado, saldo: 0, estatusPago: v.estatusPago };
  const estatusPago = derivarEstatusPago(total, cobrado);
  if (estatusPago !== v.estatusPago) {
    tx.update(ventasMostrador).set({ estatusPago, updatedAt: new Date() }).where(eq(ventasMostrador.id, ventaId)).run();
  }
  return { total, cobrado, saldo: saldoVenta(v, cobrado), estatusPago };
}

/** Descuentos aplicados (no cancelados) de una venta. */
export function descuentosVigentesVenta(db: Pick<DbOTx, "select">, ventaId: string): DescuentoRow[] {
  return db
    .select()
    .from(descuentosServicio)
    .where(and(eq(descuentosServicio.ventaMostradorId, ventaId), eq(descuentosServicio.estatus, "aplicado")))
    .orderBy(descuentosServicio.createdAt)
    .all()
    .map(mapearDescuento);
}

/**
 * VEN-A1 (auditoría de la venta) con la regla del dueño de §23: una venta sin clienta nunca queda
 * debiendo, aunque tenga nombre de referencia; no se vende a crédito sin clienta (BR-003 y FR-005).
 * Aplica a quitar o cambiar su descuento después de cobrar. Se llama dentro de la transacción: si
 * lanza, el cambio se revierte.
 */
function exigirSinDeudaHuerfanaEnTx(tx: DbOTx, ventaId: string) {
  const v = tx.select().from(ventasMostrador).where(eq(ventasMostrador.id, ventaId)).get();
  if (!v || v.clienteId) return;
  const cobrado = cobradoPorVenta(tx, [v.id]).get(v.id) ?? 0;
  if (saldoVenta(v, cobrado) > TOLERANCIA) {
    throw new Error(
      "Esta venta no tiene clienta y quedaría debiendo. Para cambiar el precio, cancela la venta y regístrala de nuevo.",
    );
  }
}

/**
 * La caché `ventas_mostrador.descuento` se recalcula desde la tabla, nunca de forma incremental. Una
 * venta cancelada conserva su neto (VEN-M1): ya no se toca.
 */
function recalcularCacheDescuentoVentaEnTx(tx: DbOTx, ventaId: string) {
  const v = tx.select({ estatus: ventasMostrador.estatus }).from(ventasMostrador).where(eq(ventasMostrador.id, ventaId)).get();
  if (!v || v.estatus !== "vigente") return;
  const filas = tx
    .select({ monto: descuentosServicio.monto })
    .from(descuentosServicio)
    .where(and(eq(descuentosServicio.ventaMostradorId, ventaId), eq(descuentosServicio.estatus, "aplicado")))
    .all();
  const suma = redondearDinero(filas.reduce((acc, f) => acc + f.monto, 0));
  tx.update(ventasMostrador).set({ descuento: suma, updatedAt: new Date() }).where(eq(ventasMostrador.id, ventaId)).run();
}

/**
 * Descuento manual de una venta, dentro de una transacción. La única base es el total de productos
 * (`aplica_a = 'productos'`). Reemplaza al vigente si lo había. No recalcula el estatus de pago: lo
 * hace quien llama, después de sus validaciones.
 */
export function aplicarDescuentoVentaEnTx(tx: DbOTx, ventaId: string, d: DescuentoCaptura, usuarioId?: string) {
  const v = tx.select().from(ventasMostrador).where(eq(ventasMostrador.id, ventaId)).get();
  if (!v) throw new Error("La venta no existe.");
  if (d.aplicaA !== "productos") throw new Error("En una venta, el descuento es sobre los productos.");
  if (d.modo !== "porcentaje" && d.modo !== "monto") throw new Error("Tipo de descuento no válido.");
  if (!["primera_visita", "promocion", "cortesia", "otro"].includes(d.motivo)) throw new Error("Motivo no válido.");
  const detalle = d.motivoDetalle?.trim() || null;
  if (d.motivo === "otro" && !detalle) throw new Error("Escribe el motivo del descuento.");

  const base = redondearDinero(v.totalProductos);
  const error = validarDescuento({ modo: d.modo, valor: d.valor, base });
  if (error) throw new Error(error);
  const monto = calcularDescuento({ modo: d.modo, valor: d.valor, base });

  const previo = tx
    .select()
    .from(descuentosServicio)
    .where(
      and(
        eq(descuentosServicio.ventaMostradorId, v.id),
        eq(descuentosServicio.tipo, "manual"),
        eq(descuentosServicio.estatus, "aplicado"),
      ),
    )
    .get();
  if (previo) cancelarDescuentoEnTx(tx, previo, v.folio, "Reemplazado por otro descuento", usuarioId);

  const fila = {
    id: randomUUID(),
    ventaMostradorId: v.id,
    tipo: "manual",
    aplicaA: "productos",
    modo: d.modo,
    valor: d.valor,
    base,
    monto,
    motivo: d.motivo,
    motivoDetalle: detalle,
    estatus: "aplicado",
    usuarioId: usuarioId || null,
  };
  tx.insert(descuentosServicio).values(fila).run();
  recalcularCacheDescuentoVentaEnTx(tx, v.id);
  registrarAccion(tx, {
    usuarioId,
    accion: "descuento_aplicado",
    entidadTipo: "venta_mostrador",
    entidadId: v.id,
    detalle: `${v.folio} · ${textoDescuento(fila)}${detalle ? ` (${detalle})` : ""}`,
  });
}

/** Pagos de una venta (vigentes y cancelados), para su detalle. */
export function pagosDeVenta(db: Pick<DbOTx, "select">, ventaId: string): PagoRow[] {
  return db
    .select()
    .from(pagos)
    .where(eq(pagos.ventaMostradorId, ventaId))
    .orderBy(pagos.createdAt)
    .all()
    .map((p) => ({
      id: p.id,
      fecha: p.fecha,
      monto: p.monto,
      metodoPago: p.metodoPago,
      estatus: p.estatus,
      concepto: p.concepto,
      motivoCancelacion: p.motivoCancelacion,
      enCorte: p.corteId !== null,
    }));
}

/**
 * FR-006 de la venta: abono a una venta vigente con saldo. Mismo control de comprobante que el
 * abono de una cita. Todo se valida dentro de la transacción (DIN-M2).
 */
async function registrarAbonoVenta(ventaId: string, input: AbonoInput, usuarioId?: string): Promise<void> {
  const db = getDb();
  const sinEvidencia = !(await tieneComprobanteVenta(ventaId)) && requiereEvidencia(input.lineas);
  if (sinEvidencia && !input.sinComprobanteAceptado) {
    throw new Error("Este cobro no es en efectivo y no tiene comprobante. Súbelo o confirma que continúas sin evidencia.");
  }
  const { metodosPago } = await obtenerConfig();
  const hoy = fechaLocalIso();
  db.transaction((tx) => {
    const v = tx.select().from(ventasMostrador).where(eq(ventasMostrador.id, ventaId)).get();
    if (!v) throw new Error("La venta no existe.");
    if (v.estatus !== "vigente") throw new Error("Esta venta está cancelada; no admite pagos.");
    const cobrado = cobradoPorVenta(tx, [v.id]).get(v.id) ?? 0;
    const saldo = saldoVenta(v, cobrado);
    if (saldo <= TOLERANCIA) throw new Error("Esta venta ya está pagada por completo.");
    const suma = sumaLineas(input.lineas);
    if (suma > saldo + TOLERANCIA) throw new Error(`El pago excede lo que se debe ($${saldo.toFixed(2)}).`);
    registrarPagosEnTx(
      tx,
      { clienteId: v.clienteId, ventaMostradorId: v.id, concepto: "venta_mostrador", lineas: input.lineas, fecha: hoy, usuarioId },
      metodosPago,
    );
    const r = recalcularEstatusVentaEnTx(tx, v.id);
    registrarAccion(tx, {
      usuarioId,
      accion: "pago_registrado",
      entidadTipo: "venta_mostrador",
      entidadId: v.id,
      detalle: `${v.folio} · abono ${textoLineas(input.lineas)} · queda $${r.saldo.toFixed(2)}${sinEvidencia ? " · sin comprobante (aceptado)" : ""}`,
    });
    if (sinEvidencia) {
      registrarAccion(tx, {
        usuarioId,
        accion: "cobro_sin_comprobante",
        entidadTipo: "venta_mostrador",
        entidadId: v.id,
        detalle: `${v.folio} · abono: cobro sin efectivo y sin comprobante (aceptado).`,
      });
    }
  });
}

/**
 * CIT-C1 (spec §21.3, paso 2): pagos vigentes que pertenecen a un servicio, los ligados a él y los
 * anticipos de su cita que aún no se ligaron. Lector de `pagos` dentro de cobros.ts (Gate del cobro,
 * condición 6). Incluye la fuente: la cancelación falla cerrada con una fuente que no sea dinero.
 */
export function pagosVigentesDeServicio(
  tx: Pick<DbOTx, "select">,
  servicioId: string,
  citaId: string | null,
): { id: string; monto: number; fuente: string; corteId: string | null }[] {
  const deLaCita = citaId ? and(eq(pagos.citaId, citaId), isNull(pagos.servicioRealizadoId)) : undefined;
  return tx
    .select({ id: pagos.id, monto: pagos.monto, fuente: pagos.fuente, corteId: pagos.corteId })
    .from(pagos)
    .where(and(eq(pagos.estatus, "cobrado"), deLaCita ? or(eq(pagos.servicioRealizadoId, servicioId), deLaCita) : eq(pagos.servicioRealizadoId, servicioId)))
    .orderBy(pagos.createdAt)
    .all();
}
