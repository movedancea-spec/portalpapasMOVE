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
    crearEl("span", "vs-tarjeta-linea vs-tarjeta-fuerte", `${c.cantidad} USB × ${formatoQuetzales(c.precio)} = ${formatoQuetzales(c.monto)} · ${c.forma === "Paggo" ? "💳 Paggo" : "🏦 Transferencia"}`)
  );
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
