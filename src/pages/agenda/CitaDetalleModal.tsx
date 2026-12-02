import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BadgeCheck,
  CalendarClock,
  CalendarDays,
  Clock,
  CheckCircle2,
  PackageOpen,
  RotateCcw,
  StickyNote,
  Trash2,
  TriangleAlert,
  UserX,
  XCircle,
} from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { formatFecha, formatMoneda } from "@/lib/format";
import { fechaLocalIso, horaLocal } from "@shared/fechas";
import type { CitaRow, ProductoConStock, RecetaItem } from "@shared/types";
import { useAccionesCita } from "@/pages/agenda/useAccionesCita";
import { PagosDeCita } from "@/pages/agenda/PagosDeCita";
import { AvisoPrecaucion } from "@/components/ficha/AvisoPrecaucion";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { FichaClinicaModal } from "@/components/ficha/FichaClinicaModal";
import { FotosTratamiento } from "@/components/ficha/FotosTratamiento";
import { NotasTratamiento } from "@/components/ficha/NotasTratamiento";
import { CancelarServicioPanel } from "@/pages/agenda/CancelarServicioPanel";
import { otrasCitasDelDia } from "@shared/duplicados";

/**
 * Un color por estado, el mismo en todas partes (puntos del calendario, franja de la lista de
 * Citas, insignias): amarillo = programada (falta confirmar), verde = confirmada, morado = asistió,
 * rojo = no asistió, gris = cancelada. "Reagendada" es heredado: reagendar mueve la misma cita y ese
 * estado ya no se asigna; se conserva solo para leer registros viejos (`legado`, fuera de filtros).
 */
export const ESTADO_CITA: Record<
  string,
  {
    label: string;
    variant: "neutral" | "jacaranda" | "success" | "warning" | "danger" | "info";
    color: string;
    legado?: boolean;
  }
> = {
  programada: { label: "Programada", variant: "warning", color: "#c98a3a" },
  confirmada: { label: "Confirmada", variant: "success", color: "#6f9767" },
  asistio: { label: "Asistió", variant: "jacaranda", color: "#603a95" },
  no_asistio: { label: "No asistió", variant: "danger", color: "#b8543f" },
  cancelada: { label: "Cancelada", variant: "neutral", color: "#9a8f81" },
  reagendada: { label: "Reagendada", variant: "info", color: "#5b7c99", legado: true },
};

/** Estados que se ofrecen en filtros y leyendas (sin los heredados). */
export const ESTADOS_VIGENTES = Object.entries(ESTADO_CITA).filter(([, e]) => !e.legado);

export function colorEstadoCita(estado: string): string {
  return ESTADO_CITA[estado]?.color ?? "#603a95";
}

function formatCantidad(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

/**
 * Detalle de una cita al hacer clic en el calendario. Para citas pendientes ofrece cerrarla;
 * para citas ya cerradas muestra el expediente: insumos consumidos, productos vendidos, pagos
 * y saldo. Funciona para cualquier estado (antes solo las pendientes reaccionaban al clic).
 */
export function CitaDetalleModal({
  cita,
  onClose,
  onCerrarCita,
  onReagendar,
  cobrarAlAbrir = false,
}: {
  cita: CitaRow;
  onClose: () => void;
  onCerrarCita: (citaId: string) => void;
  onReagendar: (cita: CitaRow) => void;
  /** Abre directo el panel de registrar pago (botón "Cobrar" de la lista de Citas). */
  cobrarAlAbrir?: boolean;
}) {
  const estado = ESTADO_CITA[cita.estado] ?? { label: cita.estado, variant: "neutral" as const };
  const puedeCerrarse = cita.estado === "programada" || cita.estado === "confirmada";
  const estaCerrada = !!cita.servicioRealizadoId && cita.estado === "asistio";
  const yaPasoLaHora = `${cita.fecha} ${cita.hora}` <= `${fechaLocalIso()} ${horaLocal()}`;

  // CIT-C1: una cita cuyo servicio cerrado se canceló es un registro; no se reactiva ni se borra.
  const servicioCanceladoId = cita.servicioCanceladoId;
  const inactiva = (cita.estado === "cancelada" || cita.estado === "no_asistio") && !servicioCanceladoId;
  const [cancelandoServicio, setCancelandoServicio] = useState(false);
  const { ejecutar, ocupado } = useAccionesCita();
  const [fichaAbierta, setFichaAbierta] = useState(false);
  // FIC-M2: no cerrar en silencio con notas de tratamiento escritas y sin guardar.
  const [notasPendientes, setNotasPendientes] = useState(false);
  const confirm = useConfirm();
  async function cerrarDetalle() {
    if (notasPendientes) {
      const r = await confirm({
        titulo: "Notas sin guardar",
        mensaje: "Escribiste notas del tratamiento que no se han guardado. ¿Descartarlas?",
        confirmarLabel: "Descartar",
        cancelarLabel: "Seguir editando",
      });
      if (r !== "confirmado") return;
    }
    onClose();
  }

  const idServicio = cita.servicioRealizadoId ?? servicioCanceladoId;
  const { data: detalle } = useQuery({
    queryKey: ["detalleServicio", idServicio],
    queryFn: () => window.api.serviciosRealizados.obtenerDetalle(idServicio!),
    enabled: estaCerrada || !!servicioCanceladoId,
  });

  // 2026-12-01: marca una posible cita duplicada (misma clienta, mismo día) para encontrarla.
  const { data: citasDelDia = [] } = useQuery({
    queryKey: ["citas", "delDia", cita.clienteId, cita.fecha],
    queryFn: () => window.api.citas.listar({ clienteId: cita.clienteId, fechaDesde: cita.fecha, fechaHasta: cita.fecha }),
  });
  const otrasDelDia = otrasCitasDelDia([cita], null).length > 0 ? otrasCitasDelDia(citasDelDia, cita.id) : [];

  return (
    <>
    <Modal open onClose={cerrarDetalle} title="Detalle de la cita">
      <div className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3 rounded-xl bg-beige-100 p-4">
          <div className="flex items-start gap-3">
            <Avatar nombre={cita.clienteNombre} size="lg" apagado={cita.estado === "cancelada"} />
            <div>
              <p className="text-lg font-semibold text-ink-900">{cita.clienteNombre}</p>
              <p className="text-sm text-ink-700">{cita.servicioNombre ?? "Sin servicio asignado"}</p>
              <div className="mt-2 flex items-center gap-3 text-sm text-ink-500">
                <span className="flex items-center gap-1">
                  <CalendarDays size={14} /> {formatFecha(cita.fecha)}
                </span>
                <span className="flex items-center gap-1">
                  <Clock size={14} /> {cita.hora}
                  {cita.duracionMin ? ` · ${cita.duracionMin} min` : ""}
                </span>
              </div>
            </div>
          </div>
          <Badge variant={estado.variant}>{estado.label}</Badge>
        </div>

        {/* Ficha clínica: Precaución (FR-009) o acceso gris (FR-010), en toda cita de la clienta. */}
        <AvisoPrecaucion clienteId={cita.clienteId} onAbrirFicha={() => setFichaAbierta(true)} />

        {otrasDelDia.length > 0 && (
          <div className="flex items-start gap-2 rounded-xl bg-warning-500/10 p-3 text-xs text-ink-700">
            <TriangleAlert size={14} className="mt-0.5 shrink-0 text-warning-500" />
            <p>
              Esta clienta tiene otra cita este día:{" "}
              {otrasDelDia
                .map((c) => `${c.hora} · ${c.servicioNombre ?? "sin servicio"}${c.servicioRealizadoId ? " (cerrada)" : ""}`)
                .join("; ")}
              . Si es la misma cita capturada dos veces, cancela la que sobra.
            </p>
          </div>
        )}

        {cita.notas && (
          <div className="flex items-start gap-2 text-sm text-ink-700">
            <StickyNote size={14} className="mt-0.5 shrink-0 text-ink-400" />
            <p>{cita.notas}</p>
          </div>
        )}

        {/* Lo que la cosmetóloga debe tener listo antes de que llegue la clienta. */}
        {puedeCerrarse && cita.servicioCatalogoId && (
          <InsumosAPreparar servicioCatalogoId={cita.servicioCatalogoId} />
        )}

        {/* Cobro v2: total / cobrado / saldo, pagos, abonos, anticipos y cancelaciones. */}
        <PagosDeCita cita={cita} cobrarAlAbrir={cobrarAlAbrir} />

        {/* CIT-C1: el servicio se canceló; su ticket queda como registro. */}
        {servicioCanceladoId && detalle?.cancelacion && (
          <div className="rounded-xl border border-beige-300 bg-beige-100 p-3 text-sm text-ink-700">
            <p className="flex items-center gap-1.5 font-semibold text-ink-900">
              <XCircle size={16} className="text-danger-500" /> Servicio cancelado
              {detalle.cancelacion.fecha && <span className="font-normal text-ink-500">· {formatFecha(detalle.cancelacion.fecha)}</span>}
            </p>
            {detalle.cancelacion.motivo && <p className="mt-1">Motivo: {detalle.cancelacion.motivo}</p>}
            <p className="mt-1 text-xs text-ink-500">
              {detalle.cancelacion.inventarioDevuelto === null
                ? "No tenía productos."
                : detalle.cancelacion.inventarioDevuelto
                  ? "Sus productos regresaron al inventario."
                  : "Sus productos se conservaron como usados."}{" "}
              Total del ticket: {formatMoneda(detalle.total)} (ya no cuenta como venta ni como saldo).
            </p>
          </div>
        )}

        {(estaCerrada || servicioCanceladoId) && detalle && (
          <div className="flex flex-col gap-3">
            {detalle.productosConsumidos.length > 0 && (
              <SeccionProductos titulo="Insumos usados" items={detalle.productosConsumidos} />
            )}
            {detalle.productosVendidos.length > 0 && (
              <SeccionProductos titulo="Productos vendidos" items={detalle.productosVendidos} />
            )}
          </div>
        )}

        {/* FR-007: notas y fotos del tratamiento, también con la cita cerrada. */}
        {estaCerrada && detalle && cita.servicioRealizadoId && (
          <div className="flex flex-col gap-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-500">Tratamiento</h3>
            <NotasTratamiento
              key={cita.servicioRealizadoId}
              servicioRealizadoId={cita.servicioRealizadoId}
              inicial={detalle.observaciones}
              onPendiente={setNotasPendientes}
            />
            <FotosTratamiento servicioRealizadoId={cita.servicioRealizadoId} />
          </div>
        )}

        {puedeCerrarse && (cita.estado === "programada" || yaPasoLaHora) && (
          <div className="flex gap-2">
            {cita.estado === "programada" && (
              <Button
                variant="secondary"
                className="flex-1"
                disabled={ocupado}
                onClick={() => ejecutar(cita, "confirmada", onClose)}
              >
                <BadgeCheck size={16} /> Confirmar
              </Button>
            )}
            {yaPasoLaHora && (
              <Button
                variant="secondary"
                className="flex-1 text-danger-500"
                disabled={ocupado}
                onClick={() => ejecutar(cita, "no_asistio", onClose)}
              >
                <UserX size={16} /> No asistió
              </Button>
            )}
          </div>
        )}

        {puedeCerrarse && (
          <div className="flex gap-2">
            <Button
              variant="secondary"
              className="flex-1"
              onClick={() => {
                onClose();
                onReagendar(cita);
              }}
            >
              <CalendarClock size={16} /> Reagendar
            </Button>
            <Button
              className="flex-1"
              onClick={() => {
                onClose();
                onCerrarCita(cita.id);
              }}
            >
              <CheckCircle2 size={16} /> Cerrar cita
            </Button>
          </div>
        )}

        {/* CIT-C1: la reversa de un servicio cerrado (cita duplicada, error al capturar…). */}
        {estaCerrada && cita.servicioRealizadoId && !cancelandoServicio && (
          <div className="flex justify-center border-t border-beige-200 pt-3">
            <Button
              variant="ghost"
              size="sm"
              className="text-ink-400 hover:text-danger-500"
              onClick={() => setCancelandoServicio(true)}
            >
              <XCircle size={14} /> Cancelar servicio…
            </Button>
          </div>
        )}
        {estaCerrada && cita.servicioRealizadoId && cancelandoServicio && (
          <CancelarServicioPanel
            citaId={cita.id}
            servicioRealizadoId={cita.servicioRealizadoId}
            onCerrar={() => setCancelandoServicio(false)}
            onHecho={onClose}
          />
        )}

        {(puedeCerrarse || inactiva) && (
          <div className="flex justify-center gap-1 border-t border-beige-200 pt-3">
            {puedeCerrarse && (
              <Button variant="ghost" size="sm" disabled={ocupado} onClick={() => ejecutar(cita, "cancelada", onClose)}>
                <XCircle size={14} /> Cancelar cita
              </Button>
            )}
            {inactiva && (
              <Button variant="ghost" size="sm" disabled={ocupado} onClick={() => ejecutar(cita, "reactivar", onClose)}>
                <RotateCcw size={14} /> Reactivar
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="text-ink-400 hover:text-danger-500"
              disabled={ocupado}
              onClick={() => ejecutar(cita, "eliminar", onClose)}
            >
              <Trash2 size={14} /> Eliminar
            </Button>
          </div>
        )}
      </div>
    </Modal>
    {/* Fuera del modal de la cita (no anidado en su contenedor animado): se apila encima. */}
    {fichaAbierta && <FichaClinicaModal clienteId={cita.clienteId} onClose={() => setFichaAbierta(false)} />}
    </>
  );
}

function SeccionProductos({
  titulo,
  items,
}: {
  titulo: string;
  items: { productoNombre: string; cantidad: number; precioUnitario?: number | null; devuelto?: boolean }[];
}) {
  return (
    <div className="rounded-xl border border-beige-200 p-4">
      <h3 className="mb-3 text-xs font-semibold uppercase tracking-wide text-ink-500">{titulo}</h3>
      <ul className="flex flex-col gap-2 text-sm">
        {items.map((p, i) => (
          <li key={i} className="flex items-center justify-between gap-3">
            <span className="min-w-0 truncate text-ink-900">
              {p.productoNombre}
              {p.devuelto && <span className="ml-1.5 text-xs text-ink-500">· regresó al inventario</span>}
            </span>
            <span className="shrink-0 rounded-lg bg-beige-100 px-2.5 py-1 font-medium tabular-nums text-ink-700">
              × {formatCantidad(p.cantidad)}
              {p.precioUnitario != null && ` · ${formatMoneda(p.precioUnitario)} c/u`}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Insumos de la receta del servicio, con la existencia actual de cada uno. Es una guía para
 * preparar la cabina: lo que de verdad se descuenta se captura al cerrar la cita.
 */
function InsumosAPreparar({ servicioCatalogoId }: { servicioCatalogoId: string }) {
  const { data: receta = [] } = useQuery({
    queryKey: ["recetaServicio", servicioCatalogoId],
    queryFn: () => window.api.serviciosCatalogo.listarReceta(servicioCatalogoId),
  });
  const { data: inventario = [] } = useQuery({
    queryKey: ["inventarioResumen"],
    queryFn: () => window.api.inventario.resumen(),
    enabled: receta.length > 0,
  });

  if (receta.length === 0) return null;

  return (
    <div className="rounded-xl border border-beige-200 p-4">
      <h3 className="mb-3 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-500">
        <PackageOpen size={14} /> Insumos a preparar
      </h3>
      <ul className="flex flex-col gap-2.5">
        {receta.map((r) => (
          <FilaInsumo key={r.id} item={r} producto={inventario.find((p) => p.id === r.productoId)} />
        ))}
      </ul>
    </div>
  );
}

function FilaInsumo({ item, producto }: { item: RecetaItem; producto?: ProductoConStock }) {
  // Los productos en modo "contenido" llevan la receta en ml/g; el resto, en piezas.
  const porContenido = producto?.modoConsumo === "contenido" && !!producto.contenidoCantidad;
  const pieza = (producto?.presentacion || "pieza").toLowerCase();
  const cantidad = porContenido
    ? `${formatCantidad(item.cantidadSugerida)} ${producto?.contenidoUnidad || "ml"}`
    : `${formatCantidad(item.cantidadSugerida)} ${item.cantidadSugerida === 1 ? pieza : `${pieza}s`}`;
  const piezasNecesarias = porContenido
    ? item.cantidadSugerida / (producto?.contenidoCantidad ?? 1)
    : item.cantidadSugerida;

  let aviso: { texto: string; clase: string } | null = null;
  if (producto) {
    const hay = `${formatCantidad(producto.stockTotal)} ${producto.stockTotal === 1 ? pieza : `${pieza}s`}`;
    if (producto.stockTotal + 1e-9 < piezasNecesarias) {
      aviso = { texto: `No alcanza · hay ${hay}`, clase: "text-danger-500" };
    } else if (producto.semaforo !== "adecuado") {
      aviso = { texto: `Quedan ${hay}`, clase: "text-warning-500" };
    } else {
      aviso = { texto: `Hay ${hay}`, clase: "text-ink-400" };
    }
  }

  return (
    <li className="flex items-center justify-between gap-3 text-sm">
      <div className="min-w-0">
        <p className="truncate text-ink-900">{item.productoNombre}</p>
        {aviso && (
          <p className={`flex items-center gap-1 text-xs ${aviso.clase}`}>
            {aviso.clase !== "text-ink-400" && <TriangleAlert size={12} />}
            {aviso.texto}
          </p>
        )}
      </div>
      <span className="shrink-0 rounded-lg bg-beige-100 px-2.5 py-1 text-sm font-medium tabular-nums text-ink-700">
        {cantidad}
      </span>
    </li>
  );
}
