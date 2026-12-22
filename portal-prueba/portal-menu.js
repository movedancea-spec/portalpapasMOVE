// ==========================================
// MENÚ DEL PORTAL DE ALUMNAS (2026-12-22)
// Pestañas Inicio · Clases · Pagos · Mensajes · Más: barra fija abajo en el
// celular y menú a la izquierda en la computadora (el CSS decide). Cada
// pestaña muestra solo su sección y el botón «atrás» del teléfono regresa
// sin salirse del portal.
//
// Usa lo que ya existe en portal.js (mostrarPantalla, llamarWorker,
// alumnaSeleccionada, pagoActual, credencialesAlumna) sin cambiar su lógica:
// portal.js solo avisa aquí qué pantalla abrió (PortalMenu.alMostrarPantalla)
// y manda los eventos «portal:pago» y «portal:resumen» para el Inicio, así
// el Inicio no vuelve a pedir al Worker lo que el perfil ya trajo.
//
// El historial del navegador lleva una pila propia: [guardia, Inicio,
// pestaña, pantalla…]. La «guardia» es una entrada de más antes del Inicio:
// si alguien aprieta «atrás» estando en Inicio, cae en la guardia y aquí se
// vuelve a poner el Inicio (no regresa a la pantalla de la clave). Android
// igual puede cerrar la app si se aprieta muchas veces seguidas: eso lo
// decide el sistema, no la página.
// ==========================================
(function () {
  const $ = (id) => document.getElementById(id);
  const PANTALLAS_FUERA = ["pantallaCargando", "pantallaAlumna", "pantallaClave"];
  const PERFIL = "pantallaPerfil";
  // «Más» no es una pestaña: es un panel con opciones (2026-12-22, decisión de
  // Ana). Algunas opciones abren una de estas secciones; en el menú se marca «Más».
  const SECCIONES_MAS = ["perfil", "recogida", "notificaciones", "familia", "clave"];
  const TABS = ["inicio", "clases", "pagos", "mensajes", ...SECCIONES_MAS];
  const botonDelMenu = (tab) => (SECCIONES_MAS.includes(tab) ? "mas" : tab);
  // A qué pestaña pertenece cada pantalla (para marcar la pestaña en el menú).
  const TAB_DE_PANTALLA = {
    pantallaEvaluaciones: "clases", pantallaEvalMaestras: "clases", pantallaEvalForm: "clases",
    pantallaHistorialPagos: "pagos",
    pantallaMensajesAnuncios: "mensajes", pantallaMensajesMaestra: "mensajes", pantallaInfoImportante: "mensajes",
    pantallaAvisosEntradas: "mensajes", pantallaReconocimientos: "mensajes", pantallaSelectorMaestra: "mensajes", pantallaChat: "mensajes",
    pantallaFotoShow: "perfil", pantallaEstadoTrajes: "perfil", pantallaVideoShow: "perfil",
    pantallaActualizaDatos: "inicio",
  };
  const BOTONES_SHOW = [
    { id: "btnFotoShow", texto: "📸 Foto del show" },
    { id: "btnEstadoTrajes", texto: "👗 Estado de trajes" },
    { id: "btnVideoShow", texto: "🎬 Video Show" },
  ];

  let enPortal = false;
  let tabActual = "inicio";
  let pila = []; // [{ p, tab }] — refleja las entradas del historial después de la guardia
  let desdeHistorial = false; // mostrarPantalla llamado por el botón «atrás»: no se agrega nada
  let ignorarPop = 0; // history.back() que hicimos nosotros
  let pendiente = null; // qué hacer cuando termine un history.go(-n)
  let alumnaDelInicio = null;
  let consultaInicio = 0;

  const hayAlumna = () => (typeof alumnaSeleccionada !== "undefined" && alumnaSeleccionada ? alumnaSeleccionada : null);
  const igual = (a, b) => a && b && a.p === b.p && (a.p !== PERFIL || a.tab === b.tab);
  const estado = (i) => ({ mp: "portal", i, p: pila[i].p, tab: pila[i].tab, mas: !!pila[i].mas });

  // ---------------- Pestañas ----------------
  function pintarTab(tab) {
    tabActual = tab;
    TABS.forEach((t) => {
      const panel = $("tab" + t[0].toUpperCase() + t.slice(1));
      if (panel) panel.hidden = t !== tab;
    });
    marcarMenu(tab);
  }

  function marcarMenu(tab) {
    const boton = masAbierto ? "mas" : botonDelMenu(tab);
    document.querySelectorAll("#appNav [data-tab]").forEach((b) => {
      const activo = b.dataset.tab === boton;
      b.classList.toggle("activo", activo);
      if (activo) b.setAttribute("aria-current", "page");
      else b.removeAttribute("aria-current");
    });
  }

  // Mostrar una entrada de la pila sin volver a meterla al historial.
  function mostrarEntrada(entrada) {
    desdeHistorial = true;
    try {
      pintarMas(!!entrada.mas);
      if (entrada.p === PERFIL) pintarTab(entrada.tab);
      mostrarPantalla(entrada.p);
    } finally {
      desdeHistorial = false;
    }
    // Abrir o cerrar el panel no mueve la pantalla de abajo.
    if (!entrada.mas && !cerrandoMas) window.scrollTo(0, 0);
    cerrandoMas = false;
  }

  // ---------------- Panel «Más» ----------------
  // Celular: sube desde la barra, encima de la pantalla actual. Computadora: se
  // despliega dentro del menú izquierdo. Abierto ocupa una entrada propia del
  // historial (la misma pantalla con «mas: true»), así el «atrás» del teléfono
  // lo cierra sin moverse de donde estaba.
  let masAbierto = false;
  let cerrandoMas = false;
  function pintarMas(abierto) {
    masAbierto = abierto;
    const panel = $("panelMas");
    if (panel) panel.hidden = !abierto;
    if ($("fondoMas")) $("fondoMas").hidden = !abierto;
    if ($("btnMenuMas")) $("btnMenuMas").setAttribute("aria-expanded", abierto ? "true" : "false");
    document.body.classList.toggle("mas-abierto", abierto);
    marcarMenu(tabActual);
    if (abierto && panel) panel.scrollTop = 0;
  }
  function abrirMas() {
    if (!enPortal || masAbierto) return;
    const arriba = pila[pila.length - 1];
    pila.push({ ...arriba, mas: true });
    history.pushState(estado(pila.length - 1), "");
    pintarMas(true);
  }
  function cerrarMas(despues) {
    const arriba = pila[pila.length - 1];
    if (!arriba || !arriba.mas) {
      pintarMas(false);
      if (despues) despues();
      return;
    }
    pila.pop();
    pendiente = () => {
      pintarMas(false);
      if (despues) despues();
    };
    history.back();
  }

  // Ir a una pestaña desde cualquier lado: la pila queda [Inicio, pestaña].
  function irATab(tab, despues) {
    if (!enPortal) return;
    const terminar = () => {
      pintarMas(false);
      pila = [{ p: PERFIL, tab: "inicio" }];
      if (tab !== "inicio") {
        pila.push({ p: PERFIL, tab });
        history.pushState(estado(1), "");
      }
      mostrarEntrada(pila[pila.length - 1]);
      if (despues) despues();
    };
    const sobran = pila.length - 1;
    if (sobran > 0) {
      pendiente = terminar;
      history.go(-sobran);
    } else {
      terminar();
    }
  }

  // ---------------- Lo que avisa portal.js ----------------
  function alMostrarPantalla(id) {
    const nav = $("appNav");
    if (PANTALLAS_FUERA.includes(id)) {
      pintarMas(false);
      document.body.classList.remove("con-menu");
      if (nav) nav.hidden = true;
      if (enPortal) {
        // Salió (o la sesión terminó): las entradas viejas ya no abren nada.
        enPortal = false;
        pila = [];
        alumnaDelInicio = null;
        history.replaceState({ mp: "fuera" }, "");
      }
      return;
    }
    document.body.classList.add("con-menu");
    if (nav) nav.hidden = false;

    if (!enPortal) {
      // Acaba de entrar: siempre al Inicio.
      enPortal = true;
      pila = [{ p: PERFIL, tab: "inicio" }];
      history.replaceState({ mp: "guardia" }, "");
      history.pushState(estado(0), "");
      pintarTab("inicio");
      revisarAlumna();
      return;
    }
    if (id === PERFIL) revisarAlumna();
    if (desdeHistorial) return;
    // Algo abrió otra pantalla con el panel abierto (no debería pasar: las
    // opciones lo cierran antes); se cierra a la vista para no taparla.
    if (masAbierto) pintarMas(false);

    const nueva = { p: id, tab: tabActual };
    const arriba = pila[pila.length - 1];
    if (igual(arriba, nueva)) {
      if (id === PERFIL) pintarTab(tabActual);
      return;
    }
    // Un «← Volver» de la página = lo mismo que el «atrás» del teléfono.
    if (pila.length >= 2 && pila[pila.length - 2].p === id) {
      pila.pop();
      ignorarPop++;
      history.back();
      if (id === PERFIL) pintarTab(pila[pila.length - 1].tab);
      else marcarMenu(TAB_DE_PANTALLA[id] || tabActual);
      return;
    }
    pila.push(nueva);
    history.pushState(estado(pila.length - 1), "");
    marcarMenu(id === PERFIL ? tabActual : TAB_DE_PANTALLA[id] || tabActual);
    window.scrollTo(0, 0);
  }

  window.addEventListener("popstate", (e) => {
    if (pendiente) {
      const fn = pendiente;
      pendiente = null;
      fn();
      return;
    }
    if (ignorarPop > 0) {
      ignorarPop--;
      return;
    }
    if (!enPortal) return;
    const st = e.state || {};
    if (masAbierto && st.mp === "portal" && Number(st.i) === pila.length - 2) {
      pila.pop();
      cerrandoMas = true;
      mostrarEntrada(pila[pila.length - 1]);
      return;
    }
    if (st.mp !== "portal") {
      // «Atrás» estando en Inicio: se queda en el portal, en el Inicio.
      pila = [{ p: PERFIL, tab: "inicio" }];
      history.pushState(estado(0), "");
      mostrarEntrada(pila[0]);
      return;
    }
    const i = Math.max(0, Number(st.i) || 0);
    if (i < pila.length) {
      cerrandoMas = masAbierto && i === pila.length - 1;
      pila = pila.slice(0, i + 1);
      mostrarEntrada(pila[i]);
    } else if (st.p === PERFIL) {
      // «Adelante» (computadora) a una pestaña: se puede.
      pila = pila.concat([{ p: PERFIL, tab: TABS.includes(st.tab) ? st.tab : "inicio" }]).slice(0, i + 1);
      mostrarEntrada(pila[pila.length - 1]);
    } else {
      // «Adelante» a una pantalla interna (chat, listas): sus datos ya no
      // están cargados, así que mejor no se abre.
      ignorarPop++;
      history.back();
    }
  });

  // ---------------- Inicio ----------------
  let promesaTarjetas = null;
  const TARJETAS_DISENO = ["mensualidad", "proximaClase", "avisoAcademia", "racha", "reconocimientos", "show"].map((id) => ({ id, visible: true }));

  function tarjetasConfiguradas() {
    if (!promesaTarjetas) {
      promesaTarjetas = llamarWorker({ accion: "portalInicioTarjetas" })
        .then((d) => (Array.isArray(d.tarjetas) && d.tarjetas.length ? d.tarjetas : TARJETAS_DISENO))
        .catch(() => {
          promesaTarjetas = null; // se vuelve a intentar la próxima vez
          return TARJETAS_DISENO;
        });
    }
    return promesaTarjetas;
  }

  function revisarAlumna() {
    const a = hayAlumna();
    if (!a) return;
    const saludo = $("appSaludoNombre");
    if (saludo) saludo.textContent = (a.nombre || "").split(" ")[0] || a.nombre || "";
    pintarAvatares();
    if (alumnaDelInicio === a.id) return;
    alumnaDelInicio = a.id;
    cargarInicio(a.id);
  }

  function elemento(tag, clase, texto) {
    const n = document.createElement(tag);
    if (clase) n.className = clase;
    if (texto !== undefined) n.textContent = texto;
    return n;
  }

  // Una tarjeta del Inicio: toda la tarjeta lleva a su sección.
  function tarjeta(id, icono, titulo, alTocar) {
    const t = elemento("div", "inicio-tarjeta cargando");
    t.dataset.tarjeta = id;
    t.setAttribute("role", "button");
    t.tabIndex = 0;
    const cab = elemento("div", "inicio-tarjeta-cab");
    cab.appendChild(elemento("span", "inicio-tarjeta-icono", icono));
    cab.appendChild(elemento("span", "inicio-tarjeta-titulo", titulo));
    cab.appendChild(elemento("span", "inicio-tarjeta-flecha", "›"));
    t.appendChild(cab);
    const cuerpo = elemento("div", "inicio-tarjeta-cuerpo");
    cuerpo.appendChild(elemento("p", "inicio-tarjeta-texto suave", "Cargando…"));
    t.appendChild(cuerpo);
    const ir = (ev) => {
      // Un botón o enlace dentro de la tarjeta hace lo suyo.
      if (ev.target.closest("a, button")) return;
      alTocar();
    };
    t.addEventListener("click", ir);
    t.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        alTocar();
      }
    });
    return { nodo: t, cuerpo };
  }

  function llenar(t, ...nodos) {
    t.nodo.classList.remove("cargando");
    t.cuerpo.innerHTML = "";
    nodos.filter(Boolean).forEach((n) => t.cuerpo.appendChild(n));
  }

  const vigente = (consulta, alumnaId) => consulta === consultaInicio && hayAlumna() && hayAlumna().id === alumnaId;
  const abrirDentro = (tab, botonId) => irATab(tab, () => { const b = $(botonId); if (b && !b.hidden) b.click(); });

  async function cargarInicio(alumnaId) {
    const consulta = ++consultaInicio;
    const cont = $("inicioTarjetas");
    if (!cont) return;
    cont.innerHTML = "";
    $("clasesProxima") && ($("clasesProxima").innerHTML = "");
    const lista = await tarjetasConfiguradas();
    if (!vigente(consulta, alumnaId)) return;
    const constructores = {
      mensualidad: () => tarjetaMensualidad(),
      proximaClase: () => tarjetaProximaClase(consulta, alumnaId),
      avisoAcademia: () => tarjetaAviso(consulta),
      racha: () => tarjetaRacha(alumnaId),
      reconocimientos: () => tarjetaReconocimientos(consulta, alumnaId),
      show: () => tarjetaShow(),
    };
    lista.filter((t) => t.visible && constructores[t.id]).forEach((t) => {
      const nodo = constructores[t.id]();
      if (nodo) cont.appendChild(nodo);
    });
    // La próxima clase también se ve dentro de «Clases», aunque Recepción
    // haya quitado la tarjeta del Inicio.
    if (!lista.some((t) => t.id === "proximaClase" && t.visible)) pedirProximaClase(consulta, alumnaId);
  }

  // --- Mensualidad ---
  let tarjetaPago = null;
  function tarjetaMensualidad() {
    tarjetaPago = tarjeta("mensualidad", "💳", "Mensualidad", () => irATab("pagos"));
    pintarPago(typeof pagoActual !== "undefined" ? pagoActual : null);
    return tarjetaPago.nodo;
  }
  function pintarPago(pago) {
    if (!tarjetaPago) return;
    if (!pago) {
      tarjetaPago.nodo.hidden = true;
      return;
    }
    tarjetaPago.nodo.hidden = false;
    const est = String(pago.estado || "").toUpperCase();
    const fila = elemento("div", "inicio-fila");
    const badge = elemento("span", "badge-estado " + ((typeof claseBadge === "function" && claseBadge(pago.estado)) || "badge-neutro"), pago.estado || "-");
    fila.appendChild(badge);
    if (pago.monto) fila.appendChild(elemento("span", "inicio-monto", "Q" + pago.monto));
    const nota = pago.notaMonto ? elemento("p", "inicio-tarjeta-texto suave", pago.notaMonto) : null;
    let accion = null;
    if (est === "PAGADO") {
      accion = elemento("p", "inicio-tarjeta-texto", "✅ ¡Gracias! Este mes ya está pagado.");
    } else if (pago.linkPago) {
      accion = elemento("a", "btn-grande btn-siguiente inicio-btn", "💳 Pagar");
      accion.href = pago.linkPago;
      accion.target = "_blank";
      accion.rel = "noopener";
    } else if (est !== "EN REVISION" && $("btnGenerarLink")) {
      // Mismo botón de siempre en «Pagos» (genera el link con la misma lógica).
      accion = elemento("button", "btn-grande btn-siguiente inicio-btn", "💳 Pagar");
      accion.type = "button";
      accion.addEventListener("click", () => irATab("pagos", () => {
        const b = $("btnGenerarLink");
        if (b && !b.hidden && !b.disabled) b.click();
      }));
    }
    llenar(tarjetaPago, fila, nota, accion);
  }
  document.addEventListener("portal:pago", (e) => pintarPago(e.detail));

  // --- Próxima clase ---
  const mayuscula = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);
  function textoProxima(p) {
    if (p.enCurso) return `En clase ahora · hasta las ${p.fin}`;
    return `${mayuscula(p.cuando)} · ${p.inicio} a ${p.fin}`;
  }
  // Feriados de Recepción («📅 Días feriados») que cayeron en un día de su
  // clase antes de la próxima: «🚫 El jueves 24 dic no hay clase (Nochebuena)».
  function avisosSinClase(p) {
    return (p.sinClase || []).map((f) =>
      elemento("p", "inicio-sin-clase", `🚫 El ${f.texto} no hay clase${f.nombre ? ` (${f.nombre})` : ""}`)
    );
  }
  let promesaProxima = null;
  function pedirProximaClase(consulta, alumnaId) {
    promesaProxima = llamarWorker({ accion: "proximaClaseAlumna", alumnaId, ...credencialesAlumna() })
      .then((d) => d.proxima || null)
      .catch(() => null);
    promesaProxima.then((p) => {
      if (!vigente(consulta, alumnaId)) return;
      const lugar = $("clasesProxima");
      if (!lugar) return;
      lugar.innerHTML = "";
      if (!p) return;
      const caja = elemento("div", "clases-proxima");
      caja.appendChild(elemento("p", "clases-proxima-titulo", "🩰 Próxima clase"));
      caja.appendChild(elemento("p", "clases-proxima-grupo", p.grupo));
      caja.appendChild(elemento("p", "clases-proxima-hora", textoProxima(p)));
      avisosSinClase(p).forEach((n) => caja.appendChild(n));
      caja.appendChild(elemento("p", "inicio-tarjeta-texto suave", "Según el horario de la academia."));
      lugar.appendChild(caja);
    });
    return promesaProxima;
  }
  function tarjetaProximaClase(consulta, alumnaId) {
    const t = tarjeta("proximaClase", "🩰", "Próxima clase", () => irATab("clases"));
    pedirProximaClase(consulta, alumnaId).then((p) => {
      if (!vigente(consulta, alumnaId)) return;
      // Sin un horario que se entienda no se muestra nada (nunca una hora inventada).
      if (!p) {
        t.nodo.hidden = true;
        return;
      }
      llenar(t, ...avisosSinClase(p), elemento("p", "inicio-tarjeta-fuerte", p.grupo), elemento("p", "inicio-tarjeta-texto", textoProxima(p)));
    });
    return t.nodo;
  }

  // --- Aviso más reciente de la academia ---
  function tarjetaAviso(consulta) {
    let botonDestino = "btnMensajesAnuncios";
    const t = tarjeta("avisoAcademia", "📢", "Aviso de la academia", () => abrirDentro("mensajes", botonDestino));
    Promise.allSettled([
      llamarWorker({ accion: "obtenerAnunciosMes", publico: "Familias" }),
      llamarWorker({ accion: "obtenerAvisosImportantes" }),
    ]).then(([anuncios, avisos]) => {
      if (consulta !== consultaInicio) return;
      const todos = [];
      if (anuncios.status === "fulfilled") (anuncios.value.anuncios || []).forEach((a) => todos.push({ ...a, boton: "btnMensajesAnuncios" }));
      if (avisos.status === "fulfilled") (avisos.value.avisos || []).forEach((a) => todos.push({ ...a, boton: "btnInfoImportante" }));
      const fechaDe = (a) => new Date(a.fecha || 0).getTime() || 0;
      todos.sort((a, b) => fechaDe(b) - fechaDe(a));
      const ultimo = todos[0];
      if (!ultimo) {
        if (anuncios.status === "rejected" && avisos.status === "rejected") t.nodo.hidden = true;
        else llenar(t, elemento("p", "inicio-tarjeta-texto suave", "Por ahora no hay avisos nuevos."));
        return;
      }
      botonDestino = ultimo.boton;
      const fecha = typeof formatearFechaHoraMensajePortal === "function" ? formatearFechaHoraMensajePortal(ultimo.fecha) : "";
      llenar(
        t,
        ultimo.titulo ? elemento("p", "inicio-tarjeta-fuerte", ultimo.titulo) : null,
        elemento("p", "inicio-tarjeta-texto recorte", ultimo.mensaje || ""),
        fecha ? elemento("p", "inicio-tarjeta-texto suave", "🕐 " + fecha) : null
      );
    });
    return t.nodo;
  }

  // --- Racha (la trae el saludo semanal de portal.js) ---
  let tarjetaRachaActual = null;
  let ultimoResumen = null;
  function tarjetaRacha(alumnaId) {
    tarjetaRachaActual = { t: tarjeta("racha", "🔥", "Racha", () => irATab("clases")), alumnaId };
    if (ultimoResumen && ultimoResumen.alumnaId === alumnaId) pintarRacha(ultimoResumen);
    return tarjetaRachaActual.t.nodo;
  }
  function pintarRacha(r) {
    if (!tarjetaRachaActual || tarjetaRachaActual.alumnaId !== r.alumnaId) return;
    const t = tarjetaRachaActual.t;
    if (r.racha === null || r.racha === undefined) {
      t.nodo.hidden = true;
      return;
    }
    const n = r.racha;
    const s = r.clasesSemana === 1 ? "" : "s";
    llenar(
      t,
      elemento("p", "inicio-tarjeta-fuerte", n > 0 ? `${n} semana${n === 1 ? "" : "s"} seguida${n === 1 ? "" : "s"}` : r.clasesSemana > 0 ? "¡Vas muy bien esta semana!" : "¡Empieza tu racha esta semana!"),
      elemento("p", "inicio-tarjeta-texto suave", `Esta semana: ${r.clasesSemana || 0} clase${s}.`)
    );
  }
  document.addEventListener("portal:resumen", (e) => {
    ultimoResumen = e.detail;
    pintarRacha(e.detail);
  });

  // --- Último reconocimiento ---
  function tarjetaReconocimientos(consulta, alumnaId) {
    const t = tarjeta("reconocimientos", "💗", "Reconocimientos", () => abrirDentro("mensajes", "btnMisReconocimientos"));
    llamarWorker({ accion: "reconocimientosDeAlumna", alumnaId, ...credencialesAlumna() })
      .then((d) => {
        if (!vigente(consulta, alumnaId)) return;
        const lista = (d.reconocimientos || []).slice().sort((a, b) => (new Date(b.fecha).getTime() || 0) - (new Date(a.fecha).getTime() || 0));
        const r = lista[0];
        if (!r) {
          llenar(t, elemento("p", "inicio-tarjeta-texto suave", "Aquí vas a ver las notitas de tus maestras."));
          return;
        }
        llenar(
          t,
          elemento("p", "inicio-tarjeta-texto recorte", `“${r.mensaje || ""}”`),
          elemento("p", "inicio-tarjeta-texto suave", [r.maestra, lista.length > 1 ? `${lista.length} en total` : ""].filter(Boolean).join(" · "))
        );
      })
      .catch(() => {
        if (vigente(consulta, alumnaId)) t.nodo.hidden = true;
      });
    return t.nodo;
  }

  // --- Show: solo lo que Recepción tenga encendido ---
  // portal.js y video-show.js ya deciden si cada botón del show se ve (con sus
  // interruptores de Recepción); aquí solo se copia ese «se ve / no se ve».
  let tarjetaShowActual = null;
  function tarjetaShow() {
    tarjetaShowActual = tarjeta("show", "🎭", "Show", () => abrirMas());
    pintarShow();
    return tarjetaShowActual.nodo;
  }
  function pintarShow() {
    const visibles = BOTONES_SHOW.filter((b) => $(b.id) && !$(b.id).hidden);
    if (!tarjetaShowActual) return;
    tarjetaShowActual.nodo.hidden = !visibles.length;
    if (!visibles.length) return;
    const fila = elemento("div", "inicio-chips");
    visibles.forEach((b) => {
      const chip = elemento("button", "inicio-chip", b.texto);
      chip.type = "button";
      chip.addEventListener("click", () => $(b.id).click());
      fila.appendChild(chip);
    });
    llenar(tarjetaShowActual, fila);
  }
  const observador = new MutationObserver(pintarShow);
  BOTONES_SHOW.forEach((b) => $(b.id) && observador.observe($(b.id), { attributes: true, attributeFilter: ["hidden"] }));

  // El grupo «🎟️ Avisos de entradas» no deja un hueco si Recepción lo apagó.
  const observarVacio = (id) => {
    const caja = $(id);
    if (!caja) return;
    const revisar = () => { caja.hidden = ![...caja.querySelectorAll("button, a")].some((b) => !b.hidden); };
    new MutationObserver(revisar).observe(caja, { attributes: true, subtree: true, attributeFilter: ["hidden"] });
    revisar();
  };

  // ---------------- Menú ----------------
  document.querySelectorAll("#appNav [data-tab]").forEach((b) => {
    b.addEventListener("click", () => {
      const tab = b.dataset.tab;
      if (tab === "mas") {
        if (masAbierto) cerrarMas();
        else abrirMas();
        return;
      }
      const arriba = pila[pila.length - 1];
      // Tocar la pestaña en la que ya está = subir al principio.
      if (arriba && arriba.p === PERFIL && arriba.tab === tab) {
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      irATab(tab);
    });
  });
  document.querySelectorAll("[data-ir-tab]").forEach((b) => b.addEventListener("click", () => irATab(b.dataset.irTab)));
  observarVacio("grupoMensajesLista");

  // Opciones del panel que son botones de siempre (show, Jugar, Salir,
  // Olvidar): primero se cierra el panel (y su entrada del historial) y
  // después se toca el botón, así su pantalla queda encima de donde estaba.
  let dejarPasar = null;
  const panelMas = $("panelMas");
  if (panelMas) {
    panelMas.addEventListener(
      "click",
      (ev) => {
        const b = ev.target.closest("button");
        if (!b || b.dataset.irTab || b === dejarPasar) return;
        ev.stopPropagation();
        cerrarMas(() => {
          dejarPasar = b;
          try {
            b.click();
          } finally {
            dejarPasar = null;
          }
        });
      },
      true
    );
  }
  if ($("fondoMas")) $("fondoMas").addEventListener("click", () => cerrarMas());
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && masAbierto) cerrarMas();
  });

  // ---------------- Foto de la alumna ----------------
  // La foto es la misma #fotoPerfil de siempre (la pone portal.js con el
  // perfil y al cambiarla); aquí solo se copia al menú y, si no hay foto o no
  // carga, se muestran las iniciales. Cambia sola al cambiar de hija.
  const foto = $("fotoPerfil");
  let fotoFallo = false;
  function iniciales(nombre) {
    const partes = String(nombre || "").trim().split(/\s+/).filter(Boolean);
    return ((partes[0] || "")[0] || "").concat((partes[1] || "")[0] || "").toUpperCase() || "🩰";
  }
  function pintarAvatares() {
    const a = hayAlumna();
    const src = foto && !foto.hidden && !fotoFallo ? foto.getAttribute("src") : "";
    const ini = iniciales(a && a.nombre);
    document.querySelectorAll(".avatar-alumna").forEach((cont) => {
      const img = cont.querySelector("img");
      const letras = cont.querySelector(".avatar-iniciales");
      if (img && img !== foto) {
        if (src) img.src = src;
        img.hidden = !src;
      }
      if (letras) {
        letras.textContent = ini;
        letras.hidden = !!src;
      }
      cont.classList.toggle("con-foto", !!src);
    });
    if ($("menuNombre")) $("menuNombre").textContent = a ? a.nombre || "" : "";
  }
  if (foto) {
    foto.addEventListener("error", () => {
      fotoFallo = true;
      pintarAvatares();
    });
    foto.addEventListener("load", () => {
      fotoFallo = false;
      pintarAvatares();
    });
    new MutationObserver(() => {
      fotoFallo = false;
      pintarAvatares();
    }).observe(foto, { attributes: true, attributeFilter: ["src", "hidden"] });
  }

  window.PortalMenu = { alMostrarPantalla, irATab, abrirMas, cerrarMas };
})();
