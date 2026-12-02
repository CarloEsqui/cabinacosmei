import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { and, desc, eq, gte, inArray, lte } from "drizzle-orm";
import { getDb } from "../db";
import {
  archivos,
  citas,
  clientes,
  serviciosCatalogo,
  serviciosRealizados,
  salidasInventario,
} from "../db/schema";
import { registrarAccion } from "./bitacora";
import { citaTienePagos, cobradoPorServicio, saldoServicio, saldosPorCliente } from "./cobros";
import { obtenerConfig } from "./config";
import { fechaLocalIso, horaLocal, sumarDiasIso, diasEnRango } from "../../shared/fechas";
import type { CitaInput, CitasFiltro } from "../../shared/schemas";
import type { CitaRow, MantenimientoPendiente, ResumenClienteCitas } from "../../shared/types";

function mapear(
  fila: {
    cita: typeof citas.$inferSelect;
    clienteNombre: string;
    servicioNombre: string | null;
    servicioRealizadoId: string | null;
    precio: number | null;
    totalProductos: number | null;
    descuentoServicio: number | null;
    descuentoProductos: number | null;
    estatusPagoServicio: string | null;
    estatusServicio: string | null;
  },
  pagosPorServicio: Map<string, number>,
): CitaRow {
  let saldoPendiente = 0;
  // CIT-C1: el join trae el servicio cerrado O cancelado; solo el cerrado es "servicioRealizadoId"
  // (su significado no cambia para la UI) y el cancelado no debe nada.
  const cancelado = fila.estatusServicio === "cancelado";
  if (fila.servicioRealizadoId && fila.estatusPagoServicio && fila.estatusServicio) {
    saldoPendiente = saldoServicio(
      {
        precio: fila.precio,
        totalProductos: fila.totalProductos,
        descuentoServicio: fila.descuentoServicio ?? 0,
        descuentoProductos: fila.descuentoProductos ?? 0,
        estatusPago: fila.estatusPagoServicio,
        estatus: fila.estatusServicio,
      },
      pagosPorServicio.get(fila.servicioRealizadoId) ?? 0,
    );
  }
  return {
    id: fila.cita.id,
    clienteId: fila.cita.clienteId,
    clienteNombre: fila.clienteNombre,
    servicioCatalogoId: fila.cita.servicioCatalogoId,
    servicioNombre: fila.servicioNombre,
    fecha: fila.cita.fecha,
    hora: fila.cita.hora,
    duracionMin: fila.cita.duracionMin,
    estado: fila.cita.estado,
    esMantenimiento: fila.cita.esMantenimiento,
    notas: fila.cita.notas,
    servicioRealizadoId: cancelado ? null : fila.servicioRealizadoId,
    servicioCanceladoId: cancelado ? fila.servicioRealizadoId : null,
    saldoPendiente,
  };
}

export async function listarCitas(filtro: CitasFiltro): Promise<CitaRow[]> {
  const db = getDb();
  const condiciones = [];
  if (filtro.fechaDesde) condiciones.push(gte(citas.fecha, filtro.fechaDesde));
  if (filtro.fechaHasta) condiciones.push(lte(citas.fecha, filtro.fechaHasta));
  if (filtro.estados && filtro.estados.length > 0) condiciones.push(inArray(citas.estado, filtro.estados));
  if (filtro.clienteId) condiciones.push(eq(citas.clienteId, filtro.clienteId));
  if (filtro.citaId) condiciones.push(eq(citas.id, filtro.citaId));

  const filas = db
    .select({
      cita: citas,
      clienteNombre: clientes.nombreCompleto,
      servicioNombre: serviciosCatalogo.nombre,
      servicioRealizadoId: serviciosRealizados.id,
      precio: serviciosRealizados.precio,
      totalProductos: serviciosRealizados.totalProductos,
      descuentoServicio: serviciosRealizados.descuentoServicio,
      descuentoProductos: serviciosRealizados.descuentoProductos,
      estatusPagoServicio: serviciosRealizados.estatusPago,
      estatusServicio: serviciosRealizados.estatus,
    })
    .from(citas)
    .innerJoin(clientes, eq(citas.clienteId, clientes.id))
    .leftJoin(serviciosCatalogo, eq(citas.servicioCatalogoId, serviciosCatalogo.id))
    // Solo el servicio CERRADO cuenta: el borrador "abierto" que crea abrir el modal de cierre no
    // es un cierre, y antes pintaba "Pago pendiente" en citas que nadie había cerrado (CIT-A1).
    // CIT-C1: también el cancelado, para que la cita sepa que su servicio se canceló.
    .leftJoin(
      serviciosRealizados,
      and(eq(serviciosRealizados.citaId, citas.id), inArray(serviciosRealizados.estatus, ["cerrado", "cancelado"])),
    )
    .where(condiciones.length ? and(...condiciones) : undefined)
    .orderBy(desc(citas.fecha), desc(citas.hora))
    .all();

  const servicioIds = filas.map((f) => f.servicioRealizadoId).filter((id): id is string => !!id);
  const pagosPorServicio = cobradoPorServicio(db, servicioIds);

  return filas.map((f) => mapear(f, pagosPorServicio));
}

export async function crearCita(input: CitaInput, usuarioId?: string) {
  const db = getDb();
  const id = randomUUID();
  db.insert(citas)
    .values({
      id,
      clienteId: input.clienteId,
      servicioCatalogoId: input.servicioCatalogoId || null,
      fecha: input.fecha,
      hora: input.hora,
      duracionMin: input.duracionMin,
      estado: "programada",
      origen: "manual",
      notas: input.notas || null,
    })
    .run();
  registrarAccion(db, {
    usuarioId,
    accion: "cita_creada",
    entidadTipo: "cita",
    entidadId: id,
    detalle: `${input.fecha} ${input.hora}`,
  });
  return db.select().from(citas).where(eq(citas.id, id)).get();
}

/**
 * Servicio ligado a la cita, si existe. OJO: abrir el modal de cierre ya crea un borrador con
 * `estatus = "abierto"`; la cita solo está CERRADA cuando ese servicio está "cerrado" (CIT-A1).
 */
function servicioDeCita(citaId: string) {
  return getDb().select().from(serviciosRealizados).where(eq(serviciosRealizados.citaId, citaId)).get();
}

/**
 * Edita o reagenda una cita moviendo la MISMA fila (decisión de Carlos, 2026-11-03: conserva el
 * historial en bitácora en vez de crear una cita nueva). Solo citas activas: una cita cerrada ya
 * tiene servicio, pagos e inventario ligados a su fecha, y moverla descuadraría el corte.
 */
export async function actualizarCita(id: string, input: CitaInput, usuarioId?: string) {
  const db = getDb();
  const actual = db.select().from(citas).where(eq(citas.id, id)).get();
  if (!actual) throw new Error("La cita no existe.");
  const servicio = servicioDeCita(id);
  if (servicio?.estatus === "cerrado" || (actual.estado !== "programada" && actual.estado !== "confirmada")) {
    throw new Error("Solo se pueden reagendar citas programadas o confirmadas. Esta ya se cerró, se canceló o se marcó como no asistida.");
  }
  const cambiaHorario = actual.fecha !== input.fecha || actual.hora !== input.hora;
  const servicioCat =
    servicio && servicio.servicioCatalogoId !== input.servicioCatalogoId
      ? db.select().from(serviciosCatalogo).where(eq(serviciosCatalogo.id, input.servicioCatalogoId)).get()
      : undefined;

  db.transaction((tx) => {
    tx.update(citas)
      .set({
        clienteId: input.clienteId,
        servicioCatalogoId: input.servicioCatalogoId || null,
        fecha: input.fecha,
        hora: input.hora,
        duracionMin: input.duracionMin,
        notas: input.notas || null,
        // Si cambia la fecha u hora, la confirmación de la clienta era para el horario anterior.
        ...(cambiaHorario ? { estado: "programada" } : {}),
        updatedAt: new Date(),
      })
      .where(eq(citas.id, id))
      .run();
    // Si ya se había abierto el cierre, el borrador guardó la fecha y el servicio de entonces; el
    // cierre usa ESA fecha para el pago y el mantenimiento. Se sincroniza para que no queden con la
    // fecha vieja (CIT-A1). Un borrador no tiene pagos ni salidas: solo cerrarCita los crea.
    if (servicio) {
      tx.update(serviciosRealizados)
        .set({
          fecha: input.fecha,
          ...(servicioCat ? { servicioCatalogoId: servicioCat.id, precio: servicioCat.precioSugerido ?? 0 } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(serviciosRealizados.id, servicio.id), eq(serviciosRealizados.estatus, "abierto")))
        .run();
    }
    registrarAccion(tx, {
      usuarioId,
      // "cita_reagendada" alimenta el KPI "Reagendadas" del reporte de agenda (reportesAgenda.ts).
      accion: cambiaHorario ? "cita_reagendada" : "cita_actualizada",
      entidadTipo: "cita",
      entidadId: id,
      detalle: `${actual.fecha} ${actual.hora} → ${input.fecha} ${input.hora}`,
    });
  });
  return db.select().from(citas).where(eq(citas.id, id)).get();
}

// Estados válidos de una cita (ver schema `citas.estado` y la UI de agenda). Cualquier otro valor
// se rechaza en vez de escribirse a ciegas en la base.
const ESTADOS_CITA_VALIDOS = [
  "programada",
  "confirmada",
  "asistio",
  "no_asistio",
  "cancelada",
  "reagendada",
] as const;

export async function cambiarEstadoCita(id: string, estado: string, usuarioId?: string) {
  const db = getDb();
  if (!(ESTADOS_CITA_VALIDOS as readonly string[]).includes(estado)) {
    throw new Error(
      `Estado de cita no válido: "${estado}". Debe ser uno de: ${ESTADOS_CITA_VALIDOS.join(", ")}.`,
    );
  }
  const actual = db.select().from(citas).where(eq(citas.id, id)).get();
  if (!actual) throw new Error("La cita no existe.");
  // Los botones (Confirmar, No asistió, Cancelar) solo aparecen en citas activas; el servidor lo
  // exige igual. "asistio" lo pone únicamente el cierre (serviciosRealizados.ts), nunca esta vía.
  const cerrada = servicioDeCita(id)?.estatus === "cerrado";
  if (estado === "asistio") {
    throw new Error("Una cita se marca como asistida al cerrarla con su servicio y pago.");
  }
  if (cerrada || (actual.estado !== "programada" && actual.estado !== "confirmada")) {
    throw new Error("Solo se puede cambiar el estado de citas programadas o confirmadas.");
  }
  if (estado === "no_asistio" && `${actual.fecha} ${actual.hora}` > `${fechaLocalIso()} ${horaLocal()}`) {
    throw new Error("Solo se puede marcar \"No asistió\" cuando la hora de la cita ya pasó.");
  }
  db.update(citas).set({ estado, updatedAt: new Date() }).where(eq(citas.id, id)).run();
  registrarAccion(db, {
    usuarioId,
    accion: "cita_cambio_estado",
    entidadTipo: "cita",
    entidadId: id,
    detalle: `Nuevo estado: ${estado}`,
  });
  return db.select().from(citas).where(eq(citas.id, id)).get();
}

/**
 * Deshace una cancelación o un "No asistió" marcado por error: la cita vuelve a programada
 * (CIT-M1, decisión B de Carlos, 2026-11-04). Una cita cerrada nunca llega aquí: su reversa es
 * "Cancelar servicio cerrado", que pasa por Gate 001 (CIT-C1).
 */
export async function reactivarCita(id: string, usuarioId?: string) {
  const db = getDb();
  const actual = db.select().from(citas).where(eq(citas.id, id)).get();
  if (!actual) throw new Error("La cita no existe.");
  if (actual.estado !== "cancelada" && actual.estado !== "no_asistio") {
    throw new Error("Solo se puede reactivar una cita cancelada o marcada como no asistida.");
  }
  const servicioActual = servicioDeCita(id);
  if (servicioActual?.estatus === "cerrado") {
    throw new Error("Esta cita ya tiene un servicio cerrado; no se puede reactivar.");
  }
  if (servicioActual?.estatus === "cancelado") {
    throw new Error("El servicio de esta cita se canceló; agenda una cita nueva.");
  }
  db.update(citas).set({ estado: "programada", updatedAt: new Date() }).where(eq(citas.id, id)).run();
  registrarAccion(db, {
    usuarioId,
    accion: "cita_reactivada",
    entidadTipo: "cita",
    entidadId: id,
    detalle: `${actual.estado} → programada`,
  });
  return db.select().from(citas).where(eq(citas.id, id)).get();
}

/**
 * Borra una cita capturada por error (CIT-M1, decisión B de Carlos, 2026-11-04). Solo si NO tiene
 * dinero ni inventario ligado: una cita así no es documentación contable (CFF art. 30 aplica a
 * pagos, ventas y cortes — PROJECT.md "Marco legal"). Si se abrió el cierre, su borrador también se
 * borra, salvo que ya tenga un comprobante subido. Todo se verifica DENTRO de la transacción.
 * La bitácora guarda el código de la clienta, nunca su nombre (SEG-M5).
 */
export async function eliminarCita(id: string, usuarioId?: string): Promise<void> {
  const db = getDb();
  let carpetaBorrador: string | null = null;

  db.transaction((tx) => {
    const cita = tx.select().from(citas).where(eq(citas.id, id)).get();
    if (!cita) throw new Error("La cita no existe.");
    if (cita.estado === "asistio") {
      throw new Error("Esta cita ya se cerró con su servicio y pago; no se puede eliminar.");
    }
    // FR-009: un anticipo (aunque ya se haya cancelado) es documento contable; la cita se cancela,
    // no se borra. La FK pagos.cita_id (RESTRICT, 0005) lo impide de todos modos.
    if (citaTienePagos(tx, id)) {
      throw new Error("Esta cita tiene un anticipo registrado; cancélala en lugar de eliminarla.");
    }
    const borrador = tx.select().from(serviciosRealizados).where(eq(serviciosRealizados.citaId, id)).get();
    if (borrador) {
      if (borrador.estatus === "cerrado") {
        throw new Error("Esta cita ya se cerró con su servicio y pago; no se puede eliminar.");
      }
      // CIT-C1 (BR-001): un servicio cancelado es un documento; nunca se borra.
      if (borrador.estatus === "cancelado") {
        throw new Error("El servicio de esta cita se canceló y queda como registro; no se puede eliminar.");
      }
      const conPago = citaTienePagos(tx, id, borrador.id);
      const conSalida = tx
        .select({ id: salidasInventario.id })
        .from(salidasInventario)
        .where(and(eq(salidasInventario.servicioRealizadoId, borrador.id), eq(salidasInventario.estatus, "vigente")))
        .get();
      if (conPago || conSalida) {
        throw new Error("Esta cita tiene pagos o inventario registrados; no se puede eliminar.");
      }
      const conArchivo = tx
        .select({ id: archivos.id })
        .from(archivos)
        .where(and(eq(archivos.entidadTipo, "servicio_realizado"), eq(archivos.entidadId, borrador.id)))
        .get();
      if (conArchivo) {
        throw new Error("Esta cita tiene un comprobante subido; cancélala en lugar de eliminarla.");
      }
      tx.delete(serviciosRealizados).where(eq(serviciosRealizados.id, borrador.id)).run();
      carpetaBorrador = borrador.carpetaPath;
    }

    const cliente = tx.select({ codigo: clientes.codigoCliente }).from(clientes).where(eq(clientes.id, cita.clienteId)).get();
    tx.delete(citas).where(eq(citas.id, id)).run();
    registrarAccion(tx, {
      usuarioId,
      accion: "cita_eliminada",
      entidadTipo: "cita",
      entidadId: id,
      detalle: `${cita.fecha} ${cita.hora} · ${cliente?.codigo ?? "clienta"} · estado ${cita.estado}`,
    });
  });

  // La carpeta del borrador solo se quita si quedó vacía (rmdir falla si tiene algo).
  if (carpetaBorrador) {
    try {
      fs.rmdirSync(carpetaBorrador);
    } catch {
      // no vacía o ya no existe: se deja tal cual
    }
  }
}

/**
 * Clientas cuyo servicio ya sugiere una fecha de mantenimiento vencida o próxima, y que
 * todavía no tienen ninguna cita futura activa agendada.
 */
export async function listarMantenimientosNoProgramados(): Promise<MantenimientoPendiente[]> {
  const db = getDb();
  const hoy = fechaLocalIso();
  // Aviso anticipado: la sugerencia aparece N días ANTES de su fecha (configurable), para que dé
  // tiempo de contactar a la clienta y agendar — no cuando ya se llegó tarde.
  const config = await obtenerConfig();
  const limiteAviso = sumarDiasIso(hoy, config.diasAvisoMantenimiento);

  // Se toma el servicio cerrado MÁS RECIENTE de cada clienta (tenga o no sugerencia), y solo
  // después se decide si hay que avisar. Si primero se filtrara por "tiene sugerencia vencida"
  // (como antes), una visita nueva sin sugerencia vencida —o sin sugerencia del todo— quedaba
  // invisible para esta consulta y la sugerencia VIEJA de una visita anterior volvía a aparecer
  // en cuanto la cita de mantenimiento agendada para atenderla se cerraba (al cerrarse deja de
  // contar como "cita futura activa", pero la fila vieja seguía cumpliendo la condición).
  const cerrados = db
    .select({
      servicioRealizadoId: serviciosRealizados.id,
      clienteId: serviciosRealizados.clienteId,
      clienteNombre: clientes.nombreCompleto,
      servicioNombre: serviciosCatalogo.nombre,
      fechaUltimoServicio: serviciosRealizados.fecha,
      fechaSugerida: serviciosRealizados.proximaCitaSugerida,
    })
    .from(serviciosRealizados)
    .innerJoin(clientes, eq(serviciosRealizados.clienteId, clientes.id))
    .leftJoin(serviciosCatalogo, eq(serviciosRealizados.servicioCatalogoId, serviciosCatalogo.id))
    .where(eq(serviciosRealizados.estatus, "cerrado"))
    .orderBy(desc(serviciosRealizados.fecha), desc(serviciosRealizados.createdAt))
    .all();

  const ultimoPorCliente = new Map<string, (typeof cerrados)[number]>();
  for (const c of cerrados) {
    if (!ultimoPorCliente.has(c.clienteId)) ultimoPorCliente.set(c.clienteId, c);
  }

  const citasFuturasActivas = db
    .select({ clienteId: citas.clienteId })
    .from(citas)
    .where(and(gte(citas.fecha, hoy), inArray(citas.estado, ["programada", "confirmada"])))
    .all();
  const clientesConCitaFutura = new Set(citasFuturasActivas.map((c) => c.clienteId));

  const resultado: MantenimientoPendiente[] = [];
  for (const c of ultimoPorCliente.values()) {
    if (!c.fechaSugerida || c.fechaSugerida > limiteAviso) continue;
    if (clientesConCitaFutura.has(c.clienteId)) continue;
    resultado.push({
      servicioRealizadoId: c.servicioRealizadoId,
      clienteId: c.clienteId,
      clienteNombre: c.clienteNombre,
      servicioNombre: c.servicioNombre,
      fechaUltimoServicio: c.fechaUltimoServicio,
      fechaSugerida: c.fechaSugerida,
      diasRestantes: diasEnRango(hoy, c.fechaSugerida) - 1,
    });
  }
  // Los más urgentes primero: vencidos hasta arriba, luego los que vencen más pronto.
  resultado.sort((a, b) => a.diasRestantes - b.diasRestantes);
  return resultado;
}

/**
 * Descarta la sugerencia de mantenimiento de un servicio ya cerrado (ej. la clienta no quiere
 * agendar). Simplemente limpia `proximaCitaSugerida`, así deja de aparecer en la lista.
 */
export async function descartarMantenimiento(servicioRealizadoId: string, usuarioId?: string): Promise<void> {
  const db = getDb();
  // Gate de CIT-C1, condición 5a: un servicio cancelado queda congelado (FR-004).
  const s = db.select({ estatus: serviciosRealizados.estatus }).from(serviciosRealizados).where(eq(serviciosRealizados.id, servicioRealizadoId)).get();
  if (!s) throw new Error("El servicio no existe.");
  if (s.estatus === "cancelado") throw new Error("Este servicio se canceló; no tiene mantenimiento que descartar.");
  db.update(serviciosRealizados)
    .set({ proximaCitaSugerida: null, updatedAt: new Date() })
    .where(eq(serviciosRealizados.id, servicioRealizadoId))
    .run();
  registrarAccion(db, {
    usuarioId,
    accion: "mantenimiento_descartado",
    entidadTipo: "servicio_realizado",
    entidadId: servicioRealizadoId,
  });
}

/**
 * Resumen de servicios/pagos de una clienta, para mostrarse junto a la búsqueda por cliente
 * en la sección de Citas (reemplaza al historial que antes vivía en el expediente).
 */
export async function resumenCliente(clienteId: string): Promise<ResumenClienteCitas> {
  const db = getDb();

  // Definición única (cobros.saldosPorCliente, FR-008): cobrado = pagos ligados a sus servicios
  // cerrados; un anticipo de una cita aún sin cerrar no cuenta todavía.
  const s = saldosPorCliente(db, [clienteId]).get(clienteId);
  return {
    serviciosCerrados: s?.serviciosCerrados ?? 0,
    totalCobrado: s?.totalCobrado ?? 0,
    saldoPendiente: s?.saldo ?? 0,
  };
}
