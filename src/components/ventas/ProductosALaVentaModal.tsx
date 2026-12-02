import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Paginador, POR_PAGINA, usePaginacion } from "@/components/ui/paginador";
import { useToast } from "@/components/ui/toast";
import { formatMoneda } from "@/lib/format";
import { mensajeDeError } from "@/lib/errores";
import type { Producto } from "@shared/types";

/** Sirve con la lista de Inventario (trae el tipo) y con la de productos del cierre (no lo trae). */
type ProductoElegible = Producto & { tipoProductoNombre?: string | null };

function normalizar(t: string): string {
  return t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/**
 * 0009 (2026-12-01): elegir de una vez qué productos se venden. Cada casilla se guarda al momento;
 * lo no marcado es de uso en cabina y no aparece en Ventas ni en "Productos vendidos" del cierre.
 */
export function ProductosALaVentaModal({
  open,
  onClose,
  productos,
}: {
  open: boolean;
  onClose: () => void;
  productos: ProductoElegible[];
}) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [busqueda, setBusqueda] = useState("");
  const termino = normalizar(busqueda.trim());
  const activos = productos
    .filter((p) => p.activo)
    .filter((p) => !termino || normalizar(`${p.nombre} ${p.sku ?? ""} ${p.linea ?? ""}`).includes(termino))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
  const marcados = productos.filter((p) => p.activo && p.seVendeMostrador).length;
  const paginacion = usePaginacion(activos, termino);

  const cambiar = useMutation({
    mutationFn: ({ id, seVende }: { id: string; seVende: boolean }) => window.api.productos.setVentaMostrador(id, seVende),
    onSuccess: () => {
      for (const key of ["inventarioResumen", "productos"]) queryClient.invalidateQueries({ queryKey: [key] });
    },
    onError: (e) => toast.error(mensajeDeError(e)),
  });

  return (
    <Modal open={open} onClose={onClose} title="Productos a la venta">
      <div className="flex flex-col gap-3">
        <p className="text-sm text-ink-500">
          Marca los productos que vendes a tus clientas. Los que dejes sin marcar son de uso en cabina: no aparecen en
          Ventas ni al cerrar una cita como venta. Cada cambio se guarda al momento.
        </p>
        <div className="relative">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
          <Input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar producto"
            aria-label="Buscar producto"
            className="pl-9"
          />
        </div>
        <p className="text-xs text-ink-500">
          {marcados} {marcados === 1 ? "producto a la venta" : "productos a la venta"}
        </p>
        <ul className="flex flex-col divide-y divide-beige-200 rounded-xl border border-beige-300">
          {paginacion.visibles.map((p) => (
            <li key={p.id}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 transition-colors hover:bg-beige-100">
                <input
                  type="checkbox"
                  checked={p.seVendeMostrador}
                  disabled={cambiar.isPending && cambiar.variables?.id === p.id}
                  onChange={(e) => cambiar.mutate({ id: p.id, seVende: e.target.checked })}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-ink-900">{p.nombre}</span>
                  <span className="block truncate text-xs text-ink-500">
                    {[p.tipoProductoNombre, p.presentacion].filter(Boolean).join(" · ") || "Sin tipo"}
                  </span>
                </span>
                {p.seVendeMostrador ? (
                  <Badge variant="neutral">A la venta</Badge>
                ) : (
                  <span className="text-xs text-ink-400">Uso en cabina</span>
                )}
                <span className="metric-value w-20 shrink-0 text-right text-sm text-ink-900">
                  {(p.precioVenta ?? 0) > 0 ? formatMoneda(p.precioVenta) : "—"}
                </span>
              </label>
            </li>
          ))}
          {activos.length === 0 && <li className="px-3 py-6 text-center text-sm text-ink-500">Ningún producto coincide.</li>}
        </ul>
        {activos.length > POR_PAGINA && (
          <Paginador {...paginacion} sustantivo={["producto", "productos"]} onCambiar={paginacion.irA} />
        )}
      </div>
    </Modal>
  );
}
