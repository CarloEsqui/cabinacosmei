import { sqliteTable, text, integer, real, index, uniqueIndex, check, type AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

const id = () => text("id").primaryKey();
const createdAt = () =>
  integer("created_at", { mode: "timestamp" }).notNull().default(sql`(unixepoch())`);
const updatedAt = () =>
  integer("updated_at", { mode: "timestamp" }).notNull().default(sql`(unixepoch())`);

// ---------------------------------------------------------------------------
// Usuarios y configuración
// ---------------------------------------------------------------------------

export const usuarios = sqliteTable("usuarios", {
  id: id(),
  nombre: text("nombre").notNull(),
  pinHash: text("pin_hash").notNull(),
  activo: integer("activo", { mode: "boolean" }).notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const configuracion = sqliteTable("configuracion", {
  clave: text("clave").primaryKey(),
  valor: text("valor").notNull(), // JSON serializado
  updatedAt: updatedAt(),
});

// ---------------------------------------------------------------------------
// Catálogos configurables
// ---------------------------------------------------------------------------

export const proveedores = sqliteTable("proveedores", {
  id: id(),
  nombreComercial: text("nombre_comercial").notNull(),
  razonSocial: text("razon_social"),
  contacto: text("contacto"),
  telefono: text("telefono"),
  correo: text("correo"),
  rfc: text("rfc"),
  diasCredito: integer("dias_credito").default(0),
  categoria: text("categoria"),
  activo: integer("activo", { mode: "boolean" }).notNull().default(true),
  notas: text("notas"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const tiposProducto = sqliteTable("tipos_producto", {
  id: id(),
  nombreTipo: text("nombre_tipo").notNull(),
  requiereCaducidad: integer("requiere_caducidad", { mode: "boolean" }).notNull().default(true),
  seConsumeEnServicio: integer("se_consume_en_servicio", { mode: "boolean" }).notNull().default(false),
  seVende: integer("se_vende", { mode: "boolean" }).notNull().default(false),
  activo: integer("activo", { mode: "boolean" }).notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const serviciosCatalogo = sqliteTable("servicios_catalogo", {
  id: id(),
  nombre: text("nombre").notNull(),
  categoriaServicio: text("categoria_servicio"),
  duracionEstimadaMin: integer("duracion_estimada_min"),
  precioSugerido: real("precio_sugerido"),
  periodicidadMantenimientoDias: integer("periodicidad_mantenimiento_dias"),
  activo: integer("activo", { mode: "boolean" }).notNull().default(true),
  descripcion: text("descripcion"),
  notasInternas: text("notas_internas"),
  consumeInventario: integer("consume_inventario", { mode: "boolean" }).notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// Productos consumidos "por defecto" al realizar un servicio del catálogo (sugerencia automática)
export const serviciosCatalogoProductos = sqliteTable("servicios_catalogo_productos", {
  id: id(),
  servicioCatalogoId: text("servicio_catalogo_id")
    .notNull()
    .references(() => serviciosCatalogo.id, { onDelete: "cascade" }),
  productoId: text("producto_id")
    .notNull()
    .references(() => productos.id, { onDelete: "restrict" }),
  cantidadSugerida: real("cantidad_sugerida").notNull().default(1),
});

// ---------------------------------------------------------------------------
// Productos e inventario por lotes
// ---------------------------------------------------------------------------

export const productos = sqliteTable("productos", {
  id: id(),
  sku: text("sku").unique(),
  nombre: text("nombre").notNull(),
  linea: text("linea"),
  tipoProductoId: text("tipo_producto_id").references(() => tiposProducto.id, {
    onDelete: "restrict",
  }),
  // Legado: unidad de medida como texto libre. Ya no se usa en la UI (reemplazado por el modelo
  // de presentación/contenido de abajo), pero se conserva la columna para no perder datos viejos.
  unidadMedida: text("unidad_medida"),
  proveedorPrincipalId: text("proveedor_principal_id").references(() => proveedores.id, {
    onDelete: "set null",
  }),
  costoBase: real("costo_base").default(0),
  precioVenta: real("precio_venta").default(0),
  stockMinimoManual: real("stock_minimo_manual"),
  ubicacion: text("ubicacion"),
  // Nombre de la pieza en la que se cuenta el stock (Bote, Ampolleta, Frasco, Tubo, Pieza...).
  presentacion: text("presentacion"),
  // Contenido de cada pieza (ej. 60) y su unidad (ml | g | pzas | texto). Opcionales.
  contenidoCantidad: real("contenido_cantidad"),
  contenidoUnidad: text("contenido_unidad"),
  // Cómo se descuenta al consumirse en un servicio:
  //  - "pieza": se descuenta 1 pieza completa (ej. mascarilla desechable).
  //  - "contenido": se captura en ml/g y se descuenta la fracción (usar 5 ml de un bote de 60 ml
  //    descuenta 5/60 de pieza). Vender SIEMPRE descuenta piezas enteras, sin importar este modo.
  modoConsumo: text("modo_consumo").notNull().default("pieza"),
  // 0009: solo los marcados se ofrecen a la venta (punto de venta y "Productos vendidos" del cierre
  // de cita). Los de uso en cabina quedan fuera aunque tengan precio. Arranca en false para todos:
  // la cosmetóloga marca los de venta (decisión del dueño, 2026-12-01).
  seVendeMostrador: integer("se_vende_mostrador", { mode: "boolean" }).notNull().default(false),
  activo: integer("activo", { mode: "boolean" }).notNull().default(true),
  observaciones: text("observaciones"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const lotes = sqliteTable("lotes", {
  id: id(),
  productoId: text("producto_id")
    .notNull()
    .references(() => productos.id, { onDelete: "restrict" }),
  proveedorId: text("proveedor_id").references(() => proveedores.id, { onDelete: "set null" }),
  numeroLote: text("numero_lote"),
  fechaCompra: text("fecha_compra"), // ISO date (YYYY-MM-DD)
  fechaEntrada: text("fecha_entrada"),
  fechaCaducidad: text("fecha_caducidad"),
  cantidadInicial: real("cantidad_inicial").notNull(),
  cantidadDisponible: real("cantidad_disponible").notNull(),
  costoUnitarioLote: real("costo_unitario_lote").default(0),
  ubicacion: text("ubicacion"),
  estado: text("estado").notNull().default("activo"), // activo | agotado | caducado | bloqueado
  notas: text("notas"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ---------------------------------------------------------------------------
// Entradas / salidas / movimientos
// ---------------------------------------------------------------------------

export const entradasInventario = sqliteTable("entradas_inventario", {
  id: id(),
  fecha: text("fecha").notNull(),
  folio: text("folio"),
  proveedorId: text("proveedor_id").references(() => proveedores.id, { onDelete: "set null" }),
  productoId: text("producto_id")
    .notNull()
    .references(() => productos.id, { onDelete: "restrict" }),
  loteId: text("lote_id")
    .notNull()
    .references(() => lotes.id, { onDelete: "restrict" }),
  cantidad: real("cantidad").notNull(),
  costoUnitario: real("costo_unitario").default(0),
  total: real("total").default(0),
  numeroFactura: text("numero_factura"),
  metodoPago: text("metodo_pago"),
  usuarioId: text("usuario_id").references(() => usuarios.id, { onDelete: "set null" }),
  observaciones: text("observaciones"),
  // Cancelación (DAT-A2, migración 0004): nunca se borra un documento; se marca "cancelada" con
  // fecha, motivo y usuaria, y un movimiento de reversa deja el rastro. Valores: vigente | cancelada.
  estatus: text("estatus").notNull().default("vigente"),
  canceladaAt: integer("cancelada_at", { mode: "timestamp" }),
  canceladaMotivo: text("cancelada_motivo"),
  canceladaPorUsuarioId: text("cancelada_por_usuario_id").references(() => usuarios.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

export const salidasInventario = sqliteTable("salidas_inventario", {
  id: id(),
  fecha: text("fecha").notNull(),
  folio: text("folio"),
  productoId: text("producto_id")
    .notNull()
    .references(() => productos.id, { onDelete: "restrict" }),
  loteId: text("lote_id")
    .notNull()
    .references(() => lotes.id, { onDelete: "restrict" }),
  tipoSalida: text("tipo_salida").notNull(), // venta | consumo_servicio | merma | devolucion | uso_interno | ajuste
  cantidad: real("cantidad").notNull(),
  costoUnitario: real("costo_unitario").default(0),
  valor: real("valor").default(0),
  clienteId: text("cliente_id").references(() => clientes.id, { onDelete: "set null" }),
  servicioRealizadoId: text("servicio_realizado_id").references(() => serviciosRealizados.id, {
    onDelete: "set null",
  }),
  usuarioId: text("usuario_id").references(() => usuarios.id, { onDelete: "set null" }),
  observaciones: text("observaciones"),
  // Cancelación (DAT-A2, migración 0004): nunca se borra un documento; se marca "cancelada" con
  // fecha, motivo y usuaria, y un movimiento de reversa deja el rastro. Valores: vigente | cancelada.
  estatus: text("estatus").notNull().default("vigente"),
  canceladaAt: integer("cancelada_at", { mode: "timestamp" }),
  canceladaMotivo: text("cancelada_motivo"),
  canceladaPorUsuarioId: text("cancelada_por_usuario_id").references(() => usuarios.id, { onDelete: "set null" }),
  // Cobro v2 (migración 0005, DIN-A5): precio al que se VENDIÓ cada pieza en el ticket. Solo en
  // salidas tipo "venta" hechas desde el cierre de cita; null en todo lo demás y en ventas viejas.
  // `valor` sigue siendo el costo (costo_unitario × cantidad).
  precioUnitarioVenta: real("precio_unitario_venta"),
  // Venta de mostrador (migración 0008): la venta sin cita a la que pertenece esta línea. Null en
  // todo lo demás. Una línea repartida en varios lotes son varias filas con el mismo folio S-.
  ventaMostradorId: text("venta_mostrador_id").references((): AnySQLiteColumn => ventasMostrador.id, {
    onDelete: "restrict",
  }),
  createdAt: createdAt(),
});

export const movimientos = sqliteTable("movimientos", {
  id: id(),
  fecha: text("fecha").notNull(),
  // entrada | salida | ajuste | merma | devolucion | consumo_servicio | cancelacion_entrada | cancelacion_salida
  // Convención: `cantidad` SIEMPRE positiva; la dirección la da `tipo` (una cancelacion_entrada resta
  // stock, una cancelacion_salida lo devuelve). `referencia_id` apunta al documento original.
  tipo: text("tipo").notNull(),
  productoId: text("producto_id").references(() => productos.id, { onDelete: "set null" }),
  loteId: text("lote_id").references(() => lotes.id, { onDelete: "set null" }),
  cantidad: real("cantidad").notNull(),
  referenciaTipo: text("referencia_tipo"), // entrada_inventario | salida_inventario
  referenciaId: text("referencia_id"),
  clienteId: text("cliente_id").references(() => clientes.id, { onDelete: "set null" }),
  proveedorId: text("proveedor_id").references(() => proveedores.id, { onDelete: "set null" }),
  usuarioId: text("usuario_id").references(() => usuarios.id, { onDelete: "set null" }),
  observaciones: text("observaciones"),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------------------
// Clientes
// ---------------------------------------------------------------------------

export const clientes = sqliteTable("clientes", {
  id: id(),
  codigoCliente: text("codigo_cliente").notNull().unique(), // CL-0001
  nombreCompleto: text("nombre_completo").notNull(),
  telefono: text("telefono"),
  correo: text("correo"),
  fechaNacimiento: text("fecha_nacimiento"),
  direccion: text("direccion"),
  contactoEmergencia: text("contacto_emergencia"),
  fechaAlta: text("fecha_alta").notNull(),
  activo: integer("activo", { mode: "boolean" }).notNull().default(true),
  notas: text("notas"),
  observaciones: text("observaciones"),
  carpetaPath: text("carpeta_path"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ---------------------------------------------------------------------------
// Servicios realizados y su consumo de inventario
// ---------------------------------------------------------------------------

export const serviciosRealizados = sqliteTable("servicios_realizados", {
  id: id(),
  codigoServicio: text("codigo_servicio").notNull().unique(), // SRV-0001
  clienteId: text("cliente_id")
    .notNull()
    .references(() => clientes.id, { onDelete: "restrict" }),
  servicioCatalogoId: text("servicio_catalogo_id")
    .notNull()
    .references(() => serviciosCatalogo.id, { onDelete: "restrict" }),
  citaId: text("cita_id").references((): AnySQLiteColumn => citas.id, { onDelete: "set null" }),
  fecha: text("fecha").notNull(),
  hora: text("hora"),
  profesionalId: text("profesional_id").references(() => usuarios.id, { onDelete: "set null" }),
  precio: real("precio").default(0),
  // Cobro v2 (migración 0005): Σ cantidad × precio unitario de venta de los productos vendidos en
  // el ticket. Total del ticket = precio + total_productos. 0 en servicios anteriores a la 0005.
  totalProductos: real("total_productos").notNull().default(0),
  // Descuentos (migración 0006): caché de Σ descuentos_servicio.monto aplicados por base. Solo las
  // escribe cobros.ts en la misma transacción que la fila del descuento (Gate de descuentos, cond. 4).
  // Total del ticket = (precio − descuento_servicio) + (total_productos − descuento_productos).
  descuentoServicio: real("descuento_servicio").notNull().default(0),
  descuentoProductos: real("descuento_productos").notNull().default(0),
  // pagado | parcial | pendiente — DERIVADO por cobros.recalcularEstatusEnTx (FR-003), nunca lo
  // manda el cliente. "cancelado" es legado (el cierre viejo lo escribía): se conserva y se excluye.
  estatusPago: text("estatus_pago").notNull().default("pendiente"),
  // abierto | cerrado (el cierre descuenta inventario y congela el ticket) | cancelado (0010, CIT-C1:
  // un servicio cerrado que se canceló; documento congelado, nunca se borra ni se reabre).
  estatus: text("estatus").notNull().default("abierto"),
  observaciones: text("observaciones"),
  proximaCitaSugerida: text("proxima_cita_sugerida"),
  carpetaPath: text("carpeta_path"),
  cerradoAt: integer("cerrado_at", { mode: "timestamp" }),
  // ---- Cancelación del servicio cerrado (0010, CIT-C1). Único escritor: serviciosRealizados.ts ----
  canceladoAt: integer("cancelado_at", { mode: "timestamp" }),
  motivoCancelacion: text("motivo_cancelacion"),
  canceladoPor: text("cancelado_por").references((): AnySQLiteColumn => usuarios.id, { onDelete: "set null" }),
  // true: los productos del ticket regresaron al stock; false: se conservaron como usados; null: no
  // había productos (o el servicio no está cancelado).
  inventarioDevuelto: integer("inventario_devuelto", { mode: "boolean" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const serviciosProductosConsumidos = sqliteTable("servicios_productos_consumidos", {
  id: id(),
  servicioRealizadoId: text("servicio_realizado_id")
    .notNull()
    .references(() => serviciosRealizados.id, { onDelete: "cascade" }),
  productoId: text("producto_id")
    .notNull()
    .references(() => productos.id, { onDelete: "restrict" }),
  loteId: text("lote_id")
    .notNull()
    .references(() => lotes.id, { onDelete: "restrict" }),
  cantidad: real("cantidad").notNull(),
  salidaInventarioId: text("salida_inventario_id").references(() => salidasInventario.id, {
    onDelete: "set null",
  }),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------------------
// Cobranza
// ---------------------------------------------------------------------------

export const pagos = sqliteTable("pagos", {
  id: id(),
  // Nullable desde la 0008: un pago de venta de mostrador puede no tener clienta. La regla "un pago
  // tiene clienta salvo que sea de una venta de mostrador" (BR-002) vive en
  // cobros.registrarPagosEnTx, NO en un CHECK: la Parte B (venta_tarjeta) también la extiende
  // (Gate de la venta, condición 3).
  clienteId: text("cliente_id").references(() => clientes.id, { onDelete: "restrict" }),
  // restrict desde la 0008 (COB-M1): un pago nunca pierde su servicio en silencio.
  servicioRealizadoId: text("servicio_realizado_id").references(() => serviciosRealizados.id, {
    onDelete: "restrict",
  }),
  // Venta de mostrador (0008) a la que pertenece el pago; concepto = venta_mostrador.
  ventaMostradorId: text("venta_mostrador_id").references((): AnySQLiteColumn => ventasMostrador.id, {
    onDelete: "restrict",
  }),
  fecha: text("fecha").notNull(),
  monto: real("monto").notNull(),
  metodoPago: text("metodo_pago").notNull(),
  referencia: text("referencia"),
  estatus: text("estatus").notNull().default("cobrado"), // cobrado | cancelado
  usuarioId: text("usuario_id").references(() => usuarios.id, { onDelete: "set null" }),
  comprobanteArchivoId: text("comprobante_archivo_id").references(() => archivos.id, {
    onDelete: "set null",
  }),
  // ---- Cobro v2 (migración 0005). Único escritor: electron/services/cobros.ts ----
  // servicio | anticipo | venta_mostrador (0008; la Parte B agrega venta_tarjeta). Un anticipo aplicado conserva "anticipo"
  // y gana servicio_realizado_id al cerrar la cita.
  concepto: text("concepto").notNull().default("servicio"),
  // dinero (Parte B agrega tarjeta_regalo). El corte solo cuenta fuente = dinero (BR-010).
  fuente: text("fuente").notNull().default("dinero"),
  // Anticipo: cita activa a la que se pagó por adelantado (FR-005).
  citaId: text("cita_id").references((): AnySQLiteColumn => citas.id, { onDelete: "restrict" }),
  // Corte que contó este pago como ingreso (BR-006, BR-011).
  corteId: text("corte_id").references((): AnySQLiteColumn => cortes.id, { onDelete: "restrict" }),
  // Cancelación (FR-006, BR-001): el pago nunca se borra.
  canceladoAt: integer("cancelado_at", { mode: "timestamp" }),
  motivoCancelacion: text("motivo_cancelacion"),
  canceladoPor: text("cancelado_por").references(() => usuarios.id, { onDelete: "restrict" }),
  // Corte que contó el ajuste negativo de un pago cancelado después de cortado.
  corteCancelacionId: text("corte_cancelacion_id").references((): AnySQLiteColumn => cortes.id, {
    onDelete: "restrict",
  }),
  createdAt: createdAt(),
}, (t) => [
  index("pagos_servicio_realizado_idx").on(t.servicioRealizadoId),
  index("pagos_cita_idx").on(t.citaId),
  index("pagos_corte_idx").on(t.corteId),
]);

// Venta de productos en mostrador, sin cita (migración 0008; spec-venta-mostrador §22). Cabecera
// del ticket: las líneas son salidas_inventario (venta_mostrador_id), el dinero son pagos
// (concepto venta_mostrador) y el descuento vive en descuentos_servicio. Escritores:
// ventasMostrador.ts (cabecera, folio, estatus, cancelación) y cobros.ts (estatus_pago y
// descuento, derivados). Nunca se borra: se cancela.
export const ventasMostrador = sqliteTable("ventas_mostrador", {
  id: id(),
  folio: text("folio").notNull().unique(), // VTA-0001
  fecha: text("fecha").notNull(),
  // Opcional: sin clienta es "Público general".
  clienteId: text("cliente_id").references((): AnySQLiteColumn => clientes.id, { onDelete: "restrict" }),
  // Texto libre para identificar una venta sin clienta (BR-003). PII ordinaria: nunca a bitácora.
  nombreReferencia: text("nombre_referencia"),
  totalProductos: real("total_productos").notNull().default(0),
  // Caché de Σ descuentos aplicados; solo la escribe cobros.ts.
  descuento: real("descuento").notNull().default(0),
  // pagado | parcial | pendiente — derivado por cobros.recalcularEstatusEnTx.
  estatusPago: text("estatus_pago").notNull().default("pendiente"),
  estatus: text("estatus").notNull().default("vigente"), // vigente | cancelada
  canceladaAt: integer("cancelada_at", { mode: "timestamp" }),
  motivoCancelacion: text("motivo_cancelacion"),
  canceladaPor: text("cancelada_por").references((): AnySQLiteColumn => usuarios.id, { onDelete: "set null" }),
  observaciones: text("observaciones"),
  usuarioId: text("usuario_id").references((): AnySQLiteColumn => usuarios.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("ventas_mostrador_cliente_idx").on(t.clienteId),
  index("ventas_mostrador_fecha_idx").on(t.fecha),
]);

// Descuentos del ticket (migración 0006). Un descuento reduce la venta y NUNCA es un pago: no toca
// `pagos` ni el corte. Hoy solo `tipo = 'manual'`; cupones y cortesías llegan en la Parte B (0008).
// Los valores de tipo / aplica_a / modo / motivo viven en zod y en cobros.ts, no en CHECK (misma
// convención que 0004 y 0005). Solo cobros.ts escribe esta tabla. Nunca se borra: se cancela.
export const descuentosServicio = sqliteTable("descuentos_servicio", {
  id: id(),
  // Desde la 0008 un descuento es de un servicio O de una venta de mostrador (exactamente uno,
  // CHECK abajo). El nombre de la tabla se conserva para no recrearla dos veces (Gate de la venta).
  servicioRealizadoId: text("servicio_realizado_id").references(() => serviciosRealizados.id, {
    onDelete: "restrict",
  }),
  ventaMostradorId: text("venta_mostrador_id").references((): AnySQLiteColumn => ventasMostrador.id, {
    onDelete: "restrict",
  }),
  tipo: text("tipo").notNull().default("manual"), // manual | cupon | cortesia
  aplicaA: text("aplica_a").notNull(), // servicio | productos
  modo: text("modo").notNull(), // porcentaje | monto
  valor: real("valor").notNull(),
  base: real("base").notNull(),
  monto: real("monto").notNull(),
  motivo: text("motivo").notNull(), // primera_visita | promocion | cortesia | otro
  motivoDetalle: text("motivo_detalle"),
  estatus: text("estatus").notNull().default("aplicado"), // aplicado | cancelado
  canceladoAt: integer("cancelado_at", { mode: "timestamp" }),
  motivoCancelacion: text("motivo_cancelacion"),
  usuarioId: text("usuario_id").references(() => usuarios.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [
  index("descuentos_servicio_servicio_idx").on(t.servicioRealizadoId),
  // BR-001: a lo más un descuento manual vigente por base en cada servicio.
  uniqueIndex("descuentos_servicio_manual_vigente_uq")
    .on(t.servicioRealizadoId, t.aplicaA)
    .where(sql`estatus = 'aplicado' AND tipo = 'manual'`),
  // Ídem por venta de mostrador: el índice de arriba no restringe filas con servicio NULL.
  uniqueIndex("descuentos_servicio_venta_manual_vigente_uq")
    .on(t.ventaMostradorId, t.aplicaA)
    .where(sql`estatus = 'aplicado' AND tipo = 'manual'`),
  check(
    "descuentos_servicio_destino_ck",
    sql`(${t.servicioRealizadoId} IS NOT NULL) + (${t.ventaMostradorId} IS NOT NULL) = 1`,
  ),
  check("descuentos_servicio_valor_ck", sql`${t.valor} > 0`),
  check("descuentos_servicio_monto_ck", sql`${t.monto} > 0 AND ${t.monto} <= ${t.base}`),
]);

// ---------------------------------------------------------------------------
// Agenda
// ---------------------------------------------------------------------------

export const citas = sqliteTable("citas", {
  id: id(),
  clienteId: text("cliente_id")
    .notNull()
    .references(() => clientes.id, { onDelete: "restrict" }),
  servicioCatalogoId: text("servicio_catalogo_id").references(() => serviciosCatalogo.id, {
    onDelete: "set null",
  }),
  fecha: text("fecha").notNull(),
  hora: text("hora").notNull(),
  duracionMin: integer("duracion_min").default(60),
  estado: text("estado").notNull().default("programada"), // programada | confirmada | asistio | no_asistio | cancelada | reagendada
  origen: text("origen"), // manual | mantenimiento_auto
  esMantenimiento: integer("es_mantenimiento", { mode: "boolean" }).notNull().default(false),
  servicioOrigenId: text("servicio_origen_id").references(
    (): AnySQLiteColumn => serviciosRealizados.id,
    { onDelete: "set null" },
  ),
  profesionalId: text("profesional_id").references(() => usuarios.id, { onDelete: "set null" }),
  notas: text("notas"),
  recordatorioActivo: integer("recordatorio_activo", { mode: "boolean" }).notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ---------------------------------------------------------------------------
// Archivos
// ---------------------------------------------------------------------------

export const archivos = sqliteTable("archivos", {
  id: id(),
  entidadTipo: text("entidad_tipo").notNull(), // cliente | servicio_realizado | pago | entrada | producto
  entidadId: text("entidad_id").notNull(),
  nombreOriginal: text("nombre_original").notNull(),
  nombreGuardado: text("nombre_guardado").notNull(),
  rutaFisica: text("ruta_fisica").notNull(),
  tipoMime: text("tipo_mime"),
  categoria: text("categoria"), // comprobante | foto | documento | factura
  usuarioId: text("usuario_id").references(() => usuarios.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------------------
// Alertas
// ---------------------------------------------------------------------------

export const alertas = sqliteTable("alertas", {
  id: id(),
  tipoAlerta: text("tipo_alerta").notNull(), // cita_proxima | mantenimiento_no_programado | stock_bajo | caducidad
  prioridad: text("prioridad").notNull().default("media"), // alta | media | baja
  fechaGeneracion: integer("fecha_generacion", { mode: "timestamp" })
    .notNull()
    .default(sql`(unixepoch())`),
  fechaEvento: text("fecha_evento"),
  entidadTipo: text("entidad_tipo"),
  entidadId: text("entidad_id"),
  estatus: text("estatus").notNull().default("activa"), // activa | resuelta | descartada
  accionSugerida: text("accion_sugerida"),
  metadataJson: text("metadata_json"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ---------------------------------------------------------------------------
// Auditoría y respaldos
// ---------------------------------------------------------------------------

export const bitacora = sqliteTable("bitacora", {
  id: id(),
  usuarioId: text("usuario_id").references(() => usuarios.id, { onDelete: "set null" }),
  accion: text("accion").notNull(),
  entidadTipo: text("entidad_tipo"),
  entidadId: text("entidad_id"),
  detalle: text("detalle"),
  createdAt: createdAt(),
});

export const respaldosLog = sqliteTable("respaldos_log", {
  id: id(),
  rutaArchivo: text("ruta_archivo").notNull(),
  tamanioBytes: integer("tamanio_bytes"),
  estatus: text("estatus").notNull().default("ok"),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------------------
// Corte de caja
// ---------------------------------------------------------------------------

export const cortes = sqliteTable("cortes", {
  id: id(),
  fecha: text("fecha").notNull(),
  hora: text("hora").notNull(),
  desglosePorMetodoJson: text("desglose_por_metodo_json").notNull(), // [{ metodoPago, monto }]
  total: real("total").notNull(),
  // Cobro v2 (migración 0005): pagos ya cortados que se cancelaron después, por método, en
  // negativo. `total` = cobros − ajustes (neto). Cortes anteriores a la 0005: "[]" y 0.
  ajustesJson: text("ajustes_json").notNull().default("[]"),
  totalAjustes: real("total_ajustes").notNull().default(0),
  usuarioId: text("usuario_id").references(() => usuarios.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

// ---------------------------------------------------------------------------
// Estado de los hallazgos automáticos de Reportes (Centro de atención)
// ---------------------------------------------------------------------------

// Un hallazgo es de un TIPO (ej. "clientas_riesgo") calculado de nuevo en cada periodo, no una
// entidad con id propio — por eso el estado se guarda por combinación (tipo, rango de fechas): así
// "descartar" el aviso de cartera de julio no oculta el mismo tipo de aviso si reaparece en agosto
// con cifras distintas.
export const hallazgosEstado = sqliteTable("hallazgos_estado", {
  id: id(),
  clave: text("clave").notNull().unique(), // `${hallazgoId}|${fechaDesde}|${fechaHasta}`
  hallazgoId: text("hallazgo_id").notNull(),
  fechaDesde: text("fecha_desde").notNull(),
  fechaHasta: text("fecha_hasta").notNull(),
  estado: text("estado").notNull(), // nuevo | revisado | en_seguimiento | resuelto | descartado
  usuarioId: text("usuario_id").references(() => usuarios.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// ---------------------------------------------------------------------------
// Ficha clínica facial (migración 0007; spec .notes/spec-ficha-clinica-2026-11-05.md §21).
// DATOS DE SALUD SENSIBLES (PROJECT.md → pii). Solo los escribe y lee electron/services/fichasClinicas.ts
// (Gate de la ficha, condición 11).
// ---------------------------------------------------------------------------

// Milisegundos: `updated_at` es la llave de la concurrencia optimista (condición 4); en segundos dos
// guardados del mismo segundo no se distinguirían.
const msAhora = sql`(unixepoch() * 1000)`;

export const fichasClinicas = sqliteTable("fichas_clinicas", {
  id: id(),
  clienteId: text("cliente_id")
    .notNull()
    .unique()
    .references(() => clientes.id, { onDelete: "restrict" }), // BR-009: primero se borra la ficha
  sexo: text("sexo"), // F | M (validado en zod)
  ocupacion: text("ocupacion"),
  versionFormulario: integer("version_formulario").notNull().default(1),
  datos: text("datos").notNull(), // JSON de shared/fichaClinica.ts, normalizado en el main
  usuarioId: text("usuario_id").references(() => usuarios.id, { onDelete: "set null" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(msAhora),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().default(msAhora),
});

// Instantánea COMPLETA del estado anterior en cada guardado que cambió algo (condición 5). Inmutable.
export const fichasClinicasVersiones = sqliteTable("fichas_clinicas_versiones", {
  id: id(),
  // restrict: el borrado de la ficha (FR-011) borra antes sus versiones, en la misma transacción.
  fichaId: text("ficha_id")
    .notNull()
    .references(() => fichasClinicas.id, { onDelete: "restrict" }),
  sexo: text("sexo"),
  ocupacion: text("ocupacion"),
  versionFormulario: integer("version_formulario").notNull(),
  datos: text("datos").notNull(),
  vigenteDesde: integer("vigente_desde", { mode: "timestamp_ms" }).notNull(),
  vigenteHasta: integer("vigente_hasta", { mode: "timestamp_ms" }).notNull(),
  usuarioId: text("usuario_id").references(() => usuarios.id, { onDelete: "set null" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull().default(msAhora),
}, (t) => [index("fichas_clinicas_versiones_ficha_idx").on(t.fichaId)]);
