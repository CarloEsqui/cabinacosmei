import { useState } from "react";
import { AlertTriangle, ChevronDown } from "lucide-react";
import { Expandable } from "@/components/ui/expandable";
import { formatMoneda } from "@/lib/format";
import { PagosDelCorte } from "@/components/corte/PagosDelCorte";
import type { DesgloseMetodo, PagoCorteRow } from "@shared/types";

/**
 * Totales por método que se despliegan (2026-12-01): un toque en "Tarjeta" muestra qué pagos, de
 * qué citas o ventas, forman ese total. Si el detalle no suma lo que dice el total, el renglón lo
 * marca aunque esté plegado (DDP-M1): un total sin pagos, o pagos de un método que no está en los
 * totales, también cuentan como descuadre.
 *
 * `detalleListo`: el detalle terminó de cargar y está al día con los totales. Sin eso no se juzga
 * nada (evita un aviso falso entre dos refrescos, DDP-B5). Un corte sin ningún pago en el detalle
 * es un corte sin detalle, no un descuadre: lo explica quien lo muestra.
 */
export function DesglosePorMetodo({
  titulo,
  filas,
  pagos,
  tipo,
  reinicio,
  detalleListo,
  contexto,
}: {
  titulo: string;
  filas: DesgloseMetodo[];
  pagos: PagoCorteRow[];
  tipo: "cobro" | "ajuste";
  reinicio: string;
  detalleListo: boolean;
  /** Pendiente: aún se puede revisar antes de cortar. Historial: el total ya quedó congelado (DDP-M2). */
  contexto: "pendiente" | "historial";
}) {
  const [abierto, setAbierto] = useState<string | null>(null);
  const juzgar = detalleListo && pagos.length > 0;
  // Métodos que aparecen en el detalle y no en los totales: se muestran con total $0 para que se vean.
  const huerfanos = juzgar
    ? [...new Set(pagos.filter((p) => p.tipo === tipo).map((p) => p.metodoPago))]
        .filter((m) => !filas.some((d) => d.metodoPago === m))
        .map((metodoPago) => ({ metodoPago, monto: 0 }))
    : [];
  const renglones = [...filas, ...huerfanos];
  if (renglones.length === 0) return null;

  return (
    <div className="flex flex-col">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-500">{titulo}</h3>
      {renglones.map((d) => {
        const suyos = pagos.filter((p) => p.tipo === tipo && p.metodoPago === d.metodoPago);
        const suma = suyos.reduce((acc, p) => acc + p.monto, 0);
        const cuadra = !juzgar || Math.abs(suma - d.monto) < 0.005;
        const estaAbierto = abierto === d.metodoPago;
        const desplegable = suyos.length > 0;
        return (
          <div key={d.metodoPago} className="border-b border-beige-200 last:border-b-0">
            <button
              type="button"
              disabled={!desplegable}
              aria-expanded={estaAbierto}
              onClick={() => setAbierto(estaAbierto ? null : d.metodoPago)}
              className="flex w-full items-center justify-between gap-3 py-2.5 text-left text-sm transition-colors enabled:hover:bg-beige-100 disabled:cursor-default"
            >
              <span className="flex items-center gap-1.5 text-ink-700">
                {desplegable && (
                  <ChevronDown
                    size={14}
                    className={`text-ink-500 transition-transform ${estaAbierto ? "rotate-180" : ""}`}
                  />
                )}
                {d.metodoPago}
                {desplegable && (
                  <span className="text-xs text-ink-500">
                    · {suyos.length} {suyos.length === 1 ? "pago" : "pagos"}
                  </span>
                )}
                {!cuadra && (
                  <span className="flex items-center gap-1 text-xs font-medium text-warning-500">
                    <AlertTriangle size={12} /> No cuadra
                  </span>
                )}
              </span>
              <span
                className={`font-medium tabular-nums ${tipo === "ajuste" ? "text-danger-500" : "text-ink-900"}`}
              >
                {formatMoneda(d.monto)}
              </span>
            </button>
            {!cuadra && (
              <p className="pb-2 text-xs text-warning-500">
                {suyos.length === 0
                  ? `No hay pagos de ${d.metodoPago} en el detalle, aunque el total es ${formatMoneda(d.monto)}.`
                  : `Los pagos suman ${formatMoneda(suma)} y el total de ${d.metodoPago} es ${formatMoneda(d.monto)}.`}{" "}
                {contexto === "pendiente"
                  ? "Revísalo antes de hacer el corte."
                  : "Este corte se registró con ese total; el detalle se arma con los pagos ligados a él y no coincide."}
              </p>
            )}
            <Expandable open={estaAbierto}>
              {estaAbierto && (
                <div className="mb-2 rounded-xl bg-beige-100/60 px-2">
                  <PagosDelCorte pagos={suyos} reinicio={`${reinicio}-${tipo}-${d.metodoPago}`} />
                </div>
              )}
            </Expandable>
          </div>
        );
      })}
    </div>
  );
}
