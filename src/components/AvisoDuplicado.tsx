import { AlertTriangle } from "lucide-react";
import type { CitaRow } from "@shared/types";

/**
 * Aviso de posible duplicado (2026-12-01). No bloquea: pide confirmar con una casilla que no es la
 * misma cita, porque hay casos legítimos (dos servicios el mismo día).
 */
export function AvisoCitaDuplicada({
  titulo,
  citas,
  confirmado,
  onConfirmar,
  textoCasilla,
}: {
  titulo: string;
  citas: CitaRow[];
  confirmado: boolean;
  onConfirmar: (v: boolean) => void;
  textoCasilla: string;
}) {
  if (citas.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-warning-500/10 p-3 text-sm">
      <p className="flex items-start gap-2 font-medium text-ink-900">
        <AlertTriangle size={16} className="mt-0.5 shrink-0 text-warning-500" />
        {titulo}
      </p>
      <ul className="ml-6 flex flex-col gap-0.5 text-xs text-ink-700">
        {citas.map((c) => (
          <li key={c.id}>
            {c.hora} · {c.servicioNombre ?? "Sin servicio"}
            {c.servicioRealizadoId ? " · ya cerrada" : ""}
          </li>
        ))}
      </ul>
      <label className="ml-6 flex items-center gap-2 text-xs text-ink-700">
        <input
          type="checkbox"
          checked={confirmado}
          onChange={(e) => onConfirmar(e.target.checked)}
        />
        {textoCasilla}
      </label>
    </div>
  );
}
