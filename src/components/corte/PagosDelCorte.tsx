import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Paginador, POR_PAGINA, usePaginacion } from "@/components/ui/paginador";
import { useToast } from "@/components/ui/toast";
import { VentaDetalleModal } from "@/components/ventas/VentaDetalleModal";
import { CitaDetalleModal } from "@/pages/agenda/CitaDetalleModal";
import { CierreCitaModal } from "@/pages/agenda/CierreCitaModal";
import { NuevaCitaModal } from "@/pages/agenda/NuevaCitaModal";
import { formatFecha, formatMoneda } from "@/lib/format";
import { posiblesPagosDuplicados } from "@shared/duplicados";
import type { CitaRow, PagoCorteRow } from "@shared/types";

function quien(p: PagoCorteRow): string {
  return p.clienteNombre ?? p.nombreReferencia ?? "Venta sin clienta";
}

/**
 * Detalle del corte (2026-12-01): de quién es cada pago, por qué concepto y con qué método. Cada
 * renglón abre su registro (la cita o la venta) con todas sus acciones, igual que en Citas o Ventas.
 */
export function PagosDelCorte({ pagos, reinicio }: { pagos: PagoCorteRow[]; reinicio: string }) {
  const toast = useToast();
  const paginacion = usePaginacion(pagos, reinicio);
  const repetidos = useMemo(() => posiblesPagosDuplicados(pagos), [pagos]);
  const [ventaAbierta, setVentaAbierta] = useState<string | null>(null);
  // AJC-M1: solo el id; la cita se lee en vivo, así refleja lo que se haga desde su detalle
  // (invalidarDinero invalida el prefijo "citas").
  const [citaAbiertaId, setCitaAbiertaId] = useState<string | null>(null);
  const { data: citaAbierta } = useQuery({
    queryKey: ["citas", "una", citaAbiertaId],
    queryFn: async () => (await window.api.citas.listar({ citaId: citaAbiertaId! }))[0] ?? null,
    enabled: !!citaAbiertaId,
  });
  const [citaEnCierre, setCitaEnCierre] = useState<string | null>(null);
  const [citaReagendar, setCitaReagendar] = useState<CitaRow | null>(null);
  const [nuevaCita, setNuevaCita] = useState<{ clienteId: string; fecha: string } | null>(null);

  function abrir(p: PagoCorteRow) {
    if (p.ventaMostradorId) setVentaAbierta(p.ventaMostradorId);
    else if (p.citaId) setCitaAbiertaId(p.citaId);
  }
  useEffect(() => {
    if (citaAbiertaId && citaAbierta === null) {
      toast.error("No se encontró la cita de este pago.");
      setCitaAbiertaId(null);
    }
  }, [citaAbiertaId, citaAbierta, toast]);

  return (
    <>
      <ul className="flex flex-col divide-y divide-beige-200">
        {paginacion.visibles.map((p) => {
          const abrible = !!p.ventaMostradorId || !!p.citaId;
          const contenido = (
            <>
              <Avatar nombre={quien(p)} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink-900">
                  {quien(p)}
                  {p.clienteCodigo && <span className="font-normal text-ink-500"> · {p.clienteCodigo}</span>}
                </p>
                <p className="truncate text-xs text-ink-500">
                  {p.descripcion} · {p.metodoPago} · {formatFecha(p.fecha)}
                  {p.hora && `, ${p.hora}`}
                </p>
              </div>
              {p.tipo === "ajuste" && <Badge variant="danger">Ajuste por cancelación</Badge>}
              {p.canceladoDespues && <Badge variant="neutral">Cancelado después</Badge>}
              {repetidos.has(p.id) && (
                <Badge variant="warning" title="Misma clienta, mismo día, mismo método y mismo monto que otro pago">
                  ¿Repetido?
                </Badge>
              )}
              <span
                className={`metric-value shrink-0 text-sm ${p.tipo === "ajuste" ? "text-danger-500" : "text-ink-900"}`}
              >
                {formatMoneda(p.monto)}
              </span>
            </>
          );
          return (
            <li key={`${p.tipo}-${p.id}`}>
              {abrible ? (
                <button
                  type="button"
                  onClick={() => abrir(p)}
                  className="flex w-full items-center gap-3 px-1 py-2.5 text-left transition-colors hover:bg-beige-100"
                >
                  {contenido}
                </button>
              ) : (
                <div className="flex items-center gap-3 px-1 py-2.5">{contenido}</div>
              )}
            </li>
          );
        })}
      </ul>
      {pagos.length > POR_PAGINA && (
        <Paginador {...paginacion} sustantivo={["pago", "pagos"]} onCambiar={paginacion.irA} />
      )}

      {/* Portal a <body>: en el historial, esta lista vive dentro del modal del corte (contenedor con
          transform) y ahí un modal fijo no cubriría la ventana. */}
      {createPortal(
        <>
        <VentaDetalleModal ventaId={ventaAbierta} onClose={() => setVentaAbierta(null)} />
        {citaAbierta && (
          <CitaDetalleModal
            key={citaAbierta.id}
            cita={citaAbierta}
            onClose={() => setCitaAbiertaId(null)}
            onCerrarCita={setCitaEnCierre}
            onReagendar={setCitaReagendar}
          />
        )}
        {citaEnCierre && (
          <CierreCitaModal
            citaId={citaEnCierre}
            onClose={() => setCitaEnCierre(null)}
            onAgendarMantenimiento={(clienteId, fecha) => setNuevaCita({ clienteId, fecha })}
          />
        )}
        <NuevaCitaModal open={!!citaReagendar} citaEditar={citaReagendar} onClose={() => setCitaReagendar(null)} />
        <NuevaCitaModal
          open={!!nuevaCita}
          onClose={() => setNuevaCita(null)}
          clienteInicial={nuevaCita?.clienteId}
          fechaInicial={nuevaCita?.fecha}
        />
        </>,
        document.body,
      )}
    </>
  );
}
