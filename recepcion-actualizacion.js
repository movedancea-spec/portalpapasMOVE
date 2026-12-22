// ==========================================
// MOVE — RECEPCIÓN: ACTUALIZACIÓN DE DATOS (2026-12-14)
// ==========================================
// «📝 Fichas de inscripción» → «🔄 Actualización de datos». Usa las funciones
// de recepcion.js (el, llamarWorker, claveRecepcion, claveDireccion,
// guardarClaveDireccion, revisarErrorDireccion), por eso se carga después.
// - Ver el avance y mandar recordatorios: Clave de Recepción.
// - Encender/apagar, el año, los términos y el Grupo especial: Clave de
//   Dirección (el Worker la revisa siempre; aquí solo se deshabilitan).
// - Todo se pinta con textContent (nunca innerHTML con datos). Sin
//   alert/confirm: las confirmaciones van en la misma pantalla.

(function () {
  "use strict";

  let datos = null; // respuesta de recepcionActualizacionDatos
  let parte = "general"; // general | especial
  let filtro = "todas"; // todas | faltan | completas | anterior
  let busqueda = "";
  let elegidas = new Set();
  let ocupado = false;
  let recordatorioPrevia = null; // { numeros, sinTelefono, ejemplo, plan, ids }
  const borradores = {}; // tipo → términos que se están editando

  const $ = (id) => document.getElementById(id);
  const n = (tag, clase, texto) => {
    const x = document.createElement(tag);
    if (clase) x.className = clase;
    if (texto !== undefined && texto !== null && texto !== "") x.textContent = texto;
    return x;
  };
  const boton = (texto, clase, alTocar, { direccion = false } = {}) => {
    const b = n("button", clase || "btn-secundario btn-chico", texto);
    b.type = "button";
    if (direccion) b.dataset.adDireccion = "1";
    b.addEventListener("click", alTocar);
    return b;
  };
  const FECHA = new Intl.DateTimeFormat("es-GT", { timeZone: "America/Guatemala", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
  const fecha = (iso) => (iso ? FECHA.format(new Date(iso)) : "");
  const ESTADOS = { completa: "✅ Completó", falta: "⏳ Falta", anterior: "🔁 Aceptó una versión anterior" };

  function mensaje(texto, tipo) {
    const m = $("mensajeActualizacion");
    m.textContent = texto || "";
    m.className = "mensaje-form" + (tipo ? ` mensaje-form-${tipo}` : "");
    if (texto && tipo === "error") m.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function candados() {
    const con = Boolean(claveDireccion);
    $("adFilaClave").hidden = con;
    $("adEstadoClave").hidden = !con;
    $("adCajaQuien").hidden = !con;
    document.querySelectorAll("#fichasModoActualizacion [data-ad-direccion]").forEach((b) => {
      b.disabled = !con || ocupado;
      b.title = con ? "" : "Primero desbloquea con la Clave de Dirección (arriba).";
    });
  }

  async function llamar(payload, { direccion = false } = {}) {
    return await llamarWorker({ ...payload, clave: claveRecepcion, ...(direccion ? { claveDireccion } : {}) });
  }

  async function accionDireccion(payload, textoOk) {
    if (!claveDireccion) return mensaje("Primero desbloquea con la Clave de Dirección (arriba).", "error");
    ocupado = true;
    candados();
    mensaje("Guardando...");
    try {
      datos = await llamar(payload, { direccion: true });
      pintar();
      mensaje(typeof textoOk === "function" ? textoOk(datos) : textoOk, "ok");
    } catch (e) {
      revisarErrorDireccion(e);
      mensaje(e.message, "error");
    } finally {
      ocupado = false;
      candados();
    }
  }

  async function cargar() {
    mensaje("Cargando...");
    $("adContenido").replaceChildren(n("p", "lista-vacia", "Cargando..."));
    try {
      datos = await llamar({ accion: "recepcionActualizacionDatos" });
      mensaje("");
      pintar();
    } catch (e) {
      mensaje(e.message, "error");
      $("adContenido").replaceChildren();
    }
  }

  // ---------- Modo de la pantalla: Fichas | Actualización ----------

  function cambiarModo(modo) {
    document.querySelectorAll("#fichasModos button").forEach((b) => b.classList.toggle("activa", b.dataset.modo === modo));
    $("fichasModoFichas").hidden = modo !== "fichas";
    $("fichasModoActualizacion").hidden = modo !== "actualizacion";
    if (modo === "actualizacion") {
      candados();
      cargar();
    }
  }
  document.querySelectorAll("#fichasModos button").forEach((b) => b.addEventListener("click", () => cambiarModo(b.dataset.modo)));
  // Al entrar a la pantalla siempre arranca en las fichas, como antes.
  $("btnMenuFichas").addEventListener("click", () => cambiarModo("fichas"));

  $("btnAdDesbloquear").addEventListener("click", async (e) => {
    // Después de un await, e.currentTarget ya es null: se guarda antes.
    const btn = e.currentTarget;
    const valor = $("inputAdClaveDireccion").value.trim();
    if (!valor) return mensaje("Escribe la Clave de Dirección.", "error");
    btn.disabled = true;
    try {
      await llamarWorker({ accion: "recepcionActualizacionDatosVerificar", clave: claveRecepcion, claveDireccion: valor });
      $("inputAdClaveDireccion").value = "";
      guardarClaveDireccion(valor);
      mensaje("🔓 Desbloqueado en esta pestaña.", "ok");
    } catch (err) {
      mensaje(err.message, "error");
    } finally {
      btn.disabled = false;
      candados();
    }
  });
  $("btnAdBloquear").addEventListener("click", () => {
    guardarClaveDireccion("");
    candados();
  });
  const quien = () => $("inputAdQuien").value.trim();
  // El nombre se recuerda mientras la pestaña siga abierta (como la clave).
  try {
    $("inputAdQuien").value = sessionStorage.getItem("adQuien") || "";
  } catch (e) {}
  $("inputAdQuien").addEventListener("input", () => {
    try {
      sessionStorage.setItem("adQuien", quien());
    } catch (e) {}
  });

  // ---------- Pintar ----------

  function pintar() {
    if (!datos) return;
    document.querySelectorAll("#adPartes button").forEach((b) => b.classList.toggle("activa", b.dataset.parte === parte));
    const cont = $("adContenido");
    cont.replaceChildren();
    if (parte === "general") {
      cont.append(cajaInterruptor("activa", "General (toda la academia)", datos.config.activa), cajaAnio(), cajaTarjetasInicio());
      cont.append(editorTerminos("Academia"), editorTerminos("Adultos"));
    } else {
      cont.append(cajaInterruptor("especialActiva", "Grupo especial", datos.config.especialActiva));
      cont.append(n("p", "pista-campo", "Las alumnas del Grupo especial ven SOLO estos términos (sean menores o adultas); los campos siguen la ficha que elijan."));
      cont.append(editorTerminos("Especial"), cajaGrupoEspecial());
    }
    cont.append(listado());
    candados();
  }

  // ---------- Tarjetas del Inicio del portal (2026-12-22) ----------
  // Qué tarjetas ven las familias en el Inicio del portal y en qué orden.
  // Se guarda en CONFIGURACION GENERAL."INICIO PORTAL TARJETAS" con la Clave
  // de Recepción. El aviso «Actualiza tus datos» no está en la lista: va
  // siempre arriba de todo y depende solo del interruptor de aquí arriba.
  let tarjetasInicio = null; // [{ id, nombre, visible }]
  let tarjetasCambiadas = false;
  let tarjetasMensaje = "";

  function cajaTarjetasInicio() {
    const caja = n("div", "ad-caja");
    caja.append(n("p", "subtitulo", "🏠 Tarjetas del Inicio del portal"));
    caja.append(n("p", "pista-campo", "Elige qué tarjetas ven las familias al entrar al portal y en qué orden. El aviso «📝 Actualiza tus datos» siempre va arriba de todo (solo mientras le falte a la alumna). Mensualidad, pagos especiales y asistencia siempre se ven: solo se pueden mover. Las del show solo salen si están encendidas en Alumnas Show."));
    if (!tarjetasInicio) {
      caja.append(n("p", "lista-vacia", "Cargando..."));
      llamar({ accion: "recepcionObtenerInicioPortal" })
        .then((d) => {
          tarjetasInicio = d.tarjetas;
          tarjetasCambiadas = false;
          pintar();
        })
        .catch((e) => {
          tarjetasMensaje = e.message;
          tarjetasInicio = [];
          pintar();
        });
      return caja;
    }
    const lista = n("div", "ad-tarjetas-lista");
    tarjetasInicio.forEach((t, i) => {
      const fila = n("div", "ad-tarjeta-fila");
      const etiqueta = n("label", "ad-tarjeta-nombre");
      const casilla = n("input");
      casilla.type = "checkbox";
      // Mensualidad, pagos especiales y asistencia salen siempre (decisión de
      // Ana): se pueden mover, no ocultar (el Worker lo revisa igual).
      casilla.checked = t.fija ? true : t.visible;
      casilla.disabled = !!t.fija;
      casilla.addEventListener("change", () => {
        t.visible = casilla.checked;
        tarjetasCambiadas = true;
        pintar();
      });
      etiqueta.append(casilla, n("span", "", t.nombre || t.id));
      if (t.fija) etiqueta.append(n("span", "ad-tarjeta-fija", "siempre visible"));
      const mover = (d) => () => {
        const j = i + d;
        if (j < 0 || j >= tarjetasInicio.length) return;
        [tarjetasInicio[i], tarjetasInicio[j]] = [tarjetasInicio[j], tarjetasInicio[i]];
        tarjetasCambiadas = true;
        pintar();
      };
      const subir = boton("▲", "btn-secundario btn-chico ad-tarjeta-mover", mover(-1));
      subir.disabled = i === 0;
      subir.setAttribute("aria-label", `Subir ${t.nombre || t.id}`);
      const bajar = boton("▼", "btn-secundario btn-chico ad-tarjeta-mover", mover(1));
      bajar.disabled = i === tarjetasInicio.length - 1;
      bajar.setAttribute("aria-label", `Bajar ${t.nombre || t.id}`);
      fila.append(etiqueta, subir, bajar);
      lista.append(fila);
    });
    caja.append(lista);
    const guardar = boton(tarjetasCambiadas ? "Guardar tarjetas" : "Sin cambios", "btn-grande btn-siguiente btn-chico", async () => {
      guardar.disabled = true;
      tarjetasMensaje = "Guardando...";
      try {
        const d = await llamar({ accion: "recepcionGuardarInicioPortal", tarjetas: tarjetasInicio.map((t) => ({ id: t.id, visible: t.visible })) });
        const nombres = Object.fromEntries(tarjetasInicio.map((t) => [t.id, t.nombre]));
        tarjetasInicio = d.tarjetas.map((t) => ({ ...t, nombre: nombres[t.id] }));
        tarjetasCambiadas = false;
        tarjetasMensaje = "✅ Guardado. Las familias lo ven al volver a abrir el portal.";
      } catch (e) {
        tarjetasMensaje = e.message;
      }
      pintar();
    });
    guardar.disabled = !tarjetasCambiadas;
    caja.append(guardar);
    if (tarjetasMensaje) caja.append(n("p", "pista-campo", tarjetasMensaje));
    return caja;
  }

  function cajaInterruptor(campo, nombre, activa) {
    const caja = n("div", "ad-caja");
    caja.append(n("p", "subtitulo", `🔌 ${nombre}`));
    caja.append(n("p", "ad-estado " + (activa ? "ad-estado-si" : "ad-estado-no"), activa ? "Encendida: les aparece a las familias." : "Apagada: no le aparece a nadie."));
    caja.append(
      boton(activa ? "Apagar 🔒" : "Encender 🔒", activa ? "btn-secundario btn-chico" : "btn-grande btn-siguiente btn-chico", () => accionDireccion({ accion: "recepcionActualizacionDatosConfig", [campo]: !activa }, activa ? "Apagada." : "Encendida: ya les aparece en el portal."), { direccion: true })
    );
    return caja;
  }

  function cajaAnio() {
    const caja = n("div", "ad-caja");
    caja.append(n("p", "subtitulo", "📅 Año de la actualización"));
    caja.append(n("p", "pista-campo", "Solo decide qué envíos cuentan en el listado (completadas y faltantes de ese año) y el año que dice la tarjeta del portal."));
    const fila = n("div", "ad-fila");
    const input = n("input", "input-texto ad-anio");
    input.type = "number";
    input.inputMode = "numeric";
    input.value = datos.config.anio;
    fila.append(input, boton("Guardar año 🔒", "btn-secundario btn-chico", () => accionDireccion({ accion: "recepcionActualizacionDatosConfig", anio: Number(input.value) }, "Año guardado."), { direccion: true }));
    caja.append(fila);
    return caja;
  }

  // Qué edita cada editor y a quién le sale (para no confundirlo con la ficha
  // de inscripción, que se edita en «📝 Fichas» y es otra cosa).
  const EDITORES = {
    Academia: { nombre: "Términos de Academia", quienes: "las alumnas MENORES de edad que NO son del Grupo especial" },
    Adultos: { nombre: "Términos de Adultos", quienes: "las alumnas ADULTAS que NO son del Grupo especial" },
    Especial: { nombre: "Términos del Grupo especial", quienes: "SOLO las alumnas del Grupo especial (menores y adultas)" },
  };
  const abiertos = new Set(); // editores abiertos (siguen abiertos al guardar)

  // Una lista de puntos: un textarea, un punto por línea.
  function areaPuntos(items, alCambiar, lugar) {
    const area = n("textarea", "input-texto ad-area");
    area.rows = Math.min(14, Math.max(4, items.length + 1));
    area.value = items.join("\n");
    area.placeholder = lugar || "Un punto por línea";
    area.addEventListener("input", () => alCambiar(area.value.split("\n")));
    return area;
  }
  function campoTexto(etiqueta, valor, alCambiar, max = 120, lugar = "") {
    const caja = n("div", "");
    const i = n("input", "input-texto");
    i.value = valor || "";
    i.maxLength = max;
    i.placeholder = lugar;
    i.addEventListener("input", () => alCambiar(i.value));
    caja.append(n("p", "etiqueta-campo", etiqueta), i);
    return caja;
  }

  // Editor de términos: título, bloques (título + un punto por línea) y la
  // parte del show (texto completo antes de la pregunta + la pregunta).
  function editorTerminos(tipo) {
    const info = EDITORES[tipo];
    const t = datos.terminos[tipo];
    if (!borradores[tipo] || borradores[tipo].version !== t.version) borradores[tipo] = { version: t.version, terminos: JSON.parse(JSON.stringify(t.terminos)) };
    const b = borradores[tipo].terminos;
    if (!b.show) b.show = { titulo: "🎭 Show de Fin de Año", items: [], pregunta: "", textoSi: "Sí", textoNo: "No" };
    const caja = n("details", "ad-caja ad-terminos-editor");
    caja.open = abiertos.has(tipo);
    caja.addEventListener("toggle", () => (caja.open ? abiertos.add(tipo) : abiertos.delete(tipo)));
    caja.append(n("summary", "subtitulo", `📋 ${info.nombre} · versión ${t.version}`));
    const aviso = n("div", "ad-editando");
    aviso.append(n("p", "ad-editando-titulo", `Estás editando: ${info.nombre} (actualización de datos)`));
    aviso.append(n("p", "", `Los ven ${info.quienes} en «📝 Actualiza tus datos» del portal.`));
    aviso.append(n("p", "", "No cambia la ficha pública de inscripción: esa se edita en «📝 Fichas» (arriba)."));
    caja.append(aviso);
    caja.append(n("p", "pista-campo", `Versión ${t.version}, guardada ${fecha(t.fecha)} por ${t.por || "—"}.${t.minimo ? ` Desde la versión ${t.minimo} se pidió aceptar de nuevo.` : ""}`));
    caja.append(campoTexto("Título", b.titulo, (v) => (b.titulo = v), 120, "Título (opcional)"));

    caja.append(n("p", "subtitulo ad-subeditor", "📋 Términos y políticas"));
    const bloques = n("div", "ad-bloques");
    const pintarBloques = () => {
      bloques.replaceChildren();
      b.bloques.forEach((bl, i) => {
        const x = n("div", "ad-bloque");
        const cab = n("div", "ad-fila");
        const ti = n("input", "input-texto");
        ti.value = bl.titulo || "";
        ti.placeholder = "Título del bloque (ej. 📋 Políticas)";
        ti.maxLength = 120;
        ti.addEventListener("input", () => (bl.titulo = ti.value));
        cab.append(ti, boton("🗑", "btn-icono", () => {
          b.bloques.splice(i, 1);
          pintarBloques();
        }));
        x.append(cab, n("p", "pista-campo", "Un punto por línea (cada línea sale numerada)."), areaPuntos(bl.items, (v) => (bl.items = v)));
        bloques.append(x);
      });
    };
    pintarBloques();
    caja.append(bloques);
    caja.append(boton("＋ Agregar bloque", "btn-enlace", () => {
      b.bloques.push({ titulo: "", items: [] });
      pintarBloques();
    }));

    caja.append(n("p", "subtitulo ad-subeditor", "🪩 Show: texto completo y pregunta"));
    caja.append(n("p", "pista-campo", "El texto sale completo ANTES de la pregunta Sí / No del show."));
    caja.append(campoTexto("Título del texto del show", b.show.titulo, (v) => (b.show.titulo = v), 120, "Ej. 🎭 Contrato Show Fin de Año"));
    caja.append(n("p", "etiqueta-campo", "Texto del show (un punto por línea)"), areaPuntos(b.show.items, (v) => (b.show.items = v)));
    caja.append(campoTexto("Pregunta", b.show.pregunta, (v) => (b.show.pregunta = v), 200, "Ej. ¿Autorizas que participe en el Show de Fin de Año?"));
    const respuestas = n("div", "ad-fila");
    respuestas.append(campoTexto("Respuesta «Sí»", b.show.textoSi, (v) => (b.show.textoSi = v), 40), campoTexto("Respuesta «No»", b.show.textoNo, (v) => (b.show.textoNo = v), 40));
    caja.append(respuestas);

    caja.append(
      boton("📄 Copiar los textos de la ficha de inscripción", "btn-enlace", () => {
        borradores[tipo] = { version: t.version, terminos: JSON.parse(JSON.stringify(datos.desdeFicha[tipo])) };
        abiertos.add(tipo);
        pintar();
        mensaje(`Se copiaron los textos de hoy de la ficha de inscripción a ${info.nombre}. Todavía no se guardan: revisa y toca «💾 Guardar versión nueva».`, "ok");
      })
    );
    const pedir = n("label", "ad-check");
    const casilla = n("input");
    casilla.type = "checkbox";
    pedir.append(casilla, n("span", "", "Pedir que acepten de nuevo (a quien aceptó una versión anterior le vuelve a salir la tarjeta)"));
    caja.append(pedir);
    const fila = n("div", "ad-fila");
    fila.append(
      boton(`💾 Guardar versión nueva de ${info.nombre} 🔒`, "btn-grande btn-siguiente btn-chico", () => {
        if (!quien()) return mensaje("Escribe tu nombre arriba (queda en el historial).", "error");
        const limpio = (items) => items.map((i) => i.trim()).filter(Boolean);
        abiertos.add(tipo);
        accionDireccion(
          {
            accion: "recepcionActualizacionDatosTerminos",
            tipo,
            version: t.version,
            terminos: { titulo: b.titulo, bloques: b.bloques.map((x) => ({ titulo: x.titulo, items: limpio(x.items) })), show: { ...b.show, items: limpio(b.show.items) } },
            pedirDeNuevo: casilla.checked,
            quien: quien(),
          },
          (d) => `✅ Versión ${d.terminos[tipo].version} guardada: ${info.nombre}. Ya la ven ${info.quienes} al abrir el formulario.${casilla.checked ? " Se pedirá aceptarla de nuevo." : ""}`
        );
      }, { direccion: true }),
      boton("Descartar cambios", "btn-secundario btn-chico", () => {
        delete borradores[tipo];
        pintar();
      })
    );
    caja.append(fila);
    if (t.historial && t.historial.length > 1) {
      const h = n("details", "ad-historial");
      h.append(n("summary", "", "🕑 Versiones anteriores"));
      for (const v of t.historial) h.append(n("p", "pista-campo", `Versión ${v.version} · ${fecha(v.fecha)} · ${v.por || "—"}${v.pedirDeNuevo ? " · pidió aceptar de nuevo" : ""}`));
      caja.append(h);
    }
    return caja;
  }

  // Buscador del Grupo especial: una por una, o todas las de un grupo o clase.
  function cajaGrupoEspecial() {
    const caja = n("div", "ad-caja");
    caja.append(n("p", "subtitulo", `👥 Alumnas del Grupo especial (${datos.alumnas.filter((a) => a.especial).length})`));
    const buscador = n("input", "input-texto");
    buscador.placeholder = "Buscar alumna por nombre...";
    const resultados = n("div", "ad-resultados");
    const pintarResultados = () => {
      resultados.replaceChildren();
      const q = sinTildes(buscador.value);
      if (q.length < 2) return;
      datos.alumnas
        .filter((a) => !a.especial && sinTildes(a.nombre).includes(q))
        .slice(0, 12)
        .forEach((a) => {
          const fila = n("div", "ad-fila ad-resultado");
          fila.append(n("span", "", `${a.nombre}${a.grupos.length ? ` · ${a.grupos.join(", ")}` : ""}`), boton("＋ Agregar 🔒", "btn-secundario btn-chico", () => accionDireccion({ accion: "recepcionActualizacionDatosEspecial", ids: [a.id], especial: true }, `${a.nombre} quedó en el Grupo especial.`), { direccion: true }));
          resultados.append(fila);
        });
      candados();
    };
    buscador.addEventListener("input", pintarResultados);
    caja.append(buscador, resultados);

    // Por grupo o clase.
    const opciones = new Map();
    for (const a of datos.alumnas) {
      for (const g of a.grupos) opciones.set(`g:${g}`, `Grupo: ${g}`);
      for (const c of a.clases) opciones.set(`c:${c}`, `Clase: ${c}`);
    }
    const sel = n("select", "input-texto");
    sel.append(new Option("Agregar a todo un grupo o clase...", ""));
    [...opciones].sort((a, b) => a[1].localeCompare(b[1], "es")).forEach(([v, t]) => sel.append(new Option(t, v)));
    const confirmar = n("div", "ad-confirmar");
    sel.addEventListener("change", () => {
      confirmar.replaceChildren();
      if (!sel.value) return;
      const [tipo, nombre] = [sel.value.slice(0, 1), sel.value.slice(2)];
      const ids = datos.alumnas.filter((a) => !a.especial && (tipo === "g" ? a.grupos.includes(nombre) : a.clases.includes(nombre))).map((a) => a.id);
      if (!ids.length) return confirmar.append(n("p", "pista-campo", "Todas las de ese grupo ya están."));
      confirmar.append(
        n("p", "pista-campo", `Se agregan ${ids.length} alumna${ids.length === 1 ? "" : "s"} de «${nombre}».`),
        boton(`＋ Agregar ${ids.length} 🔒`, "btn-grande btn-siguiente btn-chico", () => accionDireccion({ accion: "recepcionActualizacionDatosEspecial", ids, especial: true }, `${ids.length} alumna(s) agregadas al Grupo especial.`), { direccion: true })
      );
      candados();
    });
    caja.append(sel, confirmar);

    const miembros = datos.alumnas.filter((a) => a.especial);
    const lista = n("div", "ad-miembros");
    if (!miembros.length) lista.append(n("p", "lista-vacia", "Todavía no hay alumnas en el Grupo especial."));
    for (const a of miembros) {
      const fila = n("div", "ad-fila ad-resultado");
      fila.append(n("span", "", a.nombre), boton("Quitar 🔒", "btn-secundario btn-chico", () => accionDireccion({ accion: "recepcionActualizacionDatosEspecial", ids: [a.id], especial: false }, `${a.nombre} salió del Grupo especial (vuelve a la actualización General).`), { direccion: true }));
      lista.append(fila);
    }
    caja.append(lista);
    return caja;
  }

  const sinTildes = (t) => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

  // ---------- Listado ----------

  const deEstaParte = () => datos.alumnas.filter((a) => (parte === "especial" ? a.especial : !a.especial));
  function visibles() {
    const q = sinTildes(busqueda);
    return deEstaParte().filter(
      (a) =>
        (filtro === "todas" || (filtro === "faltan" ? a.estado !== "completa" : filtro === "completas" ? a.estado === "completa" : a.estado === "anterior")) &&
        (!q || sinTildes(`${a.nombre} ${a.grupos.join(" ")}`).includes(q))
    );
  }

  function listado() {
    const caja = n("div", "ad-caja");
    const todas = deEstaParte();
    const cuenta = (e) => todas.filter((a) => a.estado === e).length;
    caja.append(n("p", "subtitulo", `📊 Avance ${datos.config.anio} (${parte === "especial" ? "Grupo especial" : "General"})`));
    caja.append(n("p", "ad-contadores", `✅ ${cuenta("completa")} completaron · ⏳ ${cuenta("falta")} faltan · 🔁 ${cuenta("anterior")} con versión anterior · ${todas.length} en total`));

    const filtros = n("div", "ad-fila");
    const sel = n("select", "input-texto");
    for (const [v, t] of [["todas", "Todas"], ["faltan", "Faltan (también versión anterior)"], ["completas", "Completaron"], ["anterior", "Aceptaron una versión anterior"]]) sel.append(new Option(t, v));
    sel.value = filtro;
    sel.addEventListener("change", () => {
      filtro = sel.value;
      pintarFilas();
    });
    const buscar = n("input", "input-texto");
    buscar.placeholder = "Buscar por nombre o grupo...";
    buscar.value = busqueda;
    buscar.addEventListener("input", () => {
      busqueda = buscar.value;
      pintarFilas();
    });
    filtros.append(sel, buscar);
    caja.append(filtros);

    const acciones = n("div", "ad-fila ad-acciones");
    const btnTodas = boton("☑️ Elegir las que se ven", "btn-secundario btn-chico", () => {
      const v = visibles();
      const todasElegidas = v.every((a) => elegidas.has(a.id));
      v.forEach((a) => (todasElegidas ? elegidas.delete(a.id) : elegidas.add(a.id)));
      pintarFilas();
    });
    const btnRecordar = boton("📲 Mandar recordatorio", "btn-secundario btn-chico", previaRecordatorio);
    btnRecordar.id = "btnAdRecordar";
    acciones.append(btnTodas, btnRecordar, boton("⬇️ Exportar CSV", "btn-secundario btn-chico", exportarCsv));
    caja.append(acciones, n("div", "", ""));
    const cajaRecordatorio = n("div", "ad-confirmar");
    cajaRecordatorio.id = "adRecordatorio";
    caja.append(cajaRecordatorio);
    const filas = n("div", "ad-filas");
    filas.id = "adFilas";
    caja.append(filas);
    setTimeout(pintarFilas);
    return caja;
  }

  function pintarFilas() {
    const cont = $("adFilas");
    if (!cont) return;
    cont.replaceChildren();
    const v = visibles();
    const nElegidas = deEstaParte().filter((a) => elegidas.has(a.id)).length;
    if ($("btnAdRecordar")) $("btnAdRecordar").textContent = `📲 Mandar recordatorio (${nElegidas})`;
    if (!v.length) return cont.append(n("p", "lista-vacia", "No hay alumnas con ese filtro."));
    for (const a of v) {
      const fila = n("div", "ad-alumna ad-alumna-" + a.estado);
      const cab = n("label", "ad-alumna-cab");
      const casilla = n("input");
      casilla.type = "checkbox";
      casilla.checked = elegidas.has(a.id);
      casilla.addEventListener("change", () => {
        casilla.checked ? elegidas.add(a.id) : elegidas.delete(a.id);
        pintarFilas();
      });
      cab.append(casilla, n("b", "", a.nombre), n("span", "ad-badge ad-badge-" + a.estado, ESTADOS[a.estado] || a.estado));
      fila.append(cab);
      if (a.grupos.length) fila.append(n("p", "pista-campo", a.grupos.join(", ")));
      if (a.alertaShow) fila.append(n("p", "ad-alerta", "⚠️ Dijo que NO participa en el show, pero tiene bailes asignados. No se quitó de ningún baile."));
      const u = a.ultimo;
      if (u) {
        fila.append(n("p", "pista-campo", `${fecha(u.fecha)} · aceptó ${u.quien || "—"} · ${u.eligio === "ADULTA" ? "Adulta" : "Menor"} · términos ${u.terminos} v${u.version} · show: ${u.participaShow || "—"}${a.envios > 1 ? ` · ${a.envios} envíos` : ""}`));
        if (u.cambios) {
          const d = n("details", "ad-cambios");
          d.append(n("summary", "", "Qué cambió"), n("p", "ad-cambios-texto", u.cambios));
          fila.append(d);
        }
      }
      if (a.numero) {
        const w = n("a", "btn-enlace ad-whatsapp", "💬 Recordar por WhatsApp");
        w.href = `https://wa.me/${a.numero}?text=${encodeURIComponent(textoRecordatorio([a.nombre.split(/\s+/)[0]]))}`;
        w.target = "_blank";
        w.rel = "noopener";
        fila.append(w);
      } else fila.append(n("p", "pista-campo", "Sin WhatsApp válido."));
      cont.append(fila);
    }
  }

  // El mismo texto que manda el Worker (src/actualizacionDatos.js).
  function textoRecordatorio(nombres) {
    const lista = nombres.length > 1 ? `${nombres.slice(0, -1).join(", ")} y ${nombres.at(-1)}` : nombres[0] || "";
    return `Hola, familia de ${lista} 💗\n\nLes recordamos actualizar los datos ${datos.config.anio} en el Portal de Alumnas de MOVE Dance Academy. Solo toma unos minutos:\n${datos.urlPortal}\n\nAl entrar, toquen «📝 Actualiza tus datos ${datos.config.anio}». ¡Gracias!`;
  }

  async function previaRecordatorio() {
    const ids = deEstaParte().filter((a) => elegidas.has(a.id)).map((a) => a.id);
    const caja = $("adRecordatorio");
    caja.replaceChildren();
    if (!ids.length) return mensaje("Elige al menos una alumna (casilla de cada una o «Elegir las que se ven»).", "error");
    try {
      const p = await llamar({ accion: "recepcionActualizacionDatosRecordatorioPrevia", ids });
      recordatorioPrevia = { ...p, ids };
      caja.append(n("p", "pista-campo", `Se manda 1 mensaje por teléfono (las hermanas juntas): ${p.numeros} número${p.numeros === 1 ? "" : "s"}, uno por uno con pausas.${p.plan && p.plan.dias > 1 ? ` Con el tope de 50 al día, termina en ${p.plan.dias} días.` : ""}`));
      if (p.sinTelefono.length) caja.append(n("p", "ad-alerta", `Sin WhatsApp válido (no se les manda): ${p.sinTelefono.join(", ")}`));
      if (p.ejemplo) caja.append(n("pre", "ad-ejemplo", p.ejemplo));
      const fila = n("div", "ad-fila");
      fila.append(
        boton(`📲 Sí, mandar a ${p.numeros}`, "btn-grande btn-siguiente btn-chico", mandarRecordatorio),
        boton("Cancelar", "btn-secundario btn-chico", () => caja.replaceChildren())
      );
      if (p.numeros) caja.append(fila);
      caja.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch (e) {
      mensaje(e.message, "error");
    }
  }

  async function mandarRecordatorio(e) {
    if (!recordatorioPrevia || ocupado) return;
    ocupado = true;
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const r = await llamar({ accion: "recepcionActualizacionDatosRecordatorio", ids: recordatorioPrevia.ids, confirmados: recordatorioPrevia.numeros });
      $("adRecordatorio").replaceChildren();
      elegidas = new Set();
      pintarFilas();
      mensaje(`📲 Recordatorio en camino a ${r.numeros} número${r.numeros === 1 ? "" : "s"}. El avance se ve en 🏕️ Curso de vacaciones → «📲 Mensajes WhatsApp».`, "ok");
    } catch (err) {
      mensaje(err.message, "error");
      btn.disabled = false;
    } finally {
      ocupado = false;
    }
  }

  function exportarCsv() {
    const celda = (v) => {
      const t = String(v ?? "");
      // Evita que Excel lo tome como fórmula.
      const seguro = /^[=+\-@]/.test(t) ? `'${t}` : t;
      return `"${seguro.replace(/"/g, '""')}"`;
    };
    const filas = [["Alumna", "Grupos", "Parte", "Estado", "Fecha", "Aceptó", "Eligió", "Términos", "Versión", "Participa show", "Alerta show", "Qué cambió"]];
    for (const a of visibles()) {
      const u = a.ultimo || {};
      filas.push([a.nombre, a.grupos.join(", "), a.especial ? "Grupo especial" : "General", (ESTADOS[a.estado] || a.estado).replace(/^\S+\s/, ""), fecha(u.fecha), u.quien || "", u.eligio || "", u.terminos || "", u.version || "", u.participaShow || "", a.alertaShow ? "Dijo NO y tiene bailes" : "", u.cambios || ""]);
    }
    const csv = "﻿" + filas.map((f) => f.map(celda).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `actualizacion-datos-${datos.config.anio}-${parte}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  document.querySelectorAll("#adPartes button").forEach((b) =>
    b.addEventListener("click", () => {
      parte = b.dataset.parte;
      elegidas = new Set();
      filtro = "todas";
      busqueda = "";
      pintar();
    })
  );
})();
