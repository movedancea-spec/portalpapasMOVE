// ==========================================
// ACTUALIZACIÓN DE DATOS (2026-12-14) — portal de familias
// Tarjeta «📝 Actualiza tus datos {año}» del perfil y su formulario. Va
// aparte de portal.js y usa sus funciones (llamarWorker, credencialesAlumna,
// alumnaSeleccionada, prepararArchivoParaAirtable, mostrarPantalla,
// mostrarPerfilDesdeDatos). El Worker decide todo: si le toca a esta
// alumna, qué campos (ficha de Academia o de Adultos), qué términos
// (Academia, Adultos o Grupo especial) y revisa lo que llega. Sin
// alert/confirm: los errores salen en la misma pantalla.
// ==========================================
(function () {
  "use strict";

  let estado = null; // respuesta de actualizacionDatosEstado
  let form = null; // respuesta de actualizacionDatosFormulario
  let alumnaDelForm = "";
  let eligio = "MENOR";
  let valores = {}; // lo escrito, por id de campo (sobrevive al cambiar menor/adulta)
  let participaShow = "";
  let fotoNueva = null; // File
  let enviando = false;

  const $ = (id) => document.getElementById(id);
  const crear = (tag, clase, texto) => {
    const n = document.createElement(tag);
    if (clase) n.className = clase;
    if (texto !== undefined) n.textContent = texto;
    return n;
  };
  const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

  function mensaje(texto, tipo) {
    const m = $("adMensaje");
    m.textContent = texto || "";
    m.className = "vs-mensaje" + (tipo ? " vs-mensaje-" + tipo : "");
    m.hidden = !texto;
    if (texto) m.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  const pedir = (payload) => llamarWorker({ ...payload, alumnaId: alumnaDelForm, ...credencialesAlumna() });

  function pintarTarjeta() {
    const b = $("btnActualizaDatos");
    if (!b) return;
    // Menú nuevo (2026-12-22, decisión de Ana): el aviso de arriba del Inicio
    // solo sale mientras falta actualizar; ya completa, desaparece y queda el
    // botón de «Más» (btnActualizaDatosMas) para volver a verlos.
    const mas = $("btnActualizaDatosMas");
    const visible = !!(estado && estado.visible);
    const yaCompleta = visible && estado.estado === "completa";
    if (mas) {
      mas.hidden = !visible;
      if (visible) mas.textContent = yaCompleta ? `✅ Mis datos ${estado.anio}: actualizados el ${estado.fechaTexto}` : `📝 Actualiza tus datos ${estado.anio}`;
    }
    b.hidden = !visible || (mas && yaCompleta);
    if (b.hidden) return;
    const completa = estado.estado === "completa";
    b.classList.toggle("ad-tarjeta-lista", completa);
    b.textContent = completa
      ? `✅ Datos actualizados el ${estado.fechaTexto}`
      : estado.estado === "anterior"
        ? `📝 Acepta los términos nuevos ${estado.anio}`
        : `📝 Actualiza tus datos ${estado.anio}`;
  }

  // Se llama al abrir el perfil (portal.js). Si falla, la tarjeta no se ve.
  window.actualizarActualizacionDatos = async function () {
    const b = $("btnActualizaDatos");
    if (!b) return;
    b.hidden = true;
    if ($("btnActualizaDatosMas")) $("btnActualizaDatosMas").hidden = true;
    estado = null;
    if (!alumnaSeleccionada) return;
    const id = alumnaSeleccionada.id;
    try {
      const d = await llamarWorker({ accion: "actualizacionDatosEstado", alumnaId: id, ...credencialesAlumna() });
      if (!alumnaSeleccionada || alumnaSeleccionada.id !== id) return;
      estado = d;
      pintarTarjeta();
    } catch (e) {
      // Sin tarjeta; el resto del perfil sigue igual.
    }
  };

  async function abrir() {
    if (!alumnaSeleccionada) return;
    alumnaDelForm = alumnaSeleccionada.id;
    form = null;
    fotoNueva = null;
    $("adContenido").innerHTML = "";
    mensaje("Cargando...");
    mostrarPantalla("pantallaActualizaDatos");
    window.scrollTo({ top: 0 });
    try {
      form = await pedir({ accion: "actualizacionDatosFormulario" });
      eligio = form.eligioSugerido === "ADULTA" ? "ADULTA" : "MENOR";
      valores = { ...form.valores };
      participaShow = form.participaShow === "SI" || form.participaShow === "NO" ? form.participaShow : "";
      $("adTitulo").textContent = `📝 Actualiza tus datos ${form.anio}`;
      mensaje("");
      pintarFormulario();
    } catch (e) {
      mensaje(e.message, "error");
    }
  }

  // ---------- Campos ----------

  function opcion(valor, texto) {
    const o = document.createElement("option");
    o.value = valor;
    o.textContent = texto;
    return o;
  }

  // Cumpleaños con tres selects (en Android el calendario obliga a
  // retroceder mes por mes), como la ficha del campamento.
  function campoFecha(c) {
    const fila = crear("div", "ad-fila-fecha");
    const [a, m, d] = String(valores[c.id] || "").split("-");
    const dia = crear("select", "input-cumple");
    const mes = crear("select", "input-cumple");
    const anio = crear("select", "input-cumple");
    dia.setAttribute("aria-label", "Día");
    mes.setAttribute("aria-label", "Mes");
    anio.setAttribute("aria-label", "Año");
    dia.appendChild(opcion("", "Día"));
    for (let i = 1; i <= 31; i++) dia.appendChild(opcion(String(i).padStart(2, "0"), String(i)));
    mes.appendChild(opcion("", "Mes"));
    MESES.forEach((n, i) => mes.appendChild(opcion(String(i + 1).padStart(2, "0"), n)));
    anio.appendChild(opcion("", "Año"));
    const actual = Number((form.hoy || "").slice(0, 4)) || new Date().getFullYear();
    for (let i = actual; i > actual - 100; i--) anio.appendChild(opcion(String(i), String(i)));
    if (a && ![...anio.options].some((o) => o.value === a)) anio.appendChild(opcion(a, a));
    dia.value = d || "";
    mes.value = m || "";
    anio.value = a || "";
    const sincronizar = () => {
      valores[c.id] = dia.value && mes.value && anio.value ? `${anio.value}-${mes.value}-${dia.value}` : dia.value || mes.value || anio.value ? "parcial" : "";
    };
    [dia, mes, anio].forEach((s) => s.addEventListener("change", sincronizar));
    fila.append(dia, mes, anio);
    return fila;
  }

  function campoFoto(c) {
    const caja = crear("div", "ad-foto");
    const actual = $("fotoPerfil");
    const img = crear("img", "ad-foto-img");
    img.alt = "Foto de la alumna";
    if (fotoNueva) img.src = URL.createObjectURL(fotoNueva);
    else if (actual && !actual.hidden && actual.src) img.src = actual.src;
    else img.hidden = true;
    const etiqueta = crear("label", "btn-secundario-foto ad-foto-boton", fotoNueva ? "📷 Elegir otra foto" : img.hidden ? "📷 Agregar foto" : "📷 Cambiar foto");
    const input = crear("input");
    input.type = "file";
    input.accept = "image/*";
    input.hidden = true;
    etiqueta.appendChild(input);
    input.addEventListener("change", () => {
      const f = input.files && input.files[0];
      if (!f) return;
      if (!/^image\//.test(f.type) && !/\.(heic|heif)$/i.test(f.name)) return mensaje("El archivo tiene que ser una foto.", "error");
      fotoNueva = f;
      img.src = URL.createObjectURL(f);
      img.hidden = false;
      etiqueta.firstChild.textContent = "📷 Elegir otra foto";
      mensaje("");
    });
    caja.append(img, etiqueta);
    if (fotoNueva) caja.appendChild(crear("p", "ad-ayuda", "La foto nueva reemplaza a la de ahora al enviar."));
    return caja;
  }

  function campo(c) {
    const caja = crear("div", "ad-campo");
    const etiqueta = crear("label", "ad-etiqueta", c.etiqueta + (c.obligatorio ? " *" : ""));
    caja.appendChild(etiqueta);
    let control;
    if (c.tipoCampo === "foto") control = campoFoto(c);
    else if (c.tipoCampo === "cumpleanos") control = campoFecha(c);
    else {
      control = crear(c.tipoCampo === "textoLargo" ? "textarea" : "input", "input-cumple ad-input");
      if (c.tipoCampo !== "textoLargo") control.type = c.tipoCampo === "correo" ? "email" : c.tipoCampo === "telefono" ? "tel" : "text";
      if (c.tipoCampo === "telefono") control.inputMode = "numeric";
      if (c.tipoCampo === "textoLargo") control.rows = 3;
      control.placeholder = c.placeholder || "";
      control.value = valores[c.id] || "";
      control.maxLength = c.tipoCampo === "textoLargo" ? 1000 : 200;
      control.id = "adCampo-" + c.id;
      etiqueta.htmlFor = control.id;
      control.addEventListener("input", () => (valores[c.id] = control.value));
    }
    caja.appendChild(control);
    if (c.ayuda) caja.appendChild(crear("p", "ad-ayuda", c.ayuda));
    return caja;
  }

  function botonesSiNo(nombre, opciones, valor, alCambiar) {
    const fila = crear("div", "ad-opciones");
    for (const [v, texto] of opciones) {
      const b = crear("button", "ad-opcion" + (valor === v ? " ad-opcion-activa" : ""), texto);
      b.type = "button";
      b.setAttribute("aria-pressed", String(valor === v));
      b.addEventListener("click", () => {
        alCambiar(v);
        fila.querySelectorAll(".ad-opcion").forEach((x) => {
          const activa = x === b;
          x.classList.toggle("ad-opcion-activa", activa);
          x.setAttribute("aria-pressed", String(activa));
        });
      });
      fila.appendChild(b);
    }
    return fila;
  }

  function bloqueTerminos(t) {
    const caja = crear("div", "ad-terminos");
    if (t.titulo) caja.appendChild(crear("p", "ad-terminos-titulo", t.titulo));
    for (const b of t.bloques || []) {
      if (b.titulo) caja.appendChild(crear("p", "ad-terminos-bloque", b.titulo));
      const ol = crear("ol", "ad-terminos-lista");
      for (const i of b.items) ol.appendChild(crear("li", "", i));
      caja.appendChild(ol);
    }
    return caja;
  }

  function seccion(titulo) {
    const s = crear("div", "ad-seccion");
    s.appendChild(crear("p", "vs-subtitulo", titulo));
    return s;
  }

  function pintarFormulario() {
    const cont = $("adContenido");
    cont.innerHTML = "";
    const op = form.opciones[eligio];
    const nombre = form.nombre || "la alumna";

    const quien = seccion(`¿${nombre} es menor de edad o adulta?`);
    quien.appendChild(
      botonesSiNo("eligio", [["MENOR", "👧 Menor de edad"], ["ADULTA", "👩 Adulta (18 o más)"]], eligio, (v) => {
        if (v === eligio) return;
        eligio = v;
        pintarFormulario();
      })
    );
    quien.appendChild(crear("p", "ad-ayuda", eligio === "ADULTA" ? "Se muestra la ficha de Adultos." : "Se muestra la ficha de Academia (menores)."));
    cont.appendChild(quien);

    const datos = seccion("Tus datos");
    datos.appendChild(crear("p", "ad-ayuda", "Ya están llenos con lo que tenemos. Revisa y corrige lo que haga falta."));
    for (const c of op.campos) datos.appendChild(campo(c));
    cont.appendChild(datos);

    const show = seccion("🪩 Show de Fin de Año");
    // El texto completo del show (el de la ficha de inscripción o el que
    // Recepción puso en estos términos) va ANTES de la pregunta.
    if (op.show.items && op.show.items.length) show.appendChild(bloqueTerminos({ titulo: op.show.titulo, bloques: [{ titulo: "", items: op.show.items }] }));
    show.appendChild(crear("p", "ad-pregunta", op.show.pregunta));
    show.appendChild(botonesSiNo("show", [["SI", op.show.textoSi], ["NO", op.show.textoNo]], participaShow, (v) => (participaShow = v)));
    cont.appendChild(show);

    const terminos = seccion("📋 Términos y políticas");
    terminos.appendChild(bloqueTerminos(op.terminos));
    const acepto = crear("label", "ad-acepto");
    const casilla = crear("input");
    casilla.type = "checkbox";
    casilla.id = "adAcepto";
    acepto.append(casilla, crear("span", "", "Acepto los términos y políticas"));
    terminos.appendChild(acepto);
    const caja = crear("div", "ad-campo");
    const et = crear("label", "ad-etiqueta", "Nombre de quien acepta *");
    const nombreAcepta = crear("input", "input-cumple ad-input");
    nombreAcepta.id = "adNombreAcepta";
    nombreAcepta.maxLength = 80;
    nombreAcepta.autocomplete = "name";
    nombreAcepta.placeholder = eligio === "ADULTA" ? "Tu nombre completo" : "Nombre de papá, mamá o encargado";
    et.htmlFor = nombreAcepta.id;
    caja.append(et, nombreAcepta);
    terminos.appendChild(caja);
    cont.appendChild(terminos);

    const enviar = crear("button", "btn-grande btn-siguiente", "✅ Enviar mis datos");
    enviar.type = "button";
    enviar.id = "btnAdEnviar";
    enviar.addEventListener("click", () => enviarDatos(enviar));
    cont.appendChild(enviar);
  }

  // ---------- Enviar ----------

  function errorLocal() {
    const op = form.opciones[eligio];
    for (const c of op.campos) {
      if (c.tipoCampo === "cumpleanos" && valores[c.id] === "parcial") return `Elige el día, el mes y el año de «${c.etiqueta}».`;
      if (c.tipoCampo === "cumpleanos" && valores[c.id]) {
        const [a, m, d] = valores[c.id].split("-").map(Number);
        const f = new Date(Date.UTC(a, m - 1, d));
        if (f.getUTCMonth() !== m - 1) return `La fecha de «${c.etiqueta}» no existe: ${MESES[m - 1].toLowerCase()} no tiene día ${d}.`;
      }
      if (c.obligatorio && c.tipoCampo !== "foto" && !String(valores[c.id] || "").trim()) return `Falta «${c.etiqueta}».`;
    }
    if (!participaShow) return "Contesta si participa en el Show de Fin de Año.";
    if (!$("adAcepto").checked) return "Para enviar, marca «Acepto los términos y políticas».";
    if ($("adNombreAcepta").value.trim().length < 3) return "Escribe el nombre de quien acepta.";
    return "";
  }

  async function enviarDatos(boton) {
    if (enviando) return;
    const error = errorLocal();
    if (error) return mensaje(error, "error");
    enviando = true;
    boton.disabled = true;
    const texto = boton.textContent;
    boton.textContent = "Enviando...";
    mensaje("");
    try {
      let foto = null;
      if (fotoNueva) {
        const p = await prepararArchivoParaAirtable(fotoNueva, { soloFotos: true });
        foto = { base64: p.base64 };
      }
      const op = form.opciones[eligio];
      const d = await pedir({
        accion: "actualizacionDatosEnviar",
        eligio,
        valores,
        participaShow,
        acepto: $("adAcepto").checked,
        nombreAcepta: $("adNombreAcepta").value,
        versionTerminos: op.terminos.version,
        foto,
      });
      // El perfil se vuelve a pintar con lo nuevo (teléfono, foto, show…).
      mostrarPerfilDesdeDatos(d);
      estado = d.actualizacion;
      pintarTarjeta();
      const ok = $("mensajeActualizaDatosOk");
      if (ok) {
        ok.hidden = false;
        setTimeout(() => (ok.hidden = true), 8000);
      }
    } catch (e) {
      mensaje(e.message, "error");
      // Términos nuevos mientras llenaba: se vuelven a pedir sin perder lo escrito.
      if (/términos se actualizaron/.test(e.message)) {
        try {
          const nuevo = await pedir({ accion: "actualizacionDatosFormulario" });
          form.opciones = nuevo.opciones;
          pintarFormulario();
          mensaje(e.message, "error");
        } catch (e2) {}
      }
    } finally {
      enviando = false;
      boton.disabled = false;
      boton.textContent = texto;
    }
  }

  const b = $("btnActualizaDatos");
  if (b) b.addEventListener("click", abrir);
  const bMas = $("btnActualizaDatosMas");
  if (bMas) bMas.addEventListener("click", abrir);
  const atras = $("btnAtrasActualizaDatos");
  if (atras) atras.addEventListener("click", () => mostrarPantalla("pantallaPerfil"));
})();
