import { contextBridge, ipcRenderer } from "electron";
import type { IpcApi } from "../shared/ipc-contract";
import type { EstadoActualizacion } from "../shared/types";

const api: IpcApi = {
  auth: {
    tienePin: () => ipcRenderer.invoke("auth:tienePin"),
    crearPin: (pin) => ipcRenderer.invoke("auth:crearPin", pin),
    verificarPin: (pin) => ipcRenderer.invoke("auth:verificarPin", pin),
  },
  licencia: {
    estado: () => ipcRenderer.invoke("licencia:estado"),
    instalarToken: (token) => ipcRenderer.invoke("licencia:instalarToken", token),
  },
  usuarios: {
    obtenerActual: () => ipcRenderer.invoke("usuarios:obtenerActual"),
    actualizarNombre: (nombre) => ipcRenderer.invoke("usuarios:actualizarNombre", nombre),
  },
  config: {
    obtener: () => ipcRenderer.invoke("config:obtener"),
    actualizar: (valores) => ipcRenderer.invoke("config:actualizar", valores),
  },
  carpetas: {
    elegirCarpetaRaiz: () => ipcRenderer.invoke("carpetas:elegirCarpetaRaiz"),
    abrirCarpeta: (ruta) => ipcRenderer.invoke("carpetas:abrirCarpeta", ruta),
  },
  app: {
    version: () => ipcRenderer.invoke("app:version"),
    matricula: () => ipcRenderer.invoke("app:matricula"),
  },
  proveedores: {
    listar: () => ipcRenderer.invoke("proveedores:listar"),
    crear: (input) => ipcRenderer.invoke("proveedores:crear", input),
    actualizar: (id, input) => ipcRenderer.invoke("proveedores:actualizar", id, input),
    eliminar: (id) => ipcRenderer.invoke("proveedores:eliminar", id),
    setActivo: (id, activo) => ipcRenderer.invoke("proveedores:setActivo", id, activo),
  },
  tiposProducto: {
    listar: () => ipcRenderer.invoke("tiposProducto:listar"),
    crear: (input) => ipcRenderer.invoke("tiposProducto:crear", input),
    actualizar: (id, input) => ipcRenderer.invoke("tiposProducto:actualizar", id, input),
    eliminar: (id) => ipcRenderer.invoke("tiposProducto:eliminar", id),
    setActivo: (id, activo) => ipcRenderer.invoke("tiposProducto:setActivo", id, activo),
  },
  productos: {
    listar: () => ipcRenderer.invoke("productos:listar"),
    crear: (input) => ipcRenderer.invoke("productos:crear", input),
    actualizar: (id, input) => ipcRenderer.invoke("productos:actualizar", id, input),
    eliminar: (id) => ipcRenderer.invoke("productos:eliminar", id),
    setActivo: (id, activo) => ipcRenderer.invoke("productos:setActivo", id, activo),
    setVentaMostrador: (id, seVende) => ipcRenderer.invoke("productos:setVentaMostrador", id, seVende),
  },
  inventario: {
    resumen: () => ipcRenderer.invoke("inventario:resumen"),
    lotesPorProducto: (productoId) => ipcRenderer.invoke("inventario:lotesPorProducto", productoId),
    proximosACaducar: () => ipcRenderer.invoke("inventario:proximosACaducar"),
    caducados: () => ipcRenderer.invoke("inventario:caducados"),
    actualizarLote: (id, input) => ipcRenderer.invoke("inventario:actualizarLote", id, input),
    cambiarEstadoLote: (id, estado) => ipcRenderer.invoke("inventario:cambiarEstadoLote", id, estado),
    darDeBajaLote: (id, motivo) => ipcRenderer.invoke("inventario:darDeBajaLote", id, motivo),
    cancelarEntrada: (id, motivo) => ipcRenderer.invoke("inventario:cancelarEntrada", id, motivo),
    cancelarSalida: (id, motivo) => ipcRenderer.invoke("inventario:cancelarSalida", id, motivo),
    eliminarLote: (id) => ipcRenderer.invoke("inventario:eliminarLote", id),
    registrarEntrada: (input) => ipcRenderer.invoke("inventario:registrarEntrada", input),
    registrarSalida: (input) => ipcRenderer.invoke("inventario:registrarSalida", input),
    movimientos: (filtro) => ipcRenderer.invoke("inventario:movimientos", filtro),
  },
  clientes: {
    listar: () => ipcRenderer.invoke("clientes:listar"),
    crear: (input) => ipcRenderer.invoke("clientes:crear", input),
    actualizar: (id, input) => ipcRenderer.invoke("clientes:actualizar", id, input),
    obtenerExpediente: (id) => ipcRenderer.invoke("clientes:obtenerExpediente", id),
    eliminar: (id) => ipcRenderer.invoke("clientes:eliminar", id),
    setActivo: (id, activo) => ipcRenderer.invoke("clientes:setActivo", id, activo),
  },
  serviciosCatalogo: {
    listar: () => ipcRenderer.invoke("serviciosCatalogo:listar"),
    crear: (input) => ipcRenderer.invoke("serviciosCatalogo:crear", input),
    actualizar: (id, input) => ipcRenderer.invoke("serviciosCatalogo:actualizar", id, input),
    listarReceta: (servicioCatalogoId) =>
      ipcRenderer.invoke("serviciosCatalogo:listarReceta", servicioCatalogoId),
    guardarReceta: (input) => ipcRenderer.invoke("serviciosCatalogo:guardarReceta", input),
    eliminar: (id) => ipcRenderer.invoke("serviciosCatalogo:eliminar", id),
    setActivo: (id, activo) => ipcRenderer.invoke("serviciosCatalogo:setActivo", id, activo),
  },
  citas: {
    listar: (filtro) => ipcRenderer.invoke("citas:listar", filtro),
    crear: (input) => ipcRenderer.invoke("citas:crear", input),
    actualizar: (id, input) => ipcRenderer.invoke("citas:actualizar", id, input),
    cambiarEstado: (id, estado) => ipcRenderer.invoke("citas:cambiarEstado", id, estado),
    mantenimientosNoProgramados: () => ipcRenderer.invoke("citas:mantenimientosNoProgramados"),
    reactivar: (id) => ipcRenderer.invoke("citas:reactivar", id),
    eliminar: (id) => ipcRenderer.invoke("citas:eliminar", id),
    descartarMantenimiento: (servicioRealizadoId) =>
      ipcRenderer.invoke("citas:descartarMantenimiento", servicioRealizadoId),
    resumenCliente: (clienteId) => ipcRenderer.invoke("citas:resumenCliente", clienteId),
  },
  serviciosRealizados: {
    abrirCierre: (citaId) => ipcRenderer.invoke("serviciosRealizados:abrirCierre", citaId),
    cerrarCita: (input) => ipcRenderer.invoke("serviciosRealizados:cerrarCita", input),
    obtenerDetalle: (servicioRealizadoId) =>
      ipcRenderer.invoke("serviciosRealizados:obtenerDetalle", servicioRealizadoId),
    cancelar: (input) => ipcRenderer.invoke("serviciosRealizados:cancelar", input),
    actualizarObservaciones: (servicioRealizadoId, observaciones) =>
      ipcRenderer.invoke("serviciosRealizados:actualizarObservaciones", servicioRealizadoId, observaciones),
  },
  fichas: {
    obtener: (clienteId) => ipcRenderer.invoke("fichas:obtener", clienteId),
    guardar: (input) => ipcRenderer.invoke("fichas:guardar", input),
    versiones: (clienteId) => ipcRenderer.invoke("fichas:versiones", clienteId),
    borrar: (clienteId) => ipcRenderer.invoke("fichas:borrar", clienteId),
    aviso: (clienteId) => ipcRenderer.invoke("fichas:aviso", clienteId),
    tratamientos: (clienteId) => ipcRenderer.invoke("fichas:tratamientos", clienteId),
    fotosServicio: (servicioRealizadoId) => ipcRenderer.invoke("fichas:fotosServicio", servicioRealizadoId),
    subirFoto: (servicioRealizadoId, momento) => ipcRenderer.invoke("fichas:subirFoto", servicioRealizadoId, momento),
    miniatura: (archivoId) => ipcRenderer.invoke("fichas:miniatura", archivoId),
    vista: (archivoId) => ipcRenderer.invoke("fichas:vista", archivoId),
    abrirFoto: (archivoId) => ipcRenderer.invoke("fichas:abrirFoto", archivoId),
    quitarFoto: (archivoId) => ipcRenderer.invoke("fichas:quitarFoto", archivoId),
  },
  archivos: {
    subirComprobante: (servicioRealizadoId) => ipcRenderer.invoke("archivos:subirComprobante", servicioRealizadoId),
    elegirComprobante: () => ipcRenderer.invoke("archivos:elegirComprobante"),
    descartarComprobante: (token) => ipcRenderer.invoke("archivos:descartarComprobante", token),
    comprobantesCita: (citaId) => ipcRenderer.invoke("archivos:comprobantesCita", citaId),
    vistaPrevia: (archivoId, tamano) => ipcRenderer.invoke("archivos:vistaPrevia", archivoId, tamano),
    abrirComprobante: (archivoId) => ipcRenderer.invoke("archivos:abrirComprobante", archivoId),
    guardarCopiaComprobante: (archivoId) => ipcRenderer.invoke("archivos:guardarCopiaComprobante", archivoId),
    listar: (entidadTipo, entidadId) => ipcRenderer.invoke("archivos:listar", entidadTipo, entidadId),
  },
  cobros: {
    registrarAbono: (input) => ipcRenderer.invoke("cobros:registrarAbono", input),
    registrarAnticipo: (input) => ipcRenderer.invoke("cobros:registrarAnticipo", input),
    cancelarPago: (input) => ipcRenderer.invoke("cobros:cancelarPago", input),
    estadoCuentaCita: (citaId) => ipcRenderer.invoke("cobros:estadoCuentaCita", citaId),
    aplicarDescuento: (input) => ipcRenderer.invoke("cobros:aplicarDescuento", input),
    quitarDescuento: (input) => ipcRenderer.invoke("cobros:quitarDescuento", input),
  },
  ventas: {
    registrar: (input) => ipcRenderer.invoke("ventas:registrar", input),
    listar: (pagina) => ipcRenderer.invoke("ventas:listar", pagina),
    detalle: (ventaId) => ipcRenderer.invoke("ventas:detalle", ventaId),
    porCliente: (clienteId) => ipcRenderer.invoke("ventas:porCliente", clienteId),
    porCobrar: () => ipcRenderer.invoke("ventas:porCobrar"),
    frecuentes: () => ipcRenderer.invoke("ventas:frecuentes"),
    cancelar: (input) => ipcRenderer.invoke("ventas:cancelar", input),
    subirComprobante: (ventaId) => ipcRenderer.invoke("ventas:subirComprobante", ventaId),
  },
  corte: {
    resumenPendiente: () => ipcRenderer.invoke("corte:resumenPendiente"),
    registrar: () => ipcRenderer.invoke("corte:registrar"),
    historial: () => ipcRenderer.invoke("corte:historial"),
    resumenDesde: (fechaIso) => ipcRenderer.invoke("corte:resumenDesde", fechaIso),
    detallePendiente: () => ipcRenderer.invoke("corte:detallePendiente"),
    detalle: (corteId) => ipcRenderer.invoke("corte:detalle", corteId),
  },
  dashboard: {
    resumen: () => ipcRenderer.invoke("dashboard:resumen"),
  },
  actualizaciones: {
    buscar: () => ipcRenderer.invoke("actualizaciones:buscar"),
    instalarYReiniciar: () => ipcRenderer.invoke("actualizaciones:instalarYReiniciar"),
    estado: () => ipcRenderer.invoke("actualizaciones:estado"),
    onCambio: (callback) => {
      const listener = (_e: Electron.IpcRendererEvent, estado: EstadoActualizacion) => callback(estado);
      ipcRenderer.on("actualizaciones:cambio", listener);
      return () => ipcRenderer.removeListener("actualizaciones:cambio", listener);
    },
  },
  bitacora: {
    listar: (filtro) => ipcRenderer.invoke("bitacora:listar", filtro),
  },
  respaldos: {
    crear: () => ipcRenderer.invoke("respaldos:crear"),
    listar: () => ipcRenderer.invoke("respaldos:listar"),
    abrirCarpeta: () => ipcRenderer.invoke("respaldos:abrirCarpeta"),
    restaurar: (id, pin) => ipcRenderer.invoke("respaldos:restaurar", id, pin),
    restaurarDesdeArchivo: (pin) => ipcRenderer.invoke("respaldos:restaurarDesdeArchivo", pin),
    exportar: (id) => ipcRenderer.invoke("respaldos:exportar", id),
  },
  datos: {
    borrarNegocio: (pin, eliminarArchivos) =>
      ipcRenderer.invoke("datos:borrarNegocio", pin, eliminarArchivos),
    restablecerFabrica: (pin, eliminarArchivos) =>
      ipcRenderer.invoke("datos:restablecerFabrica", pin, eliminarArchivos),
  },
  reportes: {
    resumen: (filtro) => ipcRenderer.invoke("reportes:resumen", filtro),
    finanzas: (filtro) => ipcRenderer.invoke("reportes:finanzas", filtro),
    carteraDetalle: () => ipcRenderer.invoke("reportes:carteraDetalle"),
    serviciosDetalle: (filtro) => ipcRenderer.invoke("reportes:serviciosDetalle", filtro),
    clientesDetalle: (filtro) => ipcRenderer.invoke("reportes:clientesDetalle", filtro),
    agenda: (filtro) => ipcRenderer.invoke("reportes:agenda", filtro),
    inventarioDetalle: (filtro) => ipcRenderer.invoke("reportes:inventarioDetalle", filtro),
    hallazgos: (filtro) => ipcRenderer.invoke("reportes:hallazgos", filtro),
    establecerEstadoHallazgo: (input) => ipcRenderer.invoke("reportes:establecerEstadoHallazgo", input),
    exportarCsv: (tipo, filtro) => ipcRenderer.invoke("reportes:exportarCsv", tipo, filtro),
  },
};

contextBridge.exposeInMainWorld("api", api);
