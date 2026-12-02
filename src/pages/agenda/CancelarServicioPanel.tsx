import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AlertaError } from "@/components/ui/alerta-error";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import { formatMoneda } from "@/lib/format";
import { mensajeDeError } from "@/lib/errores";
import { invalidarDinero } from "@/pages/agenda/PagosDeCita";
import { invalidarTratamientos } from "@/components/ficha/FotosTratamiento";

const MOTIVOS = ["Cita duplicada", "Error al capturar", "Otro"] as const;

/**
 * CIT-C1: cancela un servicio ya cerrado (spec .notes/spec-cancelar-servicio-cerrado-2026-12-01.md).
 * Decisiones del dueño (2026-12-01): sus pagos vigentes se cancelan en el mismo paso (se listan
 * aquí), la usuaria elige cada vez si los productos regresan al stock, y las notas y fotos del
 * tratamiento se borran. Pide motivo y PIN; el servicio nunca se borra.
 */
export function CancelarServicioPanel({
  citaId,
  servicioRealizadoId,
  onCerrar,
  onHecho,
}: {
  citaId: string;
  servicioRealizadoId: string;
  onCerrar: () => void;
  onHecho: () => void;
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [chip, setChip] = useState<(typeof MOTIVOS)[number] | null>(null);
  const [otro, setOtro] = useState("");
  const [devolver, setDevolver] = useState<boolean | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);

  const { data: cuenta } = useQuery({
    queryKey: ["estadoCuentaCita", citaId],
    queryFn: () => window.api.cobros.estadoCuentaCita(citaId),
  });
  const { data: detalle } = useQuery({
    queryKey: ["detalleServicio", servicioRealizadoId],
    queryFn: () => window.api.serviciosRealizados.obtenerDetalle(servicioRealizadoId),
  });
  const { data: fotos = [], isSuccess: fotosListas } = useQuery({
    queryKey: ["fotosServicio", servicioRealizadoId],
    queryFn: () => window.api.fichas.fotosServicio(servicioRealizadoId),
  });

  const vigentes = (cuenta?.pagos ?? []).filter((p) => p.estatus === "cobrado");
  const totalVigente = vigentes.reduce((acc, p) => acc + p.monto, 0);
  const cortados = vigentes.some((p) => p.enCorte);
  const hayProductos = !!detalle && detalle.productosConsumidos.length + detalle.productosVendidos.length > 0;
  const hayNotas = !!detalle?.observaciones?.trim();
  const motivo = chip === "Otro" ? otro.trim() : (chip ?? "");
  // CSC-B2: no se habilita hasta saber si hay fotos (el aviso de borrado debe verse antes).
  const listo = !!cuenta && !!detalle && fotosListas && motivo.length >= 3 && (!hayProductos || devolver !== null) && pin.length >= 4;

  const cancelar = useMutation({
    mutationFn: () =>
      window.api.serviciosRealizados.cancelar({
        servicioRealizadoId,
        motivo,
        devolverInventario: hayProductos ? devolver === true : undefined,
        pagosEsperados: vigentes.map((p) => p.id),
        pin,
      }),
    onSuccess: (r) => {
      invalidarDinero(queryClient);
      invalidarTratamientos(queryClient);
      for (const key of ["inventarioResumen", "movimientos", "lotesPorProducto", "mantenimientosNoProgramados"]) {
        queryClient.invalidateQueries({ queryKey: [key] });
      }
      // CSC-M1: si alguna foto no se pudo quitar del disco, la usuaria se entera.
      if (r.fotosNoBorradas > 0) {
        toast.error(
          `Servicio cancelado, pero ${r.fotosNoBorradas} ${r.fotosNoBorradas === 1 ? "foto no se pudo" : "fotos no se pudieron"} borrar de la carpeta de datos. Quedó anotado en la bitácora.`,
        );
      } else toast.success("Servicio cancelado.");
      onHecho();
    },
    onError: (e) => setError(mensajeDeError(e, "No se pudo cancelar el servicio.")),
  });

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-danger-500/40 p-3">
      <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-500">
        <XCircle size={14} /> Cancelar servicio
      </h3>
      <p className="text-xs text-ink-500">
        El servicio no se borra: queda cancelado como registro, la cita pasa a cancelada y deja de contar como
        venta y como saldo.
      </p>

      <div className="rounded-xl bg-beige-100 p-3 text-sm">
        {!cuenta ? (
          <p className="text-ink-500">Cargando pagos…</p>
        ) : vigentes.length === 0 ? (
          <p className="text-ink-700">No tiene pagos vigentes.</p>
        ) : (
          <>
            <p className="mb-1.5 text-ink-700">
              Se cancelan {vigentes.length === 1 ? "este pago" : `estos ${vigentes.length} pagos`} (
              <span className="metric-value">{formatMoneda(totalVigente)}</span>):
            </p>
            <ul className="flex flex-col gap-1 text-xs text-ink-700">
              {vigentes.map((p) => (
                <li key={p.id} className="flex justify-between gap-2">
                  <span>
                    {p.concepto === "anticipo" ? "Anticipo" : "Pago"} · {p.metodoPago} · {p.fecha}
                    {p.enCorte && <span className="text-ink-500"> · ya cortado: saldrá como ajuste</span>}
                  </span>
                  <span className="metric-value">{formatMoneda(p.monto)}</span>
                </li>
              ))}
            </ul>
            {cortados && (
              <p className="mt-2 text-xs text-ink-500">
                Algunos ya entraron en un corte: el próximo corte los mostrará como ajuste negativo.
              </p>
            )}
          </>
        )}
      </div>

      {hayProductos && (
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium text-ink-500">¿Los productos de este servicio regresan al inventario?</span>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Inventario">
            {(
              [
                [true, "Sí, regresan al stock"],
                [false, "No, sí se usaron"],
              ] as const
            ).map(([valor, etiqueta]) => (
              <button
                key={String(valor)}
                type="button"
                role="radio"
                aria-checked={devolver === valor}
                onClick={() => setDevolver(valor)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs",
                  devolver === valor
                    ? "border-jacaranda-500 bg-jacaranda-50 font-medium text-jacaranda-700"
                    : "border-beige-300 bg-beige-50 text-ink-700 hover:bg-beige-100",
                )}
              >
                {etiqueta}
              </button>
            ))}
          </div>
        </div>
      )}

      {(hayNotas || fotos.length > 0) && (
        <p className="rounded-xl border border-warning-500/40 bg-warning-500/10 p-2.5 text-xs text-ink-700">
          Este servicio tiene {hayNotas ? "notas del tratamiento" : ""}
          {hayNotas && fotos.length > 0 ? " y " : ""}
          {fotos.length > 0 ? `${fotos.length} ${fotos.length === 1 ? "foto" : "fotos"}` : ""}. Se borrarán al
          cancelar. Si pertenecen al servicio correcto (por ejemplo, en una cita duplicada), súbelas primero a
          ese servicio.
        </p>
      )}

      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium text-ink-500">Motivo</span>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Motivo de la cancelación">
          {MOTIVOS.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setChip(chip === m ? null : m)}
              aria-pressed={chip === m}
              className={cn(
                "rounded-full border px-3 py-1 text-xs",
                chip === m
                  ? "border-jacaranda-500 bg-jacaranda-50 font-medium text-jacaranda-700"
                  : "border-beige-300 bg-beige-50 text-ink-700 hover:bg-beige-100",
              )}
            >
              {m}
            </button>
          ))}
        </div>
        {chip === "Otro" && (
          <Input
            value={otro}
            maxLength={120}
            onChange={(e) => setOtro(e.target.value)}
            placeholder="Motivo (sin nombres ni datos de salud)"
          />
        )}
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-ink-500">PIN de acceso</label>
        <Input
          type="password"
          inputMode="numeric"
          placeholder="PIN de acceso"
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
        />
      </div>
      {error && <AlertaError mensaje={error} />}
      <div className="flex justify-end gap-2">
        <Button variant="secondary" size="sm" onClick={onCerrar}>
          Volver
        </Button>
        <Button size="sm" variant="danger" disabled={!listo || cancelar.isPending} onClick={() => cancelar.mutate()}>
          Cancelar servicio
        </Button>
      </div>
    </div>
  );
}
