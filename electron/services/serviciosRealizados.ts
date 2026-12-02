import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { and, eq, inArray, like, sql } from "drizzle-orm";
import { getDb } from "../db";
import { serviciosRealizados, citas, clientes, serviciosCatalogo, productos, salidasInventario, archivos } from "../db/schema";
import { crearCarpetaServicio, rutaDentroDe } from "./folders";
import { asegurarCarpetaCliente } from "./clientes";
import { borrarArchivosFisicos, eliminarFilasArchivosEnTx, tieneComprobante } from "./archivos";
import { cancelarSalidaEnTx, registrarSalidaEnTx, verificarStockSuficiente } from "./inventario";
import { verificarPin } from "./auth";
import { obtenerConfig } from "./config";
import {
  TOLERANCIA,
  aplicarAnticiposEnTx,
  aplicarDescuentoEnTx,
  cancelarPagoEnTx,
  descuentosVigentes,
  pagosVigentesDeServicio,
  anticiposSinAplicar,
  cobradoPorServicio,
  pagosCobradosDeServicio,
  recalcularEstatusEnTx,
  redondearDinero,
  registrarPagosEnTx,
  saldoServicio,
  sumaLineas,
  totalTicket,
} from "./cobros";
import { registrarAccion } from "./bitacora";
import { sumarDiasIso, fechaLocalIso } from "../../shared/fechas";
import type { CancelarServicioInput, CierreCitaInput } from "../../shared/schemas";
import { requiereEvidencia } from "../../shared/schemas";
import { calcularDescuento, validarDescuento } from "../../shared/descuentos";
import type { ServicioRealizado, DetalleServicioRealizado } from "../../shared/types";

/**
 * Convierte la cantidad capturada de un insumo consumido a PIEZAS (la unidad en la que vive el
 * stock), según el modo de consumo del producto:
 *  - modo "pieza": la cantidad ya viene en piezas, se devuelve igual.
 *  - modo "contenido": la cantidad viene en ml/g; se divide entre el contenido de la pieza para
 *    obtener la fracción de pieza a descontar (usar 5 ml de un bote de 60 ml = 5/60 de pieza).
 * Valida que un producto en modo "contenido" tenga un contenido > 0 configurado.
 */
function aPiezas(db: ReturnType<typeof getDb>, productoId: string, cantidad: number): number {
  const prod = db.select().from(productos).where(eq(productos.id, productoId)).get();
  if (prod?.modoConsumo === "contenido") {
    const contenido = prod.contenidoCantidad;
    if (!contenido || contenido <= 0) {
      throw new Error(
        `El producto "${prod.nombre}" se descuenta por contenido pero no tiene un contenido válido definido. Corrige su presentación en Configuración > Productos.`,
      );
    }
    return cantidad / contenido;
  }
  return cantidad;
}

function generarCodigoServicio(): string {
  const db = getDb();
  const existentes = db
    .select({ codigo: serviciosRealizados.codigoServicio })
    .from(serviciosRealizados)
    .where(like(serviciosRealizados.codigoServicio, "SRV-%"))
    .all();
  let maxN = 0;
  for (const { codigo } of existentes) {
    const match = codigo.match(/-(\d+)$/);
    if (match) maxN = Math.max(maxN, Number(match[1]));
  }
  return `SRV-${String(maxN + 1).padStart(4, "0")}`;
}

async function mapear(fila: typeof serviciosRealizados.$inferSelect): Promise<ServicioRealizado> {
  const db = getDb();
  const cliente = db.select().from(clientes).where(eq(clientes.id, fila.clienteId)).get();
  const servicio = db
    .select()
    .from(serviciosCatalogo)
    .where(eq(serviciosCatalogo.id, fila.servicioCatalogoId))
    .get();
  const comprobante = await tieneComprobante(fila.id);

  return {
    id: fila.id,
    codigoServicio: fila.codigoServicio,
    clienteId: fila.clienteId,
    clienteNombre: cliente?.nombreCompleto ?? "",
    servicioCatalogoId: fila.servicioCatalogoId,
    servicioNombre: servicio?.nombre ?? null,
    citaId: fila.citaId,
    fecha: fila.fecha,
    precio: fila.precio,
    estatusPago: fila.estatusPago,
    estatus: fila.estatus,
    carpetaPath: fila.carpetaPath,
    proximaCitaSugerida: fila.proximaCitaSugerida,
    tieneComprobante: comprobante,
  };
}

/**
 * Abre (o recupera, si ya existía) el borrador de servicio realizado ligado a una cita.
 * Crea su carpeta local de inmediato para poder subir el comprobante antes de confirmar el cierre.
 */
export async function abrirCierre(citaId: string): Promise<ServicioRealizado> {
  const db = getDb();

  const existente = db
    .select()
    .from(serviciosRealizados)
    .where(eq(serviciosRealizados.citaId, citaId))
    .get();
  // CIT-C1 (FR-008): un servicio cancelado no se reabre ni se vuelve a cerrar.
  if (existente?.estatus === "cancelado") throw new Error("El servicio de esta cita se canceló; agenda una cita nueva.");
  if (existente) return mapear(existente);

  const cita = db.select().from(citas).where(eq(citas.id, citaId)).get();
  if (!cita) throw new Error("La cita no existe.");
  if (!cita.servicioCatalogoId) throw new Error("La cita no tiene un servicio asignado.");

  const cliente = db.select().from(clientes).where(eq(clientes.id, cita.clienteId)).get();
  if (!cliente) throw new Error("La clienta de esta cita no existe.");

  const servicioCat = db
    .select()
    .from(serviciosCatalogo)
    .where(eq(serviciosCatalogo.id, cita.servicioCatalogoId))
    .get();
  if (!servicioCat) throw new Error("El servicio del catálogo no existe.");

  // Se usa la fecha programada de la cita (no "hoy"), para que un cierre tardío o retroactivo
  // calcule bien la próxima fecha de mantenimiento sugerida.
  const fecha = cita.fecha;
  const codigoServicio = generarCodigoServicio();
  const carpetaPath = cliente.carpetaPath
    ? crearCarpetaServicio(cliente.carpetaPath, codigoServicio, fecha, servicioCat.nombre)
    : null;

  const id = randomUUID();
  db.insert(serviciosRealizados)
    .values({
      id,
      codigoServicio,
      clienteId: cliente.id,
      servicioCatalogoId: servicioCat.id,
      citaId,
      fecha,
      precio: servicioCat.precioSugerido ?? 0,
      estatusPago: "pendiente",
      estatus: "abierto",
      carpetaPath,
    })
    .run();

  const creado = db.select().from(serviciosRealizados).where(eq(serviciosRealizados.id, id)).get()!;
  return mapear(creado);
}

/**
 * Carpeta del servicio en disco; la crea (y la de la clienta) si falta. Solo cambia `carpeta_path`.
 * El main decide la ruta: el renderer nunca la manda.
 */
export async function asegurarCarpetaServicio(servicioId: string): Promise<string> {
  const db = getDb();
  const s = db.select().from(serviciosRealizados).where(eq(serviciosRealizados.id, servicioId)).get();
  if (!s) throw new Error("El servicio realizado no existe.");
  if (s.carpetaPath && fs.existsSync(s.carpetaPath)) return s.carpetaPath;
  // Comprueba la carpeta del negocio y la de la clienta (COB-M4: rechaza si el disco no está).
  const carpetaCliente = await asegurarCarpetaCliente(s.clienteId);
  if (s.carpetaPath && rutaDentroDe(s.carpetaPath, carpetaCliente)) {
    fs.mkdirSync(s.carpetaPath, { recursive: true });
    return s.carpetaPath;
  }
  const cat = db
    .select({ nombre: serviciosCatalogo.nombre })
    .from(serviciosCatalogo)
    .where(eq(serviciosCatalogo.id, s.servicioCatalogoId))
    .get();
  const ruta = crearCarpetaServicio(carpetaCliente, s.codigoServicio, s.fecha, cat?.nombre ?? "Servicio");
  db.update(serviciosRealizados).set({ carpetaPath: ruta }).where(eq(serviciosRealizados.id, servicioId)).run();
  return ruta;
}

export async function cerrarCita(input: CierreCitaInput, usuarioId?: string): Promise<ServicioRealizado> {
  const db = getDb();

  const servicio = db
    .select()
    .from(serviciosRealizados)
    .where(eq(serviciosRealizados.id, input.servicioRealizadoId))
    .get();
  if (!servicio) throw new Error("El servicio realizado no existe.");
  if (servicio.estatus === "cerrado") throw new Error("Esta cita ya fue cerrada.");
  if (servicio.estatus !== "abierto") throw new Error("El servicio de esta cita se canceló; no se puede cerrar.");
  const citaId = servicio.citaId;

  // Addendum 2026-11-05 (reemplaza BR-008): el comprobante es evidencia opcional. Efectivo no pide
  // nada; un cobro con otro método y sin comprobante exige la confirmación explícita de la usuaria.
  const sinEvidencia = !(await tieneComprobante(servicio.id)) && requiereEvidencia(input.pagos);
  if (sinEvidencia && !input.sinComprobanteAceptado) {
    throw new Error("Este cobro no es en efectivo y no tiene comprobante. Súbelo o confirma que continúas sin evidencia.");
  }

  // Misma fecha que se guardó al abrir el cierre (la de la cita), para que consumos y el cálculo de
  // "próxima cita sugerida" queden consistentes con cuándo ocurrió el servicio. Los PAGOS no: llevan
  // el día en que se cobra (Decisión D, BR-003; DIN-M1).
  const fecha = servicio.fecha;

  // El stock SIEMPRE se cuenta en piezas. Para un insumo en modo "contenido" el renderer manda la
  // cantidad en ml/g, así que aquí la convertimos a fracción de pieza (cantidad / contenido de la
  // pieza) antes de tocar nada. Los productos modo "pieza" y las ventas van tal cual (en piezas).
  const consumidosEnPiezas = input.productosConsumidos.map((p) => ({
    productoId: p.productoId,
    cantidad: aPiezas(db, p.productoId, p.cantidad),
  }));

  // Pre-chequeo de stock ANTES de abrir la transacción: da un mensaje claro nombrando todos los
  // faltantes de una vez. Aun así el descuento real vive dentro de la transacción de cierre, así
  // que un fallo posterior (o una carrera contra otra salida) revierte todo sin dejar estado sucio.
  // 0009: solo se venden productos marcados "Se vende en mostrador"; los de uso en cabina pueden
  // consumirse en el servicio, pero no venderse (2026-12-01).
  const idsVendidos = [...new Set(input.productosVendidos.map((p) => p.productoId))];
  if (idsVendidos.length > 0) {
    const noALaVenta = db
      .select({ nombre: productos.nombre })
      .from(productos)
      .where(and(inArray(productos.id, idsVendidos), eq(productos.seVendeMostrador, false)))
      .all();
    if (noALaVenta.length > 0) {
      throw new Error(
        `${noALaVenta.map((p) => p.nombre).join(", ")} ${noALaVenta.length === 1 ? "es" : "son"} de uso en cabina. Márcalo como "Se vende en mostrador" para venderlo.`,
      );
    }
  }

  const aDescontar = [...consumidosEnPiezas, ...input.productosVendidos];
  const faltantes = verificarStockSuficiente(aDescontar);
  if (faltantes.length > 0) {
    const detalle = faltantes
      .map((f) => `${f.nombre} (hay ${f.disponible}, se necesitan ${f.solicitado})`)
      .join("; ");
    throw new Error(
      `No hay stock suficiente para cerrar la cita: ${detalle}. Ajusta las cantidades o registra una entrada de inventario primero.`,
    );
  }

  // FR-007 (descuentos): el servicio que realmente se hizo puede ser otro que el de la cita. Solo
  // mientras está abierto (BR-010). La carpeta creada por abrirCierre NO se renombra: las rutas de
  // `archivos` son absolutas (Gate de descuentos, condición 7).
  const servicioCatalogoId = input.servicioCatalogoId ?? servicio.servicioCatalogoId;
  const cambioDeServicio = servicioCatalogoId !== servicio.servicioCatalogoId;
  const servicioCat = db
    .select()
    .from(serviciosCatalogo)
    .where(eq(serviciosCatalogo.id, servicioCatalogoId))
    .get();
  if (cambioDeServicio && !servicioCat) throw new Error("El servicio elegido no existe.");
  // DES-B4: la UI solo ofrece servicios activos; el servidor también lo exige.
  if (cambioDeServicio && !servicioCat!.activo) throw new Error("Ese servicio está desactivado; elige otro.");
  const servicioAnterior = cambioDeServicio
    ? db
        .select({ nombre: serviciosCatalogo.nombre })
        .from(serviciosCatalogo)
        .where(eq(serviciosCatalogo.id, servicio.servicioCatalogoId))
        .get()
    : undefined;

  let proximaCitaSugerida: string | null = null;
  if (servicioCat?.periodicidadMantenimientoDias) {
    proximaCitaSugerida = sumarDiasIso(fecha, servicioCat.periodicidadMantenimientoDias);
  }

  // Config y fecha de hoy para elegir lotes en las salidas: se calculan FUERA de la transacción
  // porque obtenerConfig() es async y las transacciones de better-sqlite3 son síncronas (nada async
  // puede correr dentro de una).
  const config = await obtenerConfig();
  const hoy = fechaLocalIso();

  // Total del ticket = servicio + productos vendidos a su precio de venta (FR-002, DIN-A5).
  const totalProductos = redondearDinero(
    input.productosVendidos.reduce((acc, p) => acc + redondearDinero(p.cantidad * p.precioUnitario), 0),
  );
  // Descuentos (spec de descuentos, BR-006): el total que se cobra es NETO. Se validan y calculan
  // aquí con la misma función que la vista previa; dentro de la transacción aplicarDescuentoEnTx
  // los vuelve a calcular sobre la fila ya escrita (mismos números) y los guarda.
  const montoDescuento = { servicio: 0, productos: 0 };
  for (const d of input.descuentos) {
    const base = d.aplicaA === "servicio" ? redondearDinero(input.precio) : totalProductos;
    const error = validarDescuento({ modo: d.modo, valor: d.valor, base });
    if (error) throw new Error(d.aplicaA === "productos" ? `Productos: ${error}` : error);
    montoDescuento[d.aplicaA] = calcularDescuento({ modo: d.modo, valor: d.valor, base });
  }
  const total = totalTicket({
    precio: input.precio,
    totalProductos,
    descuentoServicio: montoDescuento.servicio,
    descuentoProductos: montoDescuento.productos,
  });

  // TODO el cierre en UNA sola transacción: si algo falla a mitad (una salida, registrarPago o
  // cualquier update), better-sqlite3 revierte la transacción completa y el stock NO queda
  // descontado. Antes cada salida abría su propia transacción y el pago iba en otra separada, así
  // que un fallo tras descontar dejaba stock descontado + cita abierta → doble descuento al
  // reintentar. Nada async aquí dentro.
  db.transaction((tx) => {
    // "Ya cerrada" se verifica DENTRO de la transacción (DIN-M2): un doble clic no cierra dos veces.
    const actual = tx
      .select({ estatus: serviciosRealizados.estatus })
      .from(serviciosRealizados)
      .where(eq(serviciosRealizados.id, servicio.id))
      .get();
    if (actual?.estatus === "cerrado") throw new Error("Esta cita ya fue cerrada.");
    if (actual?.estatus !== "abierto") throw new Error("El servicio de esta cita se canceló; no se puede cerrar.");

    for (const p of consumidosEnPiezas) {
      registrarSalidaEnTx(
        tx,
        {
          fecha,
          productoId: p.productoId,
          tipoSalida: "consumo_servicio",
          cantidad: p.cantidad,
          clienteId: servicio.clienteId,
          servicioRealizadoId: servicio.id,
        },
        config.criterioSalidaLotes,
        hoy,
        usuarioId,
      );
    }
    for (const p of input.productosVendidos) {
      registrarSalidaEnTx(
        tx,
        {
          fecha,
          productoId: p.productoId,
          tipoSalida: "venta",
          cantidad: p.cantidad,
          clienteId: servicio.clienteId,
          servicioRealizadoId: servicio.id,
          precioUnitarioVenta: redondearDinero(p.precioUnitario),
        },
        config.criterioSalidaLotes,
        hoy,
        usuarioId,
      );
    }

    // Cobro v2: anticipos ya pagados + N líneas nuevas, sin pasarse del total (BR-002, AC-005).
    const anticipos = citaId ? anticiposSinAplicar(tx, citaId) : 0;
    const porCobrar = redondearDinero(total - anticipos);
    if (porCobrar < -TOLERANCIA) {
      throw new Error(
        `Los anticipos de esta cita ($${anticipos.toFixed(2)}) superan el total ($${total.toFixed(2)}). Cancela el anticipo sobrante antes de cerrar.`,
      );
    }
    if (sumaLineas(input.pagos) > Math.max(0, porCobrar) + TOLERANCIA) {
      throw new Error(`El pago excede lo que se debe ($${Math.max(0, porCobrar).toFixed(2)}).`);
    }
    if (citaId) aplicarAnticiposEnTx(tx, citaId, servicio.id, usuarioId);
    registrarPagosEnTx(
      tx,
      {
        clienteId: servicio.clienteId,
        servicioRealizadoId: servicio.id,
        concepto: "servicio",
        lineas: input.pagos,
        fecha: hoy,
        usuarioId,
      },
      config.metodosPago,
    );

    tx.update(serviciosRealizados)
      .set({
        servicioCatalogoId,
        precio: input.precio,
        totalProductos,
        estatus: "cerrado",
        observaciones: input.observaciones || null,
        proximaCitaSugerida,
        cerradoAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(serviciosRealizados.id, servicio.id))
      .run();

    // Descuentos: cobros.ts es el único escritor (Gate de descuentos, condición 4). Van después de
    // escribir precio y productos (su base) y antes de derivar el estatus.
    for (const d of input.descuentos) aplicarDescuentoEnTx(tx, servicio.id, d, usuarioId);

    // El estatus de pago lo deriva el servidor (FR-003, BR-005); el cliente ya no lo manda.
    const cuenta = recalcularEstatusEnTx(tx, servicio.id);

    if (servicio.citaId) {
      tx.update(citas)
        .set({
          estado: "asistio",
          ...(cambioDeServicio ? { servicioCatalogoId } : {}),
          updatedAt: new Date(),
        })
        .where(eq(citas.id, servicio.citaId))
        .run();
    }

    if (cambioDeServicio) {
      registrarAccion(tx, {
        usuarioId,
        accion: "servicio_cambiado_en_cierre",
        entidadTipo: "servicio_realizado",
        entidadId: servicio.id,
        detalle: `${servicio.codigoServicio} · ${servicioAnterior?.nombre ?? "servicio anterior"} → ${servicioCat?.nombre ?? "servicio nuevo"}`,
      });
    }

    registrarAccion(tx, {
      usuarioId,
      accion: "cita_cerrada",
      entidadTipo: "servicio_realizado",
      entidadId: servicio.id,
      detalle:
        `${servicio.codigoServicio} · total $${total.toFixed(2)} · cobrado $${cuenta.cobrado.toFixed(2)} · ${cuenta.estatusPago}` +
        (anticipos > 0 ? ` (incluye anticipo $${anticipos.toFixed(2)})` : ""),
    });
    if (sinEvidencia) {
      registrarAccion(tx, {
        usuarioId,
        accion: "cobro_sin_comprobante",
        entidadTipo: "servicio_realizado",
        entidadId: servicio.id,
        detalle: `${servicio.codigoServicio} · cierre: cobro sin efectivo y sin comprobante (aceptado).`,
      });
    }
  });

  const actualizado = db
    .select()
    .from(serviciosRealizados)
    .where(eq(serviciosRealizados.id, servicio.id))
    .get()!;
  return mapear(actualizado);
}

/**
 * Expediente de una cita ya cerrada: insumos usados, productos vendidos y estado real de pago.
 * Se usa para expandir el detalle de una cita en la lista, en vez de un "expediente" separado.
 */
export async function obtenerDetalle(servicioRealizadoId: string): Promise<DetalleServicioRealizado | null> {
  const db = getDb();
  const servicio = db
    .select()
    .from(serviciosRealizados)
    .where(eq(serviciosRealizados.id, servicioRealizadoId))
    .get();
  if (!servicio) return null;
  // CIT-C1 (FR-007): en un servicio cancelado también se listan las líneas que regresaron al stock.
  const cancelado = servicio.estatus === "cancelado";
  const estatusLineas = cancelado
    ? inArray(salidasInventario.estatus, ["vigente", "cancelada"])
    : eq(salidasInventario.estatus, "vigente");

  const productosConsumidos = db
    .select({
      productoNombre: productos.nombre,
      cantidad: salidasInventario.cantidad,
      devuelto: sql<boolean>`${salidasInventario.estatus} = 'cancelada'`.mapWith(Boolean),
    })
    .from(salidasInventario)
    .innerJoin(productos, eq(salidasInventario.productoId, productos.id))
    .where(
      and(
        eq(salidasInventario.servicioRealizadoId, servicioRealizadoId),
        estatusLineas,
        eq(salidasInventario.tipoSalida, "consumo_servicio"),
      ),
    )
    .all();

  const productosVendidos = db
    .select({
      productoNombre: productos.nombre,
      cantidad: salidasInventario.cantidad,
      precioUnitario: salidasInventario.precioUnitarioVenta,
      devuelto: sql<boolean>`${salidasInventario.estatus} = 'cancelada'`.mapWith(Boolean),
    })
    .from(salidasInventario)
    .innerJoin(productos, eq(salidasInventario.productoId, productos.id))
    .where(
      and(
        eq(salidasInventario.servicioRealizadoId, servicioRealizadoId),
        estatusLineas,
        eq(salidasInventario.tipoSalida, "venta"),
      ),
    )
    .all();

  const pagosFilas = pagosCobradosDeServicio(db, servicioRealizadoId);

  const totalCobrado = cobradoPorServicio(db, [servicio.id]).get(servicio.id) ?? 0;

  return {
    // `precio` es el BRUTO; el neto va en `total` (Gate de descuentos, condición 6).
    precio: redondearDinero(servicio.precio ?? 0),
    descuentoServicio: servicio.descuentoServicio,
    totalProductos: servicio.totalProductos,
    descuentoProductos: servicio.descuentoProductos,
    total: totalTicket(servicio),
    descuentos: descuentosVigentes(db, servicio.id),
    estatusPago: servicio.estatusPago,
    estatus: servicio.estatus,
    observaciones: servicio.observaciones,
    productosConsumidos,
    productosVendidos,
    pagos: pagosFilas,
    totalCobrado,
    saldoPendiente: saldoServicio(servicio, totalCobrado),
    ...(cancelado
      ? {
          cancelacion: {
            fecha: servicio.canceladoAt ? fechaLocalIso(servicio.canceladoAt) : null,
            motivo: servicio.motivoCancelacion,
            inventarioDevuelto: servicio.inventarioDevuelto,
          },
        }
      : {}),
  };
}

/**
 * Notas del tratamiento después del cierre (ficha clínica, FR-007; Gate de la ficha, condición 9).
 * Solo cambia `observaciones` y `updatedAt`: nada de estatus, precio, productos ni dinero. Las notas
 * NO se versionan (decisión del dueño). La bitácora no guarda el contenido (BR-006).
 */
export async function actualizarObservacionesServicio(
  servicioRealizadoId: string,
  observaciones: string,
  usuarioId?: string,
): Promise<void> {
  const db = getDb();
  const s = db
    .select({ codigo: serviciosRealizados.codigoServicio, estatus: serviciosRealizados.estatus })
    .from(serviciosRealizados)
    .where(eq(serviciosRealizados.id, servicioRealizadoId))
    .get();
  if (!s) throw new Error("El servicio realizado no existe.");
  if (s.estatus !== "cerrado") throw new Error("Las notas del tratamiento se capturan al cerrar la cita.");
  const texto = observaciones.trim();
  db.transaction((tx) => {
    tx.update(serviciosRealizados)
      .set({ observaciones: texto || null, updatedAt: new Date() })
      .where(eq(serviciosRealizados.id, servicioRealizadoId))
      .run();
    registrarAccion(tx, {
      usuarioId,
      accion: "observaciones_servicio_actualizadas",
      entidadTipo: "servicio_realizado",
      entidadId: servicioRealizadoId,
      detalle: `${s.codigo} · notas del tratamiento actualizadas`,
    });
  });
}

// ---------------------------------------------------------------------------
// Cancelar servicio cerrado (CIT-C1; spec .notes/spec-cancelar-servicio-cerrado-2026-12-01.md §21.3,
// Gate .notes/gate-001-cancelar-servicio-cerrado-2026-12-01.md). Espejo de ventasMostrador.cancelarVenta.
// ---------------------------------------------------------------------------

// Mismas categorías que CATEGORIA_FOTO de fichasClinicas.ts; ese módulo no se importa desde aquí
// (Gate de la ficha, condición 13).
const CATEGORIAS_FOTO_SERVICIO = ["foto_antes", "foto_despues"];

// La transacción real de drizzle: además de leer y escribir, borra las filas de fotos.
type TxCancelacion = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

/**
 * Todo dentro de UNA transacción, en el orden del spec (§21.3): primero el servicio (para que el
 * recálculo de cada pago encuentre el documento congelado), luego pagos, inventario, cita, fotos y
 * bitácora. Devuelve las rutas de fotos a borrar del disco DESPUÉS del commit.
 */
export function cancelarServicioCerradoEnTx(
  tx: TxCancelacion,
  input: Omit<CancelarServicioInput, "pin">,
  hoy: string,
  usuarioId?: string,
): string[] {
  const motivo = input.motivo.trim();
  const s = tx.select().from(serviciosRealizados).where(eq(serviciosRealizados.id, input.servicioRealizadoId)).get();
  if (!s) throw new Error("El servicio no existe.");
  if (s.estatus === "cancelado") throw new Error("Este servicio ya estaba cancelado.");
  if (s.estatus !== "cerrado") throw new Error("Este servicio no está cerrado.");

  // FR-002/FR-006 (Decisión 1): se cancelan TODOS los pagos vigentes, y deben ser los mismos que la
  // usuaria vio al confirmar.
  const vigentes = pagosVigentesDeServicio(tx, s.id, s.citaId);
  // Gate, condición 5b: el corte y la reversa solo entienden dinero; otra fuente falla cerrada.
  if (vigentes.some((p) => p.fuente !== "dinero")) {
    throw new Error("Este servicio tiene un pago que no es en dinero; todavía no se puede cancelar desde la app.");
  }
  const esperados = new Set(input.pagosEsperados);
  if (vigentes.length !== esperados.size || vigentes.some((p) => !esperados.has(p.id))) {
    throw new Error("Los pagos de este servicio cambiaron mientras confirmabas; vuelve a abrir la cancelación.");
  }

  // FR-005 (Decisión 2): si hay productos, la usuaria debe haber elegido qué pasa con ellos.
  const salidas = tx
    .select({ id: salidasInventario.id, folio: salidasInventario.folio })
    .from(salidasInventario)
    .where(and(eq(salidasInventario.servicioRealizadoId, s.id), eq(salidasInventario.estatus, "vigente")))
    .all();
  if (salidas.length > 0 && input.devolverInventario === undefined) {
    throw new Error("Elige si los productos de este servicio regresan al inventario.");
  }
  const devolver = salidas.length > 0 ? input.devolverInventario === true : null;

  // Decisión 3 (condición 6 del Gate): las notas y fotos del tratamiento se borran.
  const fotos = tx
    .select({ id: archivos.id })
    .from(archivos)
    .where(
      and(
        eq(archivos.entidadTipo, "servicio_realizado"),
        eq(archivos.entidadId, s.id),
        inArray(archivos.categoria, CATEGORIAS_FOTO_SERVICIO),
      ),
    )
    .all();
  const teniaNotas = !!s.observaciones?.trim();

  // 1) Primero el servicio.
  tx.update(serviciosRealizados)
    .set({
      estatus: "cancelado",
      canceladoAt: new Date(),
      motivoCancelacion: motivo,
      canceladoPor: usuarioId || null,
      inventarioDevuelto: devolver,
      observaciones: null,
      updatedAt: new Date(),
    })
    .where(eq(serviciosRealizados.id, s.id))
    .run();

  // 2) Pagos: cada uno deja su pago_cancelado; si ya estaba cortado, sale como ajuste.
  for (const p of vigentes) cancelarPagoEnTx(tx, p.id, `Servicio ${s.codigoServicio} cancelado: ${motivo}`, usuarioId);

  // 3) Inventario: una salida por folio basta (cancelarSalidaEnTx resuelve el grupo folio + servicio).
  if (devolver) {
    const porFolio = new Map<string, string>();
    for (const sal of salidas) if (!porFolio.has(sal.folio ?? sal.id)) porFolio.set(sal.folio ?? sal.id, sal.id);
    for (const salidaId of porFolio.values()) {
      cancelarSalidaEnTx(tx, salidaId, `Servicio ${s.codigoServicio} cancelado`, hoy, usuarioId, { permitirLigadasAServicio: true });
    }
  }

  // 4) La cita.
  const cita = s.citaId ? tx.select().from(citas).where(eq(citas.id, s.citaId)).get() : undefined;
  if (cita) tx.update(citas).set({ estado: "cancelada", updatedAt: new Date() }).where(eq(citas.id, cita.id)).run();

  // 5) Estatus de pago: no escribe nada (congelado), pero se respeta COB-B4 a la letra.
  recalcularEstatusEnTx(tx, s.id);

  // 6) Fotos: filas dentro de la transacción; los archivos, después del commit.
  const rutas = eliminarFilasArchivosEnTx(tx, fotos.map((f) => f.id));

  const cliente = tx.select({ codigo: clientes.codigoCliente }).from(clientes).where(eq(clientes.id, s.clienteId)).get();
  const totalPagos = redondearDinero(vigentes.reduce((acc, p) => acc + p.monto, 0));
  const cortados = vigentes.filter((p) => p.corteId).length;
  const inventario = devolver === null ? "sin productos" : devolver ? "devuelto" : "conservado";
  // CSC-B3: decir exactamente qué se borró.
  const partes = [teniaNotas ? "notas" : "", fotos.length > 0 ? `${fotos.length} foto(s)` : ""].filter(Boolean);
  const borrado = partes.length > 0 ? ` · ${partes.join(" y ")} borradas` : "";
  registrarAccion(tx, {
    usuarioId,
    accion: "servicio_cancelado",
    entidadTipo: "servicio_realizado",
    entidadId: s.id,
    detalle:
      `${s.codigoServicio} · ${cita?.fecha ?? s.fecha} · ${cliente?.codigo ?? "clienta"} · total $${totalTicket(s).toFixed(2)}` +
      ` · ${vigentes.length} pago(s) cancelado(s) $${totalPagos.toFixed(2)}${cortados ? ` (${cortados} ya cortado(s))` : ""}` +
      ` · inventario ${inventario}${borrado} · motivo: ${motivo}`,
  });
  return rutas;
}

/**
 * IPC serviciosRealizados:cancelar. PIN fuera de la transacción, como cancelarVenta. Devuelve cuántas
 * fotos no se pudieron quitar del disco (CSC-M1), como `borrarFicha`, para que la UI lo diga.
 */
export async function cancelarServicioCerrado(
  input: CancelarServicioInput,
  usuarioId?: string,
): Promise<{ fotosNoBorradas: number }> {
  if (!(await verificarPin(input.pin))) throw new Error("El PIN de acceso no es correcto.");
  const db = getDb();
  const hoy = fechaLocalIso();
  const rutas = db.transaction((tx) => cancelarServicioCerradoEnTx(tx, input, hoy, usuarioId));
  let fallidos: number;
  try {
    fallidos = await borrarArchivosFisicos(rutas);
  } catch {
    // La cancelación ya quedó confirmada: un fallo aquí (p. ej. leer la configuración) no debe
    // convertirse en error de la operación; se cuenta como fotos no borradas y queda constancia.
    fallidos = rutas.length;
  }
  if (fallidos > 0) {
    // La cancelación ya quedó; solo se deja constancia de lo que no se pudo quitar del disco.
    registrarAccion(db, {
      usuarioId,
      accion: "fotos_servicio_no_borradas",
      entidadTipo: "servicio_realizado",
      entidadId: input.servicioRealizadoId,
      detalle: `${fallidos} foto(s) del servicio cancelado no se pudieron quitar del disco`,
    });
  }
  return { fotosNoBorradas: fallidos };
}
