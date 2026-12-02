/**
 * Señales de posibles duplicados (2026-12-01). Caso real: una cita se capturó y se cerró dos
 * veces, y el cobro doble se vio hasta revisar a mano. Estas reglas AVISAN, nunca bloquean: en
 * una cabina hay casos legítimos (dos servicios el mismo día, dos abonos iguales). La decisión la
 * toma la cosmetóloga con el aviso enfrente.
 *
 * Funciones puras, sin BD: el renderer las aplica sobre datos que ya cargó.
 */
import type { CitaRow, PagoCorteRow } from "./types";

/** Estados que ya no cuentan como cita viva: no pueden ser el "duplicado" de otra. */
const ESTADOS_INACTIVOS = new Set(["cancelada", "no_asistio", "reagendada"]);

/**
 * Otras citas vivas de la misma clienta en la misma fecha. `citasDelDia` ya viene filtrada por
 * clienta y fecha (citas.listar). Se excluye la propia cita al reagendar.
 */
export function otrasCitasDelDia(citasDelDia: CitaRow[], excluirCitaId?: string | null): CitaRow[] {
  return citasDelDia.filter((c) => c.id !== excluirCitaId && !ESTADOS_INACTIVOS.has(c.estado));
}

/**
 * Otras citas de la misma clienta, el mismo día, que ya tienen su servicio CERRADO. Cerrar una
 * más es exactamente cómo se cobró dos veces el caso real.
 */
export function otrasCitasCerradasDelDia(citasDelDia: CitaRow[], citaId: string): CitaRow[] {
  return citasDelDia.filter((c) => c.id !== citaId && !!c.servicioRealizadoId);
}

/**
 * Pagos que parecen repetidos: mismos clienta, día, método y monto, entre cobros vigentes. Las
 * ventas sin clienta no se comparan (no hay a quién atribuirlas con certeza). Devuelve los ids de
 * TODOS los pagos de cada grupo con más de uno, para marcar los dos lados.
 */
export function posiblesPagosDuplicados(pagos: PagoCorteRow[]): Set<string> {
  const grupos = new Map<string, string[]>();
  for (const p of pagos) {
    // Un cobro que ya se canceló después dejó de contar: si era el duplicado, ya se resolvió.
    if (p.tipo !== "cobro" || p.canceladoDespues || !p.clienteCodigo) continue;
    const clave = [p.clienteCodigo, p.fecha, p.metodoPago, Math.round(p.monto * 100)].join("|");
    const ids = grupos.get(clave) ?? [];
    ids.push(p.id);
    grupos.set(clave, ids);
  }
  const marcados = new Set<string>();
  for (const ids of grupos.values()) if (ids.length > 1) for (const id of ids) marcados.add(id);
  return marcados;
}
