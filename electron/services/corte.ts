import { randomUUID } from "node:crypto";
import { and, asc, desc, eq, gte, isNotNull, isNull, ne, or, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { getDb } from "../db";
import { citas, clientes, cortes, pagos, serviciosCatalogo, serviciosRealizados, ventasMostrador } from "../db/schema";
import { registrarAccion } from "./bitacora";
import { ligarPagosACorteEnTx, redondearDinero } from "./cobros";
import { fechaLocalIso } from "../../shared/fechas";
import type {
  CorteResumenPendiente,
  CorteRow,
  CorteResumenPeriodo,
  DesgloseMetodo,
  PagoCorteRow,
} from "../../shared/types";

type Db = ReturnType<typeof getDb>;

function horaActual(): string {
  return new Date().toTimeString().slice(0, 5);
}

function agrupar(filas: { metodoPago: string; monto: number }[], signo = 1): DesgloseMetodo[] {
  const mapa = new Map<string, number>();
  for (const f of filas) {
    mapa.set(f.metodoPago, redondearDinero((mapa.get(f.metodoPago) ?? 0) + signo * f.monto));
  }
  return [...mapa.entries()].map(([metodoPago, monto]) => ({ metodoPago, monto }));
}

function sumar(filas: { monto: number }[]): number {
  return redondearDinero(filas.reduce((acc, f) => acc + f.monto, 0));
}

/**
 * Lo pendiente de cortar, por LIGA y no por fecha (cobro v2, §22.4; DIN-M4). Síncrono a propósito:
 * registrarCorte lo llama DENTRO de su transacción (Gate del cobro, condición 8). Solo dinero.
 *  - cobros: pagos cobrados sin corte (incluye anticipos el día que entran: AC-004);
 *  - ajustes: pagos ya cortados que se cancelaron después y aún no tienen corte de cancelación;
 *  - un pago creado y cancelado dentro del periodo no aparece (BR-011).
 */
function calcularPendiente(db: Pick<Db, "select">): CorteResumenPendiente {
  const anterior = db.select().from(cortes).orderBy(desc(cortes.createdAt)).limit(1).get();

  const cobrados = db
    .select({ metodoPago: pagos.metodoPago, monto: pagos.monto })
    .from(pagos)
    .where(and(eq(pagos.fuente, "dinero"), eq(pagos.estatus, "cobrado"), isNull(pagos.corteId)))
    .all();

  const ajustes = db
    .select({ metodoPago: pagos.metodoPago, monto: pagos.monto })
    .from(pagos)
    .where(
      and(
        eq(pagos.fuente, "dinero"),
        eq(pagos.estatus, "cancelado"),
        isNotNull(pagos.corteId),
        isNull(pagos.corteCancelacionId),
      ),
    )
    .all();

  const anticipos = db
    .select({ monto: pagos.monto })
    .from(pagos)
    .where(and(eq(pagos.concepto, "anticipo"), isNull(pagos.servicioRealizadoId), eq(pagos.estatus, "cobrado")))
    .all();

  const totalCobros = sumar(cobrados);
  const totalAjustes = -sumar(ajustes);
  return {
    desglosePorMetodo: agrupar(cobrados),
    totalCobros,
    ajustesPorMetodo: agrupar(ajustes, -1),
    totalAjustes,
    total: redondearDinero(totalCobros + totalAjustes),
    cantidadPagos: cobrados.length,
    cantidadAjustes: ajustes.length,
    desdeFecha: anterior?.fecha ?? null,
    anticiposSinAplicar: { cantidad: anticipos.length, total: sumar(anticipos) },
  };
}

export async function resumenPendiente(): Promise<CorteResumenPendiente> {
  return calcularPendiente(getDb());
}

function mapearCorte(c: typeof cortes.$inferSelect): CorteRow {
  return {
    id: c.id,
    fecha: c.fecha,
    hora: c.hora,
    desglosePorMetodo: JSON.parse(c.desglosePorMetodoJson),
    ajustesPorMetodo: JSON.parse(c.ajustesJson),
    totalAjustes: c.totalAjustes,
    total: c.total,
  };
}

/**
 * Registra el corte en UNA transacción (BR-011, §22.4): calcula el pendiente, rechaza un corte
 * vacío (DIN-M4), inserta el corte con cobros y ajustes por separado, y liga los pagos vía
 * cobros.ts, el único escritor de `pagos` (Gate, condición 5).
 */
export async function registrarCorte(usuarioId?: string): Promise<CorteRow> {
  const db = getDb();
  const id = randomUUID();

  db.transaction((tx) => {
    const resumen = calcularPendiente(tx);
    if (resumen.cantidadPagos === 0 && resumen.cantidadAjustes === 0) {
      throw new Error("No hay cobros ni ajustes pendientes de cortar.");
    }
    tx.insert(cortes)
      .values({
        id,
        fecha: fechaLocalIso(),
        hora: horaActual(),
        desglosePorMetodoJson: JSON.stringify(resumen.desglosePorMetodo),
        ajustesJson: JSON.stringify(resumen.ajustesPorMetodo),
        totalAjustes: resumen.totalAjustes,
        total: resumen.total,
        usuarioId: usuarioId || null,
      })
      .run();
    ligarPagosACorteEnTx(tx, id);
    registrarAccion(tx, {
      usuarioId,
      accion: "corte_registrado",
      entidadTipo: "corte",
      entidadId: id,
      detalle:
        `Total $${resumen.total.toFixed(2)} (${resumen.cantidadPagos} pagos` +
        (resumen.cantidadAjustes > 0
          ? `, ${resumen.cantidadAjustes} ajustes por $${resumen.totalAjustes.toFixed(2)})`
          : ")"),
    });
  });

  return mapearCorte(db.select().from(cortes).where(eq(cortes.id, id)).get()!);
}

export async function listarHistorial(): Promise<CorteRow[]> {
  const db = getDb();
  return db.select().from(cortes).orderBy(desc(cortes.createdAt)).all().map(mapearCorte);
}

export async function resumenDesde(fechaIso: string): Promise<CorteResumenPeriodo> {
  const db = getDb();
  const filas = db.select({ total: cortes.total }).from(cortes).where(gte(cortes.fecha, fechaIso)).all();
  return {
    total: redondearDinero(filas.reduce((acc, f) => acc + f.total, 0)),
    cantidadCortes: filas.length,
  };
}

// ---- Detalle por pago (2026-12-01): de quién es cada cobro y cada ajuste del corte. ----------------
// Solo lectura. Mismos criterios que calcularPendiente (pendiente) y que ligarPagosACorteEnTx
// (cortes pasados: `corte_id` para cobros, `corte_cancelacion_id` para ajustes).

const servicioDeLaCita = alias(serviciosCatalogo, "servicio_de_la_cita");

function horaDe(fecha: Date | number | null): string {
  if (fecha == null) return "";
  const d = fecha instanceof Date ? fecha : new Date(Number(fecha));
  return d.toTimeString().slice(0, 5);
}

function filasDetalle(db: Pick<Db, "select">, donde: SQL, tipo: "cobro" | "ajuste", corteId: string | null): PagoCorteRow[] {
  const filas = db
    .select({
      id: pagos.id,
      fecha: pagos.fecha,
      createdAt: pagos.createdAt,
      canceladoAt: pagos.canceladoAt,
      estatus: pagos.estatus,
      corteCancelacionId: pagos.corteCancelacionId,
      concepto: pagos.concepto,
      metodoPago: pagos.metodoPago,
      monto: pagos.monto,
      ventaMostradorId: pagos.ventaMostradorId,
      citaAnticipoId: pagos.citaId,
      citaServicioId: serviciosRealizados.citaId,
      clienteNombre: clientes.nombreCompleto,
      clienteCodigo: clientes.codigoCliente,
      servicioNombre: serviciosCatalogo.nombre,
      servicioCitaNombre: servicioDeLaCita.nombre,
      ventaFolio: ventasMostrador.folio,
      nombreReferencia: ventasMostrador.nombreReferencia,
    })
    .from(pagos)
    .leftJoin(clientes, eq(clientes.id, pagos.clienteId))
    .leftJoin(serviciosRealizados, eq(serviciosRealizados.id, pagos.servicioRealizadoId))
    .leftJoin(serviciosCatalogo, eq(serviciosCatalogo.id, serviciosRealizados.servicioCatalogoId))
    .leftJoin(citas, eq(citas.id, pagos.citaId))
    .leftJoin(servicioDeLaCita, eq(servicioDeLaCita.id, citas.servicioCatalogoId))
    .leftJoin(ventasMostrador, eq(ventasMostrador.id, pagos.ventaMostradorId))
    .where(donde)
    .orderBy(asc(tipo === "cobro" ? pagos.createdAt : pagos.canceladoAt))
    .all();

  return filas.map((f) => {
    const servicio = f.servicioNombre ?? f.servicioCitaNombre ?? "Servicio";
    const descripcion =
      f.concepto === "venta_mostrador"
        ? `Venta ${f.ventaFolio ?? ""}`.trim()
        : f.concepto === "anticipo"
          ? `Anticipo · ${servicio}`
          : servicio;
    return {
      id: f.id,
      tipo,
      // AJC-B3: el ajuste se fecha el día de la cancelación, no el del cobro.
      fecha: tipo === "ajuste" && f.canceladoAt ? fechaLocalIso(f.canceladoAt instanceof Date ? f.canceladoAt : new Date(Number(f.canceladoAt))) : f.fecha,
      hora: horaDe(tipo === "cobro" ? f.createdAt : f.canceladoAt),
      clienteNombre: f.clienteNombre ?? null,
      clienteCodigo: f.clienteCodigo ?? null,
      nombreReferencia: f.nombreReferencia ?? null,
      concepto: f.concepto,
      descripcion,
      metodoPago: f.metodoPago,
      monto: tipo === "cobro" ? f.monto : -f.monto,
      // Cobro de un corte pasado que después se canceló: sí contó en ESTE corte; su ajuste va en otro.
      canceladoDespues: tipo === "cobro" && corteId !== null && f.estatus === "cancelado",
      ventaMostradorId: f.ventaMostradorId ?? null,
      citaId: f.citaServicioId ?? f.citaAnticipoId ?? null,
    };
  });
}

/** Pagos y ajustes que entrarían en el próximo corte (mismo criterio que calcularPendiente). */
export async function detallePendiente(): Promise<PagoCorteRow[]> {
  const db = getDb();
  return [
    ...filasDetalle(
      db,
      and(eq(pagos.fuente, "dinero"), eq(pagos.estatus, "cobrado"), isNull(pagos.corteId))!,
      "cobro",
      null,
    ),
    ...filasDetalle(
      db,
      and(
        eq(pagos.fuente, "dinero"),
        eq(pagos.estatus, "cancelado"),
        isNotNull(pagos.corteId),
        isNull(pagos.corteCancelacionId),
      )!,
      "ajuste",
      null,
    ),
  ];
}

/**
 * Pagos y ajustes que contó un corte ya registrado. La 0005 ligó los pagos a los cortes anteriores a
 * ella; un corte sin filas es un corte que no tuvo pagos de dinero.
 * Un pago cobrado y cancelado ANTES de este corte queda ligado por ambos lados (corte_id =
 * corte_cancelacion_id, `ligarPagosACorteEnTx`) y el corte no lo contó (BR-011): se excluye.
 */
export async function detalleCorte(corteId: string): Promise<PagoCorteRow[]> {
  const db = getDb();
  return [
    ...filasDetalle(
      db,
      and(
        eq(pagos.fuente, "dinero"),
        eq(pagos.corteId, corteId),
        or(isNull(pagos.corteCancelacionId), ne(pagos.corteCancelacionId, corteId)),
      )!,
      "cobro",
      corteId,
    ),
    ...filasDetalle(
      db,
      and(eq(pagos.fuente, "dinero"), eq(pagos.corteCancelacionId, corteId), ne(pagos.corteId, corteId))!,
      "ajuste",
      corteId,
    ),
  ];
}
