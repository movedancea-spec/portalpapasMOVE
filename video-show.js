// ==========================================
// VIDEO DEL SHOW (2026-11-26) — portal de familias
// Botón "🎬 Comprar Video Show" del perfil y su pantalla. Va aparte de
// portal.js y usa sus funciones (llamarWorker, credencialesAlumna,
// alumnaSeleccionada, comprimirFoto, leerArchivoBase64, mostrarPantalla).
// El Worker decide todo (videoShowDeAlumna): si el interruptor está
// encendido, si la alumna sale en el show, el precio y el total. La página
// solo muestra y pide. Nada de alert/confirm: el aviso de hermanas va en la
// misma pantalla.
// ==========================================
(function () {
  "use strict";

  let datosVideo = null; // respuesta de videoShowDeAlumna
  let alumnaDelVideo = "";
  let cantidad = 1;
  let confirmoFamilia = false;
  let ocupado = false;

  const $ = (id) => document.getElementById(id);
  const crear = (tag, clase, texto) => {
    const n = document.createElement(tag);
    if (clase) n.className = clase;
    if (texto !== undefined) n.textContent = texto;
    return n;
  };
  const quetzales = (m) => "Q" + Number(m || 0).toLocaleString("es-GT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const BADGE = { pendiente: "badge-pendiente", revision: "badge-pendiente", pagado: "badge-pagado", entregado: "badge-pagado", rechazado: "badge-malo", fallido: "badge-malo", revertido: "badge-neutro" };
  const FECHA = new Intl.DateTimeFormat("es-GT", { timeZone: "America/Guatemala", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  const fecha = (iso) => (iso ? FECHA.format(new Date(iso)) : "");
  // En el portal nunca se dice la palabra del dispositivo (decisión de Ana):
  // siempre "Video Show" ("1 Video Show", "2 Video Show").
  const cuantosVideoShow = (n) => `${n} Video Show`;

  function mensaje(texto, tipo) {
    const m = $("vsMensaje");
    m.textContent = texto || "";
    m.className = "vs-mensaje" + (tipo ? " vs-mensaje-" + tipo : "");
    m.hidden = !texto;
  }

  async function pedir(payload) {
    return await llamarWorker({ ...payload, alumnaId: alumnaDelVideo, ...credencialesAlumna() });
  }

  // Se llama al abrir el perfil (portal.js). Si falla, el botón no se ve.
  window.actualizarVideoShow = async function () {
    const boton = $("btnVideoShow");
    if (!boton) return;
    boton.hidden = true;
    datosVideo = null;
    if (!alumnaSeleccionada) return;
    const id = alumnaSeleccionada.id;
    try {
      const d = await llamarWorker({ accion: "videoShowDeAlumna", alumnaId: id, ...credencialesAlumna() });
      if (!alumnaSeleccionada || alumnaSeleccionada.id !== id) return;
      alumnaDelVideo = id;
      datosVideo = d.activo ? d : null;
      boton.textContent = d.boton || "🎬 Comprar Video Show";
      boton.hidden = !d.activo;
    } catch (e) {
      boton.hidden = true;
    }
  };

  async function recargar() {
    try {
      const d = await pedir({ accion: "videoShowDeAlumna" });
      datosVideo = d.activo ? d : null;
      if ($("btnVideoShow")) {
        $("btnVideoShow").textContent = d.boton || "🎬 Comprar Video Show";
        $("btnVideoShow").hidden = !d.activo;
      }
    } catch (e) {
      mensaje(e.message, "error");
    }
    pintar();
  }

  function abrir() {
    cantidad = 1;
    confirmoFamilia = false;
    mensaje("");
    pintar();
    mostrarPantalla("pantallaVideoShow");
    window.scrollTo({ top: 0 });
    recargar();
  }

  // ---------- Pintar ----------
  function pintar() {
    const cont = $("vsContenido");
    cont.innerHTML = "";
    if (!datosVideo) {
      cont.appendChild(crear("p", "lista-alumnas-aviso", "La compra del video no está disponible en este momento."));
      return;
    }
    const d = datosVideo;
    if (d.compras.length) {
      cont.appendChild(crear("p", "vs-subtitulo", d.compras.length > 1 ? "Tus compras" : "Tu compra"));
      d.compras.forEach((c) => cont.appendChild(tarjetaCompra(c)));
    }
    if (d.puedeComprar) cont.appendChild(bloqueComprar(d));
  }

  function fila(izq, der) {
    const f = crear("div", "pago-especial-fila");
    f.appendChild(crear("span", "", izq));
    f.appendChild(crear("span", "", der));
    return f;
  }

  function datosTransferencia() {
    const caja = crear("div", "vs-transferencia");
    caja.appendChild(crear("p", "vs-transferencia-titulo", "🏦 Datos para transferir"));
    caja.appendChild(crear("pre", "vs-transferencia-datos", datosVideo.datosTransferencia));
    return caja;
  }

  function tarjetaCompra(c) {
    const card = crear("div", "pago-especial-card vs-compra");
    const titulo = crear("div", "pago-especial-titulo");
    titulo.appendChild(crear("span", "pago-especial-tipo", `${cuantosVideoShow(c.cantidad)} · ${quetzales(c.monto)}`));
    titulo.appendChild(crear("span", "badge-estado " + (BADGE[c.clave] || "badge-neutro"), c.estado));
    card.appendChild(titulo);
    card.appendChild(fila("Compra", c.compraId));
    card.appendChild(fila("Fecha", fecha(c.fecha)));
    card.appendChild(fila("Forma de pago", { Paggo: "Tarjeta (Paggo)", Efectivo: "Efectivo (en la academia)" }[c.forma] || "Transferencia"));
    if (c.entregadoFecha) card.appendChild(fila("Entregado", fecha(c.entregadoFecha)));

    if (c.clave === "pagado") card.appendChild(crear("p", "vs-nota", "📦 Recógela en Recepción de la academia."));
    if (c.clave === "rechazado" && c.motivo) {
      const m = crear("p", "vs-motivo");
      m.appendChild(crear("strong", "", "Motivo: "));
      m.appendChild(document.createTextNode(c.motivo));
      card.appendChild(m);
      card.appendChild(crear("p", "vs-nota", "Sube el comprobante otra vez y lo volvemos a revisar."));
    }
    if (c.clave === "revision") card.appendChild(crear("p", "vs-nota", "Recepción lo va a revisar. Aquí vas a ver cuando quede aprobado."));

    const acciones = crear("div", "vs-acciones");
    if (c.forma === "Paggo" && c.clave === "pendiente" && c.linkPago) {
      const a = crear("a", "btn-grande btn-siguiente vs-boton-link", "💳 Pagar con tarjeta");
      a.href = c.linkPago;
      a.target = "_blank";
      a.rel = "noopener";
      acciones.appendChild(a);
      acciones.appendChild(crear("p", "vs-nota", "Al terminar de pagar, vuelve aquí: se marca solo como pagado."));
    } else if (c.puedeCambiarForma && (c.forma === "Paggo" || c.clave === "rechazado")) {
      acciones.appendChild(boton(c.forma === "Paggo" ? "💳 Generar link de pago" : "💳 Pagar con tarjeta en su lugar", "btn-secundario", () => generarLink(c)));
    }
    if (c.puedeSubirComprobante) {
      card.appendChild(datosTransferencia());
      acciones.appendChild(botonArchivo(c));
    }
    if (c.tieneComprobante && (c.clave === "revision" || c.clave === "rechazado" || c.clave === "pagado" || c.clave === "entregado")) {
      acciones.appendChild(boton(c.comprobantePdf ? "📄 Ver mi comprobante" : "🖼️ Ver mi comprobante", "btn-enlace", () => verComprobante(c)));
    }
    if (c.puedeCambiarForma && c.forma === "Paggo" && datosVideo.datosTransferencia) {
      acciones.appendChild(boton("🏦 Pagar por transferencia en su lugar", "btn-enlace", () => pasarATransferencia(c)));
    }
    if (acciones.children.length) card.appendChild(acciones);
    return card;
  }

  function boton(texto, clase, alTocar) {
    const b = crear("button", clase, texto);
    b.type = "button";
    b.addEventListener("click", async () => {
      if (ocupado) return;
      ocupado = true;
      b.disabled = true;
      try {
        await alTocar(b);
      } finally {
        ocupado = false;
        b.disabled = false;
      }
    });
    return b;
  }

  // El input va dentro de un <label>: así el selector se abre en el mismo
  // toque (Safari y Android no lo abren si se llama después de un await).
  function botonArchivo(c) {
    const label = crear("label", "btn-grande btn-siguiente vs-boton-archivo");
    const span = crear("span", "", c.tieneComprobante ? "📎 Subir otro comprobante" : "📎 Subir comprobante (foto o PDF)");
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*,.heic,.heif,.pdf,application/pdf";
    input.hidden = true;
    input.addEventListener("change", () => {
      const archivo = input.files && input.files[0];
      input.value = "";
      if (archivo) subirComprobante(c, archivo, span);
    });
    label.appendChild(span);
    label.appendChild(input);
    return label;
  }

  function bloqueComprar(d) {
    const caja = crear("div", "pago-especial-card vs-comprar");
    caja.appendChild(crear("p", "vs-subtitulo", d.compras.length ? "🎬 Comprar otro Video Show" : "🎬 Video Show"));
    caja.appendChild(crear("p", "vs-explica", "El Video Show se entrega en la academia."));
    // Durante la preventa, "Precio de preventa"; al terminar, el Worker ya
    // manda el normal (no hay que tocar nada).
    caja.appendChild(fila(d.preventa ? "Precio de preventa" : "Precio por Video Show", quetzales(d.precio)));
    if (d.notaPrecio) caja.appendChild(crear("p", "vs-nota-precio", d.notaPrecio));

    const selector = crear("div", "vs-cantidad");
    selector.appendChild(crear("span", "vs-cantidad-etiqueta", "Cantidad de Video Show"));
    const menos = crear("button", "vs-cantidad-btn", "−");
    const numero = crear("span", "vs-cantidad-numero", String(cantidad));
    const mas = crear("button", "vs-cantidad-btn", "+");
    [menos, mas].forEach((b) => (b.type = "button"));
    menos.setAttribute("aria-label", "Un Video Show menos");
    mas.setAttribute("aria-label", "Un Video Show más");
    const total = fila("Total", quetzales(d.precio * cantidad));
    total.classList.add("vs-total");
    const cambiar = (delta) => {
      cantidad = Math.min(d.maxCantidad, Math.max(1, cantidad + delta));
      numero.textContent = String(cantidad);
      total.lastChild.textContent = quetzales(Math.round(d.precio * 100) * cantidad / 100);
      menos.disabled = cantidad <= 1;
      mas.disabled = cantidad >= d.maxCantidad;
    };
    menos.addEventListener("click", () => cambiar(-1));
    mas.addEventListener("click", () => cambiar(1));
    selector.appendChild(menos);
    selector.appendChild(numero);
    selector.appendChild(mas);
    caja.appendChild(selector);
    caja.appendChild(total);
    cambiar(0);

    // Hermanas: avisar antes de pagar dos veces sin querer.
    if (d.familia.length && !confirmoFamilia) {
      const aviso = crear("div", "vs-aviso-familia");
      aviso.appendChild(crear("p", "vs-aviso-familia-titulo", "⚠️ Tu familia ya tiene una compra del video"));
      d.familia.forEach((f) => aviso.appendChild(crear("p", "", `${f.alumna}: ${cuantosVideoShow(f.cantidad)} · ${f.estado}`)));
      aviso.appendChild(crear("p", "", "Es el mismo Video Show para todas. Si es para la misma casa, no hace falta comprar otro."));
      const seguir = crear("button", "btn-secundario vs-seguir", "Sí, quiero comprar otro Video Show");
      seguir.type = "button";
      seguir.addEventListener("click", () => {
        confirmoFamilia = true;
        pintar();
      });
      aviso.appendChild(seguir);
      caja.appendChild(aviso);
      return caja;
    }

    caja.appendChild(boton("💳 Pagar con tarjeta", "btn-grande btn-siguiente", () => comprar("paggo")));
    if (d.datosTransferencia) caja.appendChild(boton("🏦 Pagar por transferencia", "btn-secundario vs-boton-ancho", () => comprar("transferencia")));
    return caja;
  }

  // ---------- Acciones ----------
  async function comprar(forma) {
    mensaje("");
    try {
      const r = await pedir({ accion: "videoShowComprar", cantidad, forma, precioVisto: datosVideo && datosVideo.precio });
      if (r.avisoLink) mensaje(r.avisoLink, "error");
      else
        mensaje(
          forma === "paggo"
            ? "✅ Listo. Toca «💳 Pagar con tarjeta» para pagar."
            : "✅ Listo. Transfiere a la cuenta de abajo y sube aquí la foto o el PDF del comprobante.",
          "ok"
        );
      confirmoFamilia = false;
      cantidad = 1;
      await recargar();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      // Terminó la preventa mientras la página estaba abierta: precio nuevo a la vista.
      if (/precio cambió/i.test(e.message)) await recargar();
      mensaje(e.message, "error");
    }
  }

  async function generarLink(c) {
    mensaje("");
    try {
      await pedir({ accion: "videoShowLinkPago", compraId: c.compraId });
      mensaje("✅ Link listo. Toca «💳 Pagar con tarjeta».", "ok");
      await recargar();
    } catch (e) {
      mensaje(e.message, "error");
    }
  }

  async function pasarATransferencia(c) {
    mensaje("");
    try {
      await pedir({ accion: "videoShowPasarATransferencia", compraId: c.compraId });
      mensaje("Listo: transfiere a la cuenta que aparece en tu compra y sube el comprobante.", "ok");
      await recargar();
    } catch (e) {
      mensaje(e.message, "error");
    }
  }

  const MAX_BYTES = 5 * 1024 * 1024;
  const esPdf = (a) => a.type === "application/pdf" || /\.pdf$/i.test(a.name);
  const esHeic = (a) => /heic|heif/i.test(a.type) || /\.(heic|heif)$/i.test(a.name);
  const esFoto = (a) => a.type.startsWith("image/") || esHeic(a);

  // Fotos: a JPG de 2000 px en el celular. Si el navegador no puede abrirla
  // (HEIC en Android o en Chrome de computadora) y pesa 5 MB o menos, va tal cual.
  async function prepararComprobante(archivo) {
    if (esPdf(archivo)) {
      if (archivo.size > MAX_BYTES) throw new Error(`El PDF pesa ${(archivo.size / 1048576).toFixed(1)} MB y el máximo es 5 MB. Mándalo como foto.`);
      return archivo;
    }
    if (!esFoto(archivo)) throw new Error("El comprobante tiene que ser una foto (JPG, PNG o HEIC) o un PDF.");
    try {
      const comprimida = await comprimirFoto(archivo, typeof LADO_MAX_FOTO === "number" ? LADO_MAX_FOTO : 2000, 0.82);
      if (comprimida.size <= MAX_BYTES) return comprimida;
    } catch (e) {
      // sigue abajo
    }
    if (archivo.size <= MAX_BYTES) return archivo;
    throw new Error("No se pudo preparar la foto (pesa más de 5 MB). Toma una captura de pantalla del comprobante y súbela.");
  }

  async function subirComprobante(c, archivo, span) {
    if (ocupado) return;
    ocupado = true;
    const antes = span.textContent;
    span.textContent = "Subiendo...";
    mensaje("");
    try {
      const listo = await prepararComprobante(archivo);
      await pedir({ accion: "videoShowSubirComprobante", compraId: c.compraId, archivoBase64: await leerArchivoBase64(listo) });
      mensaje("✅ Comprobante enviado. Recepción lo va a revisar.", "ok");
      await recargar();
    } catch (e) {
      span.textContent = antes;
      mensaje(e.message, "error");
    } finally {
      ocupado = false;
    }
  }

  // La pestaña se abre en el mismo toque (Safari bloquea window.open
  // después de un await) y luego se le pone el archivo.
  async function verComprobante(c) {
    const ventana = window.open("", "_blank");
    try {
      const res = await fetch(WORKER_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // conAccesoPrueba (portal.js): que también funcione probando en mantenimiento.
        body: JSON.stringify((typeof conAccesoPrueba === "function" ? conAccesoPrueba : (x) => x)({ accion: "videoShowComprobanteFamilia", compraId: c.compraId, alumnaId: alumnaDelVideo, ...credencialesAlumna() })),
      });
      if (!res.ok || (res.headers.get("Content-Type") || "").includes("json")) throw new Error("No se pudo abrir el comprobante.");
      const url = URL.createObjectURL(await res.blob());
      if (ventana) ventana.location = url;
      else window.location.href = url;
    } catch (e) {
      if (ventana) ventana.close();
      mensaje(e.message, "error");
    }
  }

  // Al volver de pagar en Paggo (otra pestaña), se pone al día sola.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && $("pantallaVideoShow") && !$("pantallaVideoShow").hidden && !ocupado) recargar();
  });

  $("btnVideoShow")?.addEventListener("click", abrir);
  $("btnAtrasVideoShow")?.addEventListener("click", () => {
    mostrarPantalla("pantallaPerfil");
    window.actualizarVideoShow();
  });
})();
