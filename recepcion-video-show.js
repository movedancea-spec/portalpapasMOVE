// ==========================================
// VIDEO DEL SHOW (2026-11-26) — Recepción → Alumnas Show → 🎬 Video del show
// Interruptor del portal, precio, datos de transferencia y la lista de
// compras de la USB: ver el comprobante, aprobar o rechazar (con motivo, que
// la familia ve) y marcar entregado. Va aparte de recepcion.js y usa sus
// funciones (llamarWorker, claveRecepcion, crearEl, el, formatoQuetzales,
// WORKER_URL). Todo lo decide el Worker (acciones videoShow*). Sin
// alert/confirm: las confirmaciones van en la misma pantalla.
// ==========================================
let videoShowDatos = null; // { config, compras, resumen }
let videoShowFiltro = "todas";
let videoShowOcupado = false;
let videoShowRechazando = ""; // compraId con el motivo abierto
const urlsComprobantesVideo = new Map(); // archivo → objectURL

const LLAVE_QUIEN_VIDEO = "move_recepcion_video_quien";
const FORMATO_FECHA_VIDEO = new Intl.DateTimeFormat("es-GT", {
  timeZone: "America/Guatemala",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const fechaVideo = (iso) => (iso ? FORMATO_FECHA_VIDEO.format(new Date(iso)) : "");

function mensajeVideo(texto, tipo) {
  mensajeShow("vsMensaje", texto, tipo);
}

function quienVideo() {
  return (el("vsInputQuien").value || "").trim();
}

try {
  const guardado = localStorage.getItem(LLAVE_QUIEN_VIDEO);
  if (guardado && el("vsInputQuien")) el("vsInputQuien").value = guardado;
} catch (e) {
  // Sin almacenamiento: se escribe cada vez.
}
el("vsInputQuien")?.addEventListener("change", () => {
  try {
    localStorage.setItem(LLAVE_QUIEN_VIDEO, quienVideo());
  } catch (e) {
    // no pasa nada
  }
});

async function cargarVideoShow() {
  mensajeVideo("");
  try {
    videoShowDatos = await llamarWorker({ accion: "videoShowRecepcionDatos", clave: claveRecepcion });
  } catch (e) {
    videoShowDatos = null;
    mensajeVideo(e.message, "error");
  }
  pintarVideoShow();
}

function pintarVideoShow() {
  pintarConfigVideo();
  pintarResumenVideo();
  pintarListaVideo();
}

// ---------- Interruptor, precio y datos ----------
function pintarConfigVideo() {
  const c = videoShowDatos && videoShowDatos.config;
  const activo = !!c && c.activo === true;
  el("vsCajaInterruptor").className = "ficha-show " + (activo ? "activa" : "apagada");
  el("vsBtnEncender").classList.toggle("elegido", activo);
  el("vsBtnApagar").classList.toggle("elegido", !activo);
  el("vsBtnEncender").disabled = el("vsBtnApagar").disabled = !c || videoShowOcupado;
  el("vsPistaInterruptor").textContent = !c
    ? "No se pudo leer el estado."
    : activo
      ? "Encendido: las alumnas que salen en el show ven “🎬 Comprar video del show” en su portal. Se apaga solo el 1 de enero (las compras no se borran)."
      : "Apagado: el botón no aparece en ningún portal. Para encenderlo, primero guarda el precio y los datos de transferencia.";
  // No pisar lo que se está escribiendo.
  if (c) {
    const poner = (id, valor) => {
      if (document.activeElement !== el(id)) el(id).value = valor ?? "";
    };
    poner("vsInputPrecio", c.precio);
    poner("vsInputPrecioPreventa", c.precioPreventa);
    poner("vsInputPreventaHasta", c.preventaHasta);
    poner("vsInputNotaPrecio", c.notaPrecio);
    poner("vsInputTransferencia", c.datosTransferencia);
  }
  el("vsPrecioHoy").textContent = !c || !c.precioHoy
    ? ""
    : c.preventaVigente
      ? `Hoy se cobra: ${formatoQuetzales(c.precioHoy)} (preventa hasta el ${fechaDiaVideo(c.preventaHasta)}; después ${formatoQuetzales(c.precio)}).`
      : `Hoy se cobra: ${formatoQuetzales(c.precioHoy)} (precio normal${c.preventaHasta ? `; la preventa terminó el ${fechaDiaVideo(c.preventaHasta)}` : ""}).`;
}

// "5 de diciembre de 2026" de un "AAAA-MM-DD" (sin zona: es solo el día).
function fechaDiaVideo(dia) {
  const [a, m, d] = String(dia || "").split("-").map(Number);
  if (!a) return "";
  const meses = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  return `${d} de ${meses[m - 1]} de ${a}`;
}

let videoShowEncenderPendiente = null;
function pedirInterruptorVideo(activo) {
  const c = videoShowDatos && videoShowDatos.config;
  if (!c || c.activo === activo || videoShowOcupado) return;
  videoShowEncenderPendiente = activo;
  el("vsTextoConfirmar").textContent = activo
    ? "¿Encender la compra del video? Aparecerá el botón “🎬 Comprar video del show” en el portal de cada alumna que sale en el show."
    : "¿Apagar la compra del video? El botón desaparece de todos los portales. Las compras que ya existen no se borran.";
  el("vsConfirmarInterruptor").hidden = false;
}
el("vsBtnEncender")?.addEventListener("click", () => pedirInterruptorVideo(true));
el("vsBtnApagar")?.addEventListener("click", () => pedirInterruptorVideo(false));
el("vsBtnConfirmarNo")?.addEventListener("click", () => {
  el("vsConfirmarInterruptor").hidden = true;
  videoShowEncenderPendiente = null;
});
el("vsBtnConfirmarSi")?.addEventListener("click", async () => {
  if (videoShowEncenderPendiente === null) return;
  const activo = videoShowEncenderPendiente;
  el("vsConfirmarInterruptor").hidden = true;
  videoShowEncenderPendiente = null;
  await guardarConfigVideo({ activo }, activo ? "✅ Encendido: ya se ve en el portal." : "Apagado: ya no se ve en ningún portal.");
});

el("vsBtnGuardarConfig")?.addEventListener("click", () => {
  const precio = el("vsInputPrecio").value.trim();
  if (!precio) {
    mensajeVideo("Escribe el precio por USB.", "error");
    return;
  }
  guardarConfigVideo(
    {
      precio: Number(precio),
      precioPreventa: el("vsInputPrecioPreventa").value.trim(),
      preventaHasta: el("vsInputPreventaHasta").value,
      notaPrecio: el("vsInputNotaPrecio").value,
      datosTransferencia: el("vsInputTransferencia").value,
    },
    "✅ Precios, nota y datos guardados."
  );
});

async function guardarConfigVideo(cambios, textoOk) {
  if (videoShowOcupado) return;
  videoShowOcupado = true;
  pintarConfigVideo();
  el("vsBtnGuardarConfig").disabled = true;
  mensajeVideo("");
  try {
    const r = await llamarWorker({ accion: "videoShowGuardarConfig", clave: claveRecepcion, ...cambios });
    if (videoShowDatos) videoShowDatos.config = r.config;
    // Al guardar a propósito sí se pisa lo escrito con lo guardado.
    el("vsInputPrecio").value = r.config.precio ?? "";
    el("vsInputPrecioPreventa").value = r.config.precioPreventa ?? "";
    el("vsInputPreventaHasta").value = r.config.preventaHasta || "";
    el("vsInputNotaPrecio").value = r.config.notaPrecio || "";
    el("vsInputTransferencia").value = r.config.datosTransferencia || "";
    mensajeVideo(textoOk, "ok");
  } catch (e) {
    mensajeVideo(e.message, "error");
  } finally {
    videoShowOcupado = false;
    el("vsBtnGuardarConfig").disabled = false;
    pintarConfigVideo();
  }
}

// ---------- Resumen y filtros ----------
function pintarResumenVideo() {
  const cont = el("vsResumen");
  cont.innerHTML = "";
  if (!videoShowDatos) return;
  const r = videoShowDatos.resumen;
  const grande = crearEl("div", "vs-resumen-grande");
  grande.appendChild(crearEl("span", "vs-resumen-numero", String(r.porPreparar)));
  grande.appendChild(crearEl("span", "vs-resumen-texto", r.porPreparar === 1 ? "USB pagada por preparar y entregar" : "USB pagadas por preparar y entregar"));
  cont.appendChild(grande);
  const chico = crearEl(
    "p",
    "vs-resumen-detalle",
    `${r.pagadas} USB pagadas · ${r.entregadas} entregadas · ${r.porRevisar} comprobante(s) por revisar · ${r.pendientes} pendiente(s) de pago · Cobrado: ${formatoQuetzales(r.totalPagado)}`
  );
  cont.appendChild(chico);
}

document.querySelectorAll("[data-vs-filtro]").forEach((chip) => {
  chip.addEventListener("click", () => {
    videoShowFiltro = chip.dataset.vsFiltro;
    document.querySelectorAll("[data-vs-filtro]").forEach((c) => c.classList.toggle("activo", c === chip));
    pintarListaVideo();
  });
});

function pasaFiltroVideo(c) {
  if (videoShowFiltro === "revision") return c.estado === "Comprobante en revisión";
  if (videoShowFiltro === "pendiente") return c.estado === "Pendiente de pago";
  if (videoShowFiltro === "preparar") return c.estado === "Pagado" && !c.entregado;
  if (videoShowFiltro === "entregadas") return c.estado === "Pagado" && c.entregado;
  if (videoShowFiltro === "otras") return ["Rechazado", "Pago fallido", "Revertido"].includes(c.estado);
  return true;
}

// ---------- Lista ----------
const CLASE_ESTADO_VIDEO = {
  Pagado: "vs-estado-pagado",
  "Comprobante en revisión": "vs-estado-revision",
  "Pendiente de pago": "vs-estado-pendiente",
  Rechazado: "vs-estado-malo",
  "Pago fallido": "vs-estado-malo",
  Revertido: "vs-estado-gris",
};

function pintarListaVideo() {
  const cont = el("vsLista");
  cont.innerHTML = "";
  if (!videoShowDatos) {
    cont.appendChild(crearEl("p", "lista-vacia", "No se pudieron cargar las compras."));
    return;
  }
  const lista = videoShowDatos.compras.filter(pasaFiltroVideo);
  if (!lista.length) {
    cont.appendChild(crearEl("p", "lista-vacia", videoShowDatos.compras.length ? "Ninguna compra con este filtro." : "Todavía no hay compras."));
    return;
  }
  lista.forEach((c) => cont.appendChild(tarjetaCompraVideo(c)));
}

function tarjetaCompraVideo(c) {
  const t = crearEl("div", "show-tarjeta vs-tarjeta");
  const fila = crearEl("div", "show-tarjeta-fila");
  const texto = crearEl("div", "show-tarjeta-texto");
  texto.appendChild(crearEl("span", "show-tarjeta-nombre", c.alumna || "Sin nombre"));
  texto.appendChild(crearEl("span", "vs-tarjeta-sub", `${c.compraId} · ${fechaVideo(c.fecha)}`));
  fila.appendChild(texto);
  fila.appendChild(crearEl("span", "vs-estado " + (CLASE_ESTADO_VIDEO[c.estado] || "vs-estado-gris"), c.estado));
  t.appendChild(fila);

  const familia = [c.familia, c.telefono].filter(Boolean).join(" · ");
  if (familia) t.appendChild(crearEl("span", "vs-tarjeta-linea", "👪 " + familia));
  t.appendChild(
    crearEl("span", "vs-tarjeta-linea vs-tarjeta-fuerte", `${c.cantidad} USB × ${formatoQuetzales(c.precio)} = ${formatoQuetzales(c.monto)} · ${{ Paggo: "💳 Paggo", Efectivo: "💵 Efectivo" }[c.forma] || "🏦 Transferencia"}`)
  );
  if (c.vendidoEn === "Recepción") t.appendChild(crearEl("span", "vs-tarjeta-linea vs-vendida-academia", `🏫 Vendida en la academia${c.registradaPor ? ` por ${c.registradaPor}` : ""}`));
  if (c.fechaPago && c.estado === "Pagado") {
    t.appendChild(crearEl("span", "vs-tarjeta-linea", `Pagado: ${fechaVideo(c.fechaPago)}${c.revisadoPor ? ` · aprobó ${c.revisadoPor}` : ""}`));
  }
  if (c.estado === "Pagado") {
    t.appendChild(
      crearEl(
        "span",
        "vs-tarjeta-linea " + (c.entregado ? "vs-entregado" : "vs-por-entregar"),
        c.entregado ? `✅ Entregado: ${fechaVideo(c.entregadoFecha)}${c.entregadoPor ? ` (${c.entregadoPor})` : ""}` : "📦 Pendiente de entrega"
      )
    );
  }
  if (c.estado === "Rechazado" && c.motivo) t.appendChild(crearEl("span", "vs-tarjeta-linea vs-motivo", "Motivo del rechazo: " + c.motivo));

  if (c.comprobante) t.appendChild(bloqueComprobanteVideo(c));

  const acciones = crearEl("div", "show-acciones");
  if (c.forma === "Paggo" && c.estado === "Pendiente de pago" && c.linkPago) {
    acciones.appendChild(botonVideo("🔳 Mostrar QR", "btn-grande btn-chico vs-btn-abrir", async () => abrirQrVideo(c)));
    if (c.telefono) acciones.appendChild(botonVideo("📲 Mandar link por WhatsApp", "btn-grande btn-chico vs-btn-abrir", () => enviarLinkVideo(c)));
  } else if (c.forma === "Paggo" && ["Pendiente de pago", "Pago fallido"].includes(c.estado)) {
    acciones.appendChild(botonVideo("💳 Generar link de Paggo", "btn-grande btn-chico vs-btn-abrir", () => nuevoLinkVideo(c)));
  }
  if (c.forma === "Transferencia" && ["Pendiente de pago", "Rechazado", "Comprobante en revisión"].includes(c.estado)) {
    acciones.appendChild(botonComprobanteRecepcion(c));
  }
  if (c.estado === "Comprobante en revisión") {
    acciones.appendChild(botonVideo("✅ Aprobar pago", "btn-grande btn-siguiente btn-chico", () => revisarVideo(c, true)));
    acciones.appendChild(
      botonVideo("✖ Rechazar", "btn-grande btn-chico vs-btn-rechazar", async () => {
        videoShowRechazando = videoShowRechazando === c.compraId ? "" : c.compraId;
        pintarListaVideo();
      })
    );
  }
  if (c.estado === "Pagado" && !c.entregado) {
    acciones.appendChild(botonVideo(`📦 Marcar entregado (${c.cantidad} USB)`, "btn-grande btn-siguiente btn-chico", () => entregarVideo(c, true)));
  }
  if (c.estado === "Pagado" && c.entregado) {
    acciones.appendChild(botonVideo("↩️ Deshacer entrega", "btn-enlace", () => entregarVideo(c, false)));
  }
  if (acciones.children.length) t.appendChild(acciones);

  if (videoShowRechazando === c.compraId && c.estado === "Comprobante en revisión") {
    const caja = crearEl("div", "vs-rechazo");
    caja.appendChild(crearEl("p", "etiqueta-campo", "Motivo (la familia lo ve en su portal)"));
    const motivo = document.createElement("textarea");
    motivo.className = "input-textarea";
    motivo.rows = 2;
    motivo.maxLength = 300;
    motivo.placeholder = "Ej. No se ve el monto ni la fecha";
    caja.appendChild(motivo);
    caja.appendChild(botonVideo("Confirmar rechazo", "btn-grande btn-chico vs-btn-rechazar", () => revisarVideo(c, false, motivo.value)));
    t.appendChild(caja);
    setTimeout(() => motivo.focus(), 0);
  }

  if (c.historial) {
    const det = document.createElement("details");
    det.className = "vs-historial";
    det.appendChild(crearEl("summary", "", "Historial"));
    det.appendChild(crearEl("pre", "", c.historial));
    t.appendChild(det);
  }
  return t;
}

function botonVideo(texto, clase, alTocar) {
  const b = crearEl("button", clase, texto);
  b.type = "button";
  b.addEventListener("click", async () => {
    if (videoShowOcupado) return;
    videoShowOcupado = true;
    b.disabled = true;
    try {
      await alTocar();
    } finally {
      videoShowOcupado = false;
      b.disabled = false;
    }
  });
  return b;
}

// ---------- Comprobante ----------
async function urlComprobanteVideo(archivo) {
  if (urlsComprobantesVideo.has(archivo)) return urlsComprobantesVideo.get(archivo);
  const resp = await fetch(WORKER_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accion: "videoShowComprobanteRecepcion", clave: claveRecepcion, archivo }),
  });
  if (!resp.ok || (resp.headers.get("Content-Type") || "").includes("json")) throw new Error("No se pudo cargar el comprobante.");
  const url = URL.createObjectURL(await resp.blob());
  urlsComprobantesVideo.set(archivo, url);
  return url;
}

function bloqueComprobanteVideo(c) {
  const caja = crearEl("div", "vs-comprobante");
  const tipo = c.comprobanteTipo || c.comprobante.split(".").pop();
  caja.appendChild(crearEl("span", "vs-tarjeta-linea", `🧾 Comprobante (${tipo.toUpperCase()}) · ${fechaVideo(c.comprobanteFecha)}`));
  if (tipo === "pdf" || tipo === "heic") {
    // El PDF se abre en otra pestaña; el HEIC solo lo muestra Safari, así que
    // se abre igual (en Chrome se descarga).
    const b = crearEl("button", "btn-grande btn-chico vs-btn-abrir", tipo === "pdf" ? "📄 Abrir PDF" : "🖼️ Abrir foto (HEIC)");
    b.type = "button";
    b.addEventListener("click", async () => {
      const ventana = window.open("", "_blank");
      try {
        const url = await urlComprobanteVideo(c.comprobante);
        if (ventana) ventana.location = url;
        else window.location.href = url;
      } catch (e) {
        if (ventana) ventana.close();
        mensajeVideo(e.message, "error");
      }
    });
    caja.appendChild(b);
    return caja;
  }
  const boton = crearEl("button", "vs-mini");
  boton.type = "button";
  boton.setAttribute("aria-label", "Ver el comprobante en grande");
  const img = document.createElement("img");
  img.alt = "Comprobante de " + (c.alumna || "la compra");
  boton.appendChild(img);
  caja.appendChild(boton);
  urlComprobanteVideo(c.comprobante)
    .then((url) => (img.src = url))
    .catch(() => boton.classList.add("vs-mini-error"));
  boton.addEventListener("click", async () => {
    try {
      abrirVisorVideo(await urlComprobanteVideo(c.comprobante), img.alt);
    } catch (e) {
      mensajeVideo(e.message, "error");
    }
  });
  return caja;
}

function abrirVisorVideo(url, alt) {
  el("vsImgVisor").src = url;
  el("vsImgVisor").alt = alt;
  el("vsAbrirVisor").href = url;
  el("vsVisor").hidden = false;
}
function cerrarVisorVideo() {
  el("vsVisor").hidden = true;
}
el("vsBtnCerrarVisor")?.addEventListener("click", cerrarVisorVideo);
el("vsVisor")?.addEventListener("click", (e) => {
  if (e.target === el("vsVisor")) cerrarVisorVideo();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && el("vsVisor") && !el("vsVisor").hidden) cerrarVisorVideo();
});

// ---------- Acciones ----------
function reemplazarCompraVideo(nueva) {
  if (!videoShowDatos || !nueva) return;
  const i = videoShowDatos.compras.findIndex((c) => c.compraId === nueva.compraId);
  if (i >= 0) videoShowDatos.compras[i] = nueva;
}

async function revisarVideo(c, aprobar, motivo) {
  mensajeVideo("");
  try {
    const r = await llamarWorker({ accion: "videoShowRevisar", clave: claveRecepcion, compraId: c.compraId, aprobar, motivo, quien: quienVideo() });
    reemplazarCompraVideo(r.compra);
    videoShowRechazando = "";
    mensajeVideo(aprobar ? `✅ Pago de ${c.alumna} aprobado.` : `Comprobante de ${c.alumna} rechazado. La familia ve el motivo en su portal.`, "ok");
    await cargarVideoShow();
  } catch (e) {
    mensajeVideo(e.message, "error");
    if (e.datos && e.datos.compra) {
      reemplazarCompraVideo(e.datos.compra);
      pintarListaVideo();
    }
  }
}

async function entregarVideo(c, entregado) {
  mensajeVideo("");
  try {
    await llamarWorker({ accion: "videoShowEntregar", clave: claveRecepcion, compraId: c.compraId, entregado, quien: quienVideo() });
    mensajeVideo(entregado ? `✅ ${c.cantidad} USB de ${c.alumna} entregada(s).` : `Entrega de ${c.alumna} deshecha.`, "ok");
    await cargarVideoShow();
  } catch (e) {
    mensajeVideo(e.message, "error");
  }
}

// ==========================================
// VENTA EN ACADEMIA (2026-11-26): para quien llega a comprarlo. Siempre a
// nombre de una alumna; el precio lo calcula el Worker en ese momento
// (preventa o normal). Efectivo queda pagado al guardar; tarjeta genera el
// link de Paggo (QR en pantalla o WhatsApp a la familia); transferencia sube
// el comprobante ahí mismo y queda pagada al aprobarlo en la lista.
// ==========================================
let ventaVideo = null; // { previa, forma, archivo }
let ventaBusquedaTimer = null;
let ventaBusquedaN = 0;

function mensajeVenta(texto, tipo) {
  mensajeShow("vsVentaMensaje", texto, tipo);
}

el("vsBtnNuevaVenta")?.addEventListener("click", () => {
  const abierto = !el("vsVenta").hidden;
  el("vsVenta").hidden = abierto;
  if (!abierto) reiniciarVenta();
});
el("vsVentaCancelar")?.addEventListener("click", () => {
  el("vsVenta").hidden = true;
  ventaVideo = null;
});
el("vsVentaCambiarAlumna")?.addEventListener("click", reiniciarVenta);

function reiniciarVenta() {
  ventaVideo = null;
  el("vsVentaPasoAlumna").hidden = false;
  el("vsVentaPasoDatos").hidden = true;
  el("vsVentaBuscar").value = "";
  mensajeVenta("");
  buscarAlumnasVenta("");
  el("vsVentaBuscar").focus();
}

el("vsVentaBuscar")?.addEventListener("input", () => {
  clearTimeout(ventaBusquedaTimer);
  ventaBusquedaTimer = setTimeout(() => buscarAlumnasVenta(el("vsVentaBuscar").value), 300);
});

async function buscarAlumnasVenta(texto) {
  const n = ++ventaBusquedaN;
  const lista = el("vsVentaLista");
  lista.innerHTML = "";
  lista.appendChild(crearEl("p", "lista-vacia", "Buscando..."));
  try {
    const r = await llamarWorker({ accion: "videoShowBuscarAlumnas", clave: claveRecepcion, busqueda: texto.trim() });
    if (n !== ventaBusquedaN) return; // llegó una búsqueda más nueva
    lista.innerHTML = "";
    if (!texto.trim()) lista.appendChild(crearEl("p", "pista-campo", "Alumnas del show. Escribe un nombre o código para buscar entre todas."));
    if (!r.alumnas.length) lista.appendChild(crearEl("p", "lista-vacia", "No se encontró ninguna alumna."));
    r.alumnas.forEach((a) => {
      const b = crearEl("button", "vs-venta-alumna");
      b.type = "button";
      b.appendChild(crearEl("span", "vs-venta-alumna-nombre", a.nombre));
      const extra = [a.codigo ? `Código ${a.codigo}` : "", a.estado, a.saleEnShow ? "" : "No sale en el show"].filter(Boolean).join(" · ");
      if (extra) b.appendChild(crearEl("span", "vs-venta-alumna-extra" + (a.saleEnShow ? "" : " vs-no-show"), extra));
      b.addEventListener("click", () => elegirAlumnaVenta(a));
      lista.appendChild(b);
    });
    if (r.hayMas) lista.appendChild(crearEl("p", "pista-campo", "Hay más resultados: escribe más letras del nombre."));
  } catch (e) {
    if (n === ventaBusquedaN) {
      lista.innerHTML = "";
      mensajeVenta(e.message, "error");
    }
  }
}

async function elegirAlumnaVenta(a) {
  mensajeVenta("Cargando...");
  try {
    const previa = await llamarWorker({ accion: "videoShowVentaPrevia", clave: claveRecepcion, alumnaId: a.id });
    ventaVideo = { previa, forma: "", archivo: null };
    mensajeVenta("");
    pintarVenta();
  } catch (e) {
    mensajeVenta(e.message, "error");
  }
}

function pintarVenta() {
  const p = ventaVideo.previa;
  el("vsVentaPasoAlumna").hidden = true;
  el("vsVentaPasoDatos").hidden = false;
  el("vsVentaNombre").textContent = p.alumna.nombre;
  el("vsVentaFamilia").textContent = [p.alumna.familia, p.alumna.telefono].filter(Boolean).join(" · ") || "Sin responsable ni teléfono en la ficha";
  el("vsVentaNoShow").hidden = p.saleEnShow;
  el("vsVentaNoShowTexto").textContent = `⚠️ ${p.alumna.nombre} no está en el listado del show.`;
  el("vsVentaConfirmarNoShow").checked = false;

  const aviso = el("vsVentaAvisoFamilia");
  aviso.innerHTML = "";
  const compras = [...p.propias, ...p.familia];
  aviso.hidden = !compras.length;
  if (compras.length) {
    aviso.appendChild(crearEl("p", "vs-tarjeta-fuerte", "⚠️ Esta familia ya tiene compras del Video Show:"));
    compras.forEach((c) =>
      aviso.appendChild(crearEl("p", "", `${c.alumna}: ${c.cantidad} USB · ${c.estado}${c.entregado ? " · entregado" : ""} (${c.compraId})`))
    );
    aviso.appendChild(crearEl("p", "", "Confirma con la familia que de verdad quieren otra antes de cobrar."));
  }

  el("vsVentaPrecio").textContent = p.preventa
    ? `Precio de preventa: ${formatoQuetzales(p.precio)} c/u (hasta el ${fechaDiaVideo(p.preventa.hasta)}; después ${formatoQuetzales(p.preventa.precioNormal)})`
    : `Precio: ${formatoQuetzales(p.precio)} c/u`;
  const sel = el("vsVentaCantidad");
  sel.innerHTML = "";
  for (let i = 1; i <= p.maxCantidad; i++) {
    const o = document.createElement("option");
    o.value = String(i);
    o.textContent = String(i);
    sel.appendChild(o);
  }
  el("vsVentaArchivo").value = "";
  el("vsVentaArchivoTexto").textContent = "📎 Elegir comprobante (foto o PDF)";
  el("vsVentaEntregado").checked = false;
  elegirFormaVenta("");
  pintarTotalVenta();
}

function pintarTotalVenta() {
  if (!ventaVideo) return;
  const n = Number(el("vsVentaCantidad").value) || 1;
  el("vsVentaTotal").textContent = `Total: ${formatoQuetzales(Math.round(ventaVideo.previa.precio * 100) * n / 100)}`;
}
el("vsVentaCantidad")?.addEventListener("change", pintarTotalVenta);

document.querySelectorAll("[data-vs-venta-forma]").forEach((chip) =>
  chip.addEventListener("click", () => elegirFormaVenta(chip.dataset.vsVentaForma))
);

function elegirFormaVenta(forma) {
  if (!ventaVideo) return;
  ventaVideo.forma = forma;
  document.querySelectorAll("[data-vs-venta-forma]").forEach((c) => c.classList.toggle("activo", c.dataset.vsVentaForma === forma));
  el("vsVentaEntregadoCaja").hidden = forma !== "efectivo";
  el("vsVentaArchivoCaja").hidden = forma !== "transferencia";
  el("vsVentaPistaForma").textContent = {
    efectivo: "Queda pagada al guardar y se anota sola en 💵 Ingresos diarios.",
    paggo: "Se genera el link de Paggo: muéstralo como QR o mándalo por WhatsApp a la familia. Queda pagada sola cuando Paggo confirme.",
    transferencia: "Sube el comprobante; la venta queda “Comprobante en revisión” y se paga al aprobarla en la lista.",
  }[forma] || "";
}

el("vsVentaArchivo")?.addEventListener("change", () => {
  const archivo = el("vsVentaArchivo").files && el("vsVentaArchivo").files[0];
  if (!ventaVideo || !archivo) return;
  const error = errorArchivoParaAirtable(archivo);
  if (error) {
    mensajeVenta(error, "error");
    el("vsVentaArchivo").value = "";
    return;
  }
  ventaVideo.archivo = archivo;
  el("vsVentaArchivoTexto").textContent = `📎 ${archivo.name} (cambiar)`;
  mensajeVenta("");
});

el("vsVentaGuardar")?.addEventListener("click", async () => {
  if (!ventaVideo || videoShowOcupado) return;
  const v = ventaVideo;
  if (!v.forma) return mensajeVenta("Elige la forma de pago.", "error");
  if (!v.previa.saleEnShow && !el("vsVentaConfirmarNoShow").checked) {
    return mensajeVenta("Esta alumna no sale en el show: marca “Sí, vender igual” para continuar.", "error");
  }
  if (v.forma === "transferencia" && !v.archivo) return mensajeVenta("Sube el comprobante de la transferencia.", "error");
  videoShowOcupado = true;
  el("vsVentaGuardar").disabled = true;
  mensajeVenta("Guardando...");
  try {
    const cuerpo = {
      accion: "videoShowVentaAcademia",
      clave: claveRecepcion,
      alumnaId: v.previa.alumna.id,
      cantidad: Number(el("vsVentaCantidad").value) || 1,
      forma: v.forma,
      entregado: v.forma === "efectivo" && el("vsVentaEntregado").checked,
      confirmarNoShow: !v.previa.saleEnShow,
      precioVisto: v.previa.precio,
      quien: quienVideo(),
    };
    if (v.forma === "transferencia") cuerpo.archivoBase64 = (await prepararArchivoParaAirtable(v.archivo)).base64;
    const r = await llamarWorker(cuerpo);
    el("vsVenta").hidden = true;
    ventaVideo = null;
    const c = r.compra;
    mensajeVideo(
      c.forma === "Efectivo"
        ? r.avisoIngreso || `✅ Venta guardada: ${c.cantidad} USB para ${c.alumna}, ${formatoQuetzales(c.monto)} en efectivo${c.entregado ? " (entregada)" : ""}. Ya quedó anotada en 💵 Ingresos diarios.`
        : c.forma === "Paggo"
          ? r.avisoLink || `✅ Link de Paggo listo para ${c.alumna}: muéstrale el QR o mándalo por WhatsApp.`
          : `✅ Venta guardada con su comprobante: apruébala en la lista cuando la revises.`,
      r.avisoLink || r.avisoIngreso ? "error" : "ok"
    );
    await cargarVideoShow();
    if (c.forma === "Paggo" && c.linkPago) abrirQrVideo(c);
  } catch (e) {
    if (e.datos && e.datos.precioCambio) {
      v.previa.precio = e.datos.precio;
      pintarVenta();
    }
    mensajeVenta(e.message, "error");
  } finally {
    videoShowOcupado = false;
    el("vsVentaGuardar").disabled = false;
  }
});

// ---------- QR y WhatsApp del link de Paggo ----------
function abrirQrVideo(c) {
  const qr = qrcode(0, "M");
  qr.addData(c.linkPago);
  qr.make();
  el("vsQrImagen").innerHTML = qr.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
  el("vsQrTitulo").textContent = `${c.alumna} · ${c.cantidad} USB · ${formatoQuetzales(c.monto)}`;
  el("vsQrLink").href = c.linkPago;
  el("vsQrLink").textContent = c.linkPago;
  el("vsQr").hidden = false;
}
function cerrarQrVideo() {
  el("vsQr").hidden = true;
  // Al cerrar, por si ya pagaron mientras tanto.
  cargarVideoShow();
}
el("vsBtnCerrarQr")?.addEventListener("click", cerrarQrVideo);
el("vsQr")?.addEventListener("click", (e) => {
  if (e.target === el("vsQr")) cerrarQrVideo();
});

async function enviarLinkVideo(c) {
  mensajeVideo("");
  try {
    await llamarWorker({ accion: "videoShowEnviarLink", clave: claveRecepcion, compraId: c.compraId, quien: quienVideo() });
    mensajeVideo(`✅ Link mandado por WhatsApp a la familia de ${c.alumna}.`, "ok");
    await cargarVideoShow();
  } catch (e) {
    mensajeVideo(e.message, "error");
  }
}

async function nuevoLinkVideo(c) {
  mensajeVideo("");
  try {
    const r = await llamarWorker({ accion: "videoShowLinkRecepcion", clave: claveRecepcion, compraId: c.compraId });
    await cargarVideoShow();
    abrirQrVideo(r.compra);
  } catch (e) {
    mensajeVideo(e.message, "error");
  }
}

// Comprobante subido en Recepción para una transferencia que no lo tenía.
function botonComprobanteRecepcion(c) {
  const label = crearEl("label", "btn-grande btn-chico vs-btn-abrir");
  const span = crearEl("span", "", c.comprobante ? "📎 Cambiar comprobante" : "📎 Subir comprobante");
  const input = document.createElement("input");
  input.type = "file";
  input.accept = "image/*,.heic,.heif,.pdf,application/pdf";
  input.hidden = true;
  input.addEventListener("change", async () => {
    const archivo = input.files && input.files[0];
    input.value = "";
    if (!archivo || videoShowOcupado) return;
    videoShowOcupado = true;
    span.textContent = "Subiendo...";
    try {
      const listo = await prepararArchivoParaAirtable(archivo);
      await llamarWorker({ accion: "videoShowComprobanteDesdeRecepcion", clave: claveRecepcion, compraId: c.compraId, archivoBase64: listo.base64, quien: quienVideo() });
      mensajeVideo(`✅ Comprobante de ${c.alumna} subido. Ya lo puedes aprobar.`, "ok");
      await cargarVideoShow();
    } catch (e) {
      span.textContent = "📎 Subir comprobante";
      mensajeVideo(e.message, "error");
    } finally {
      videoShowOcupado = false;
    }
  });
  label.appendChild(span);
  label.appendChild(input);
  return label;
}
