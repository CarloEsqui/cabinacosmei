import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, CheckCircle2, Receipt, Wallet, CalendarClock, CalendarDays, Users, AlertTriangle } from "lucide-react";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { StatChip } from "@/components/ui/stat-chip";
import { EmptyState } from "@/components/ui/empty-state";
import { IlustracionDocumento } from "@/components/ui/ilustraciones";
import { useToast } from "@/components/ui/toast";
import { formatFechaHora, formatFecha, formatMoneda } from "@/lib/format";
import { mensajeDeError } from "@/lib/errores";
import { inicioDeSemanaIso, inicioDeMesIso } from "@shared/fechas";
import { TalloMinimal } from "@/components/ui/decoracion";
import { Modal } from "@/components/ui/modal";
import { Paginador, POR_PAGINA, usePaginacion } from "@/components/ui/paginador";
import { PagosDelCorte } from "@/components/corte/PagosDelCorte";
import { DesglosePorMetodo } from "@/components/corte/DesglosePorMetodo";
import { posiblesPagosDuplicados } from "@shared/duplicados";
import type { CorteRow } from "@shared/types";

/** Aviso antes de cortar (2026-12-01): pagos que parecen repetidos, para revisarlos a tiempo. */
function AvisoRepetidos({ cantidad }: { cantidad: number }) {
  if (cantidad === 0) return null;
  return (
    <p className="flex items-start gap-2 rounded-xl bg-warning-500/10 p-3 text-xs text-ink-700">
      <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warning-500" />
      <span>
        {cantidad} pagos parecen repetidos: misma clienta, mismo día, mismo método y mismo monto. Están marcados con
        "¿Repetido?" en la lista. Si alguno sobra, cancélalo desde su cita o su venta. Si son correctos, no
        tienes que hacer nada.
      </span>
    </p>
  );
}

export function CortePage() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [confirmando, setConfirmando] = useState(false);
  const [corteAbierto, setCorteAbierto] = useState<CorteRow | null>(null);

  const { data: resumen, isFetching: resumenRefrescando } = useQuery({
    queryKey: ["corteResumenPendiente"],
    queryFn: () => window.api.corte.resumenPendiente(),
  });
  // Prefijo "corteResumenPendiente": todo lo que ya refresca el corte (cobros, cancelaciones,
  // ventas) refresca también este detalle.
  const {
    data: pagosPendientes = [],
    isSuccess: detalleCargado,
    isFetching: detalleRefrescando,
  } = useQuery({
    queryKey: ["corteResumenPendiente", "detalle"],
    queryFn: () => window.api.corte.detallePendiente(),
  });
  // DDP-B5: solo se compara total contra detalle cuando los dos están al día.
  const detalleListo = detalleCargado && !detalleRefrescando && !resumenRefrescando;
  const { data: historial = [] } = useQuery({
    queryKey: ["corteHistorial"],
    queryFn: () => window.api.corte.historial(),
  });
  const paginacionHistorial = usePaginacion(historial, "corteHistorial");
  const repetidosPendientes = useMemo(() => posiblesPagosDuplicados(pagosPendientes).size, [pagosPendientes]);

  const inicioSemana = useMemo(() => inicioDeSemanaIso(), []);
  const inicioMes = useMemo(() => inicioDeMesIso(), []);

  const { data: resumenSemana } = useQuery({
    queryKey: ["corteResumenSemana", inicioSemana],
    queryFn: () => window.api.corte.resumenDesde(inicioSemana),
  });
  const { data: resumenMes } = useQuery({
    queryKey: ["corteResumenMes", inicioMes],
    queryFn: () => window.api.corte.resumenDesde(inicioMes),
  });

  const registrar = useMutation({
    mutationFn: () => window.api.corte.registrar(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["corteResumenPendiente"] });
      queryClient.invalidateQueries({ queryKey: ["corteHistorial"] });
      queryClient.invalidateQueries({ queryKey: ["corteResumenSemana"] });
      queryClient.invalidateQueries({ queryKey: ["corteResumenMes"] });
      setConfirmando(false);
    },
    onError: (e) => toast.error(mensajeDeError(e)),
  });

  const hayPendiente = !!resumen && (resumen.cantidadPagos > 0 || resumen.cantidadAjustes > 0);

  return (
    <div className="relative isolate flex h-full flex-col overflow-y-auto">
      {/* Decoración de sección (§10): tallo mínimo pegado al borde derecho. Casi un remate
          tipográfico: es la página con más cifras, así que aquí la decoración solo rompe el borde. */}
      <TalloMinimal
        className="pointer-events-none absolute right-0 top-28 -z-10 hidden select-none lg:block"
        width={96}
        opacity={0.5}
      />
      <PageHeader title="Corte de caja" subtitle="Cobranza pendiente de cortar, por método de pago" />

      {/* Franja de stats: estado de la caja de un vistazo (datos ya cargados, §4). */}
      {resumen && (
        <div className="grid grid-cols-1 gap-3 px-8 pt-6 sm:grid-cols-3">
          <StatChip icon={Wallet} valor={formatMoneda(resumen.total)} label="Pendiente de cortar" />
          <StatChip
            icon={Receipt}
            valor={resumen.cantidadPagos + resumen.cantidadAjustes}
            label={resumen.cantidadAjustes > 0 ? "Pagos y ajustes por cortar" : "Pagos por cortar"}
          />
          <StatChip
            icon={CalendarClock}
            valor={resumen.desdeFecha ? formatFecha(resumen.desdeFecha) : "Sin cortes aún"}
            label="Último corte"
          />
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 p-8 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle icon={Lock}>
              {resumen?.desdeFecha
                ? `Desde el último corte (${formatFecha(resumen.desdeFecha)})`
                : "Desde siempre (aún no hay cortes)"}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {!hayPendiente ? (
              <EmptyState
                ilustracion={IlustracionDocumento}
                mensaje="Todo cortado"
                submensaje="No hay pagos pendientes de cortar en este momento."
              />
            ) : (
              <>
                {/* 2026-12-01: cada método se despliega y muestra qué pagos lo forman. */}
                <DesglosePorMetodo
                  titulo="Cobros"
                  filas={resumen!.desglosePorMetodo}
                  pagos={pagosPendientes}
                  tipo="cobro"
                  reinicio="pendiente"
                  detalleListo={detalleListo}
                  contexto="pendiente"
                />
                {/* Cobro v2: pagos que ya se habían cortado y se cancelaron después (BR-006). */}
                <DesglosePorMetodo
                  titulo="Ajustes por cancelaciones"
                  filas={resumen!.ajustesPorMetodo}
                  pagos={pagosPendientes}
                  tipo="ajuste"
                  reinicio="pendiente"
                  detalleListo={detalleListo}
                  contexto="pendiente"
                />
                <div className="flex items-baseline justify-between border-t border-beige-300 pt-3">
                  <span className="text-sm font-semibold text-ink-900">
                    {resumen!.cantidadAjustes > 0 ? "Total neto" : "Total"}{" "}
                    <span className="font-normal text-ink-500">
                      ({resumen!.cantidadPagos} pagos
                      {resumen!.cantidadAjustes > 0 ? `, ${resumen!.cantidadAjustes} ajustes` : ""})
                    </span>
                  </span>
                  <span className="metric-value text-xl text-ink-900">{formatMoneda(resumen!.total)}</span>
                </div>

                <AvisoRepetidos cantidad={repetidosPendientes} />

                {!confirmando ? (
                  <Button className="self-end" onClick={() => setConfirmando(true)}>
                    <Lock size={16} /> Hacer corte
                  </Button>
                ) : (
                  <div className="rounded-xl bg-beige-100 p-3">
                    <p className="mb-2 text-sm text-ink-700">
                      ¿Confirmas el corte por {formatMoneda(resumen!.total)}? Esta acción queda registrada en el
                      historial.
                    </p>
                    <div className="flex gap-2">
                      <Button size="sm" disabled={registrar.isPending} onClick={() => registrar.mutate()}>
                        <CheckCircle2 size={16} /> Confirmar corte
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => setConfirmando(false)}>
                        Cancelar
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
            {/* Gate del cobro, condición 14: un anticipo de una cita cancelada y nunca resuelta no
                se vuelve dinero invisible. Informativo: ya se contó en el corte del día que entró. */}
            {resumen && resumen.anticiposSinAplicar.cantidad > 0 && (
              <p className="rounded-xl bg-beige-100 p-3 text-xs text-ink-500">
                Hay {resumen.anticiposSinAplicar.cantidad}{" "}
                {resumen.anticiposSinAplicar.cantidad === 1 ? "anticipo" : "anticipos"} por{" "}
                {formatMoneda(resumen.anticiposSinAplicar.total)} de citas que aún no se cierran. Ya se cuentan en
                el corte del día en que entraron; se aplican solos al cerrar la cita.
              </p>
            )}
            {hayPendiente && pagosPendientes.length > 0 && (
              <div className="flex flex-col gap-1 border-t border-beige-300 pt-4">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-500">
                  <Users size={14} /> Quién pagó
                </h3>
                <PagosDelCorte pagos={pagosPendientes} reinicio="pendiente" />
              </div>
            )}
          </CardContent>
        </Card>

        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle icon={CalendarClock}>Esta semana</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="metric-value text-2xl text-ink-900">{formatMoneda(resumenSemana?.total)}</p>
              <p className="text-xs text-ink-500">{resumenSemana?.cantidadCortes ?? 0} cortes</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle icon={CalendarDays}>Este mes</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="metric-value text-2xl text-ink-900">{formatMoneda(resumenMes?.total)}</p>
              <p className="text-xs text-ink-500">{resumenMes?.cantidadCortes ?? 0} cortes</p>
            </CardContent>
          </Card>
        </div>
      </div>

      <div className="px-8 pb-8">
        <Card className="overflow-x-auto">
          <CardHeader>
            <CardTitle icon={Receipt}>Historial de cortes</CardTitle>
          </CardHeader>
          <table className="tabla-bellora mt-3">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Desglose</th>
                <th className="num">Total</th>
                <th className="num">
                  <span className="sr-only">Detalle</span>
                </th>
              </tr>
            </thead>
            <tbody className="aparecer-suave">
              {paginacionHistorial.visibles.map((c) => (
                <tr key={c.id} className="cursor-pointer" onClick={() => setCorteAbierto(c)}>
                  <td>{formatFechaHora(c.fecha, c.hora)}</td>
                  <td className="text-ink-500">
                    {c.desglosePorMetodo.map((d) => `${d.metodoPago}: ${formatMoneda(d.monto)}`).join(" · ")}
                    {c.ajustesPorMetodo.length > 0 && (
                      <span className="text-danger-500">
                        {" · Ajustes: "}
                        {c.ajustesPorMetodo.map((d) => `${d.metodoPago} ${formatMoneda(d.monto)}`).join(" · ")}
                      </span>
                    )}
                  </td>
                  <td className="num font-medium text-ink-900">{formatMoneda(c.total)}</td>
                  <td className="num">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={(e) => {
                        e.stopPropagation();
                        setCorteAbierto(c);
                      }}
                    >
                      <Users size={14} /> Ver pagos
                    </Button>
                  </td>
                </tr>
              ))}
              {historial.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-6">
                    <EmptyState
                      ilustracion={IlustracionDocumento}
                      mensaje="Aún no se ha registrado ningún corte."
                      submensaje="Cuando hagas tu primer corte aparecerá aquí el registro."
                    />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          {historial.length > 0 && historial.length <= POR_PAGINA && (
            <div className="border-t border-beige-200 px-4 py-2.5 text-xs text-ink-500">
              Mostrando {historial.length} {historial.length === 1 ? "corte" : "cortes"}
            </div>
          )}
        </Card>
        {historial.length > POR_PAGINA && (
          <Paginador {...paginacionHistorial} sustantivo={["corte", "cortes"]} onCambiar={paginacionHistorial.irA} />
        )}
      </div>

      {corteAbierto && <DetalleCorteModal corte={corteAbierto} onClose={() => setCorteAbierto(null)} />}
    </div>
  );
}

/** Un corte del historial: su desglose por método y de quién fue cada pago. */
function DetalleCorteModal({ corte, onClose }: { corte: CorteRow; onClose: () => void }) {
  const { data: pagos, isLoading, isError, isSuccess } = useQuery({
    queryKey: ["corteHistorial", corte.id, "detalle"],
    queryFn: () => window.api.corte.detalle(corte.id),
  });
  const repetidos = useMemo(() => posiblesPagosDuplicados(pagos ?? []).size, [pagos]);
  return (
    <Modal open onClose={onClose} title={`Corte del ${formatFechaHora(corte.fecha, corte.hora)}`}>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-3">
          <DesglosePorMetodo
            titulo="Cobros"
            filas={corte.desglosePorMetodo}
            pagos={pagos ?? []}
            tipo="cobro"
            reinicio={corte.id}
            detalleListo={isSuccess}
            contexto="historial"
          />
          <DesglosePorMetodo
            titulo="Ajustes por cancelaciones"
            filas={corte.ajustesPorMetodo}
            pagos={pagos ?? []}
            tipo="ajuste"
            reinicio={corte.id}
            detalleListo={isSuccess}
            contexto="historial"
          />
          <div className="flex items-baseline justify-between border-t border-beige-300 pt-3">
            <span className="text-sm font-semibold text-ink-900">{corte.totalAjustes < 0 ? "Total neto" : "Total"}</span>
            <span className="metric-value text-xl text-ink-900">{formatMoneda(corte.total)}</span>
          </div>
        </div>
        <AvisoRepetidos cantidad={repetidos} />
        <div className="flex flex-col gap-1">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-ink-500">
            <Users size={14} /> Quién pagó
          </h3>
          {isLoading ? (
            <p className="text-sm text-ink-500">Cargando…</p>
          ) : isError ? (
            <p className="rounded-xl bg-beige-100 p-3 text-sm text-danger-500">
              No se pudo cargar el detalle de este corte. Cierra y vuelve a abrirlo.
            </p>
          ) : pagos && pagos.length > 0 ? (
            <PagosDelCorte pagos={pagos} reinicio={corte.id} />
          ) : (
            <p className="rounded-xl bg-beige-100 p-3 text-sm text-ink-500">
              Este corte no tiene pagos registrados en detalle; solo se conserva su total por método.
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}
