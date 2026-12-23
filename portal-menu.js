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
      if (despues) setTimeout(despues, 0);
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
  const TARJETAS_DISENO = ["mensualidad", "pagosEspeciales", "asistencia", "proximaClase", "avisoAcademia", "reconocimientos", "show"].map((id) => ({ id, visible: true }));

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
  // Lo que se abre desde el Inicio se abre DIRECTO (sin pasar por su
  // pestaña), así el «atrás» regresa al Inicio (pedido de Ana, 2026-12-22).
  const abrirDesdeInicio = (botonId) => { const b = $(botonId); if (b && !b.hidden) b.click(); };

  // Tarjetas que salen SIEMPRE (decisión de Ana, 2026-12-22): Recepción las
  // puede mover, pero no ocultar. Si un dato no se puede leer, la tarjeta lo
  // dice; nunca muestra «al día» sin estar segura.
  const FIJAS_INICIO = ["mensualidad", "pagosEspeciales", "asistencia"];

  async function cargarInicio(alumnaId) {
    const consulta = ++consultaInicio;
    const cont = $("inicioTarjetas");
    if (!cont) return;
    cont.innerHTML = "";
    $("clasesProxima") && ($("clasesProxima").innerHTML = "");
    let lista = await tarjetasConfiguradas();
    if (!vigente(consulta, alumnaId)) return;
    // Aunque lo guardado (o un Worker viejo) no las traiga, las fijas van.
    const faltan = FIJAS_INICIO.filter((id) => !lista.some((t) => t.id === id)).map((id) => ({ id, visible: true }));
    lista = faltan.concat(lista);
    const constructores = {
      mensualidad: () => tarjetaMensualidad(consulta, alumnaId),
      pagosEspeciales: () => tarjetaPagosEspeciales(alumnaId),
      asistencia: () => tarjetaAsistencia(consulta, alumnaId),
      proximaClase: () => tarjetaProximaClase(consulta, alumnaId),
      avisoAcademia: () => tarjetaAviso(consulta),
      reconocimientos: () => tarjetaReconocimientos(consulta, alumnaId),
      show: () => tarjetaShow(),
    };
    lista.filter((t) => (t.visible || FIJAS_INICIO.includes(t.id)) && constructores[t.id]).forEach((t) => {
      const nodo = constructores[t.id]();
      if (nodo) cont.appendChild(nodo);
    });
    // La próxima clase también se ve dentro de «Clases», aunque Recepción
    // haya quitado la tarjeta del Inicio.
    if (!lista.some((t) => t.id === "proximaClase" && t.visible)) pedirProximaClase(consulta, alumnaId);
  }

  const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
  // Mes de Guatemala (no el del celular): 0 = enero.
  function mesGuatemala() {
    const n = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Guatemala", month: "numeric" }).format(new Date()));
    return n - 1;
  }
  const quetzales = (n) => "Q" + (Number(n) % 1 ? Number(n).toFixed(2) : String(Number(n)));
  function sello(texto, tipo) {
    return elemento("span", "inicio-sello inicio-sello-" + tipo, texto);
  }

  // --- Mensualidad del mes ---
  // Datos: la mensualidad que ya trae el perfil (pagoActual, la misma lógica
  // de pagos y mora del Worker) + el historial del año (historialPagos, el
  // mismo de «📅 Historial de mensualidades») para saber si quedó algún mes
  // anterior pendiente. «AL DÍA» solo si este mes está PAGADO y el historial
  // se pudo leer sin meses pendientes. Ojo: el historial es del año en curso.
  let mensualidad = null; // { t, alumnaId, pago, historial: undefined | null | [] }
  function tarjetaMensualidad(consulta, alumnaId) {
    const t = tarjeta("mensualidad", "💳", "Mensualidad", () => irATab("pagos"));
    mensualidad = { t, alumnaId, pago: typeof pagoActual !== "undefined" ? pagoActual : null, historial: undefined };
    const actual = mensualidad;
    llamarWorker({ accion: "historialPagos", alumnaId, ...credencialesAlumna() })
      .then((d) => (actual.historial = Array.isArray(d.historial) ? d.historial : null))
      .catch(() => (actual.historial = null))
      .then(() => {
        if (vigente(consulta, alumnaId) && mensualidad === actual) pintarMensualidad();
      });
    return t.nodo;
  }
  document.addEventListener("portal:pago", (e) => {
    // Al generar el link (o al cambiar de hija) llega la mensualidad nueva.
    const a = hayAlumna();
    if (!mensualidad || !a || a.id !== mensualidad.alumnaId) return;
    mensualidad.pago = e.detail;
    if (mensualidad.historial !== undefined) pintarMensualidad();
  });

  function pintarMensualidad() {
    const { t, pago, historial } = mensualidad;
    const mesIdx = mesGuatemala();
    const mes = MESES[mesIdx];
    const est = (x) => String((x && x.estado) || "").toUpperCase().trim();
    const estado = est(pago);
    const anteriores = Array.isArray(historial)
      ? historial.filter((h) => MESES.indexOf(h.mes) > -1 && MESES.indexOf(h.mes) < mesIdx && est(h) === "PENDIENTE")
      : [];
    const enRevision = pago && estado !== "PAGADO" && (estado === "EN REVISION" || pago.tieneComprobante);
    const debeEste = pago && estado === "PENDIENTE" && !enRevision;

    // Mes que no se cobra (diciembre = Winter Camp): se dice tal cual; solo
    // cuentan los meses anteriores pendientes.
    const sinCobro = typeof mesSinMensualidadActual !== "undefined" && mesSinMensualidadActual ? mesSinMensualidadActual : null;
    if (sinCobro) {
      const nodosSin = [];
      if (anteriores.length) nodosSin.push(sello("PENDIENTE", "pendiente"));
      else if (Array.isArray(historial)) nodosSin.push(sello("AL DÍA", "aldia"));
      else nodosSin.push(sello("SIN MENSUALIDAD", "neutro"));
      nodosSin.push(elemento("p", "inicio-tarjeta-texto", sinCobro.texto));
      if (anteriores.length) {
        const listaSin = anteriores.map((h) => h.mes + (h.monto ? ` (${quetzales(h.monto)})` : "")).join(", ");
        nodosSin.push(elemento("p", "inicio-mora", `⚠️ Falta${anteriores.length === 1 ? "" : "n"}: ${listaSin}.`));
        const b = elemento("button", "btn-secundario btn-ancho inicio-btn-sec", "Ver y pagar meses anteriores");
        b.type = "button";
        b.addEventListener("click", () => abrirDesdeInicio("btnHistorialPagos"));
        nodosSin.push(b);
      }
      if (historial === null) nodosSin.push(elemento("p", "inicio-tarjeta-texto suave", "No pudimos revisar los meses anteriores."));
      llenar(t, ...nodosSin);
      return;
    }

    let cabeza;
    if (debeEste || anteriores.length) cabeza = sello("PENDIENTE", "pendiente");
    else if (enRevision) cabeza = sello("EN REVISIÓN", "revision");
    else if (estado === "PAGADO" && Array.isArray(historial)) cabeza = sello("AL DÍA", "aldia");
    else if (estado === "PAGADO") cabeza = sello(`${mes} PAGADO`, "aldia");
    else if (!pago && historial === null) cabeza = sello("NO SE PUDO REVISAR", "neutro");
    else if (!pago) cabeza = sello("SIN REGISTRO", "neutro");
    else cabeza = sello(estado || "SIN ESTADO", "neutro");

    const nodos = [cabeza];
    if (!pago) {
      nodos.push(elemento("p", "inicio-tarjeta-texto", `No encontramos la mensualidad de ${mes}. Si crees que es un error, escribe a Recepción.`));
    } else {
      const fila = elemento("div", "inicio-fila");
      fila.appendChild(elemento("span", "inicio-tarjeta-fuerte", `${mes}:`));
      if (pago.monto) fila.appendChild(elemento("span", "inicio-monto", quetzales(pago.monto)));
      const ESTADO_TEXTO = { PAGADO: "✅ pagada", PENDIENTE: "pendiente", "EN REVISION": "en revisión" };
      fila.appendChild(elemento("span", "inicio-tarjeta-texto", ESTADO_TEXTO[estado] || (pago.estado || "").toLowerCase()));
      nodos.push(fila);
      if (pago.mora && estado !== "PAGADO") nodos.push(elemento("p", "inicio-mora", `Incluye mora de ${quetzales(pago.mora)}.`));
      if (enRevision) nodos.push(elemento("p", "inicio-tarjeta-texto", `🕓 Tu comprobante de ${mes} está en revisión.`));
    }
    if (anteriores.length) {
      const lista = anteriores.map((h) => h.mes + (h.monto ? ` (${quetzales(h.monto)})` : "")).join(", ");
      nodos.push(elemento("p", "inicio-mora", `⚠️ También ${anteriores.length === 1 ? "falta" : "faltan"}: ${lista}.`));
    }
    if (historial === null) nodos.push(elemento("p", "inicio-tarjeta-texto suave", "No pudimos revisar los meses anteriores."));

    if (debeEste) {
      // El mismo botón de siempre en «Pagos» (genera el link con la misma lógica).
      let accion;
      if (pago.linkPago) {
        accion = elemento("a", "btn-grande btn-siguiente inicio-btn", "💳 Pagar");
        accion.href = pago.linkPago;
        accion.target = "_blank";
        accion.rel = "noopener";
      } else {
        accion = elemento("button", "btn-grande btn-siguiente inicio-btn", "💳 Pagar");
        accion.type = "button";
        accion.addEventListener("click", () => irATab("pagos", () => {
          const b = $("btnGenerarLink");
          if (b && !b.hidden && !b.disabled) b.click();
        }));
      }
      nodos.push(accion);
    }
    if (anteriores.length) {
      const b = elemento("button", "btn-secundario btn-ancho inicio-btn-sec", "Ver y pagar meses anteriores");
      b.type = "button";
      b.addEventListener("click", () => abrirDesdeInicio("btnHistorialPagos"));
      nodos.push(b);
    }
    llenar(t, ...nodos);
  }

  // --- Pagos especiales ---
  // La misma lista que ya trae el perfil (pagosEspeciales del año en curso).
  let especiales = null; // { t, alumnaId }
  function tarjetaPagosEspeciales(alumnaId) {
    const t = tarjeta("pagosEspeciales", "🎽", "Pagos especiales", () => irATab("pagos", irAEspeciales));
    especiales = { t, alumnaId };
    pintarEspeciales(typeof pagosEspecialesActuales !== "undefined" ? pagosEspecialesActuales : null);
    return t.nodo;
  }
  function irAEspeciales() {
    const s = $("seccionPagosEspeciales");
    if (s && !s.hidden) s.scrollIntoView({ block: "start" });
  }
  document.addEventListener("portal:pagosEspeciales", (e) => {
    const a = hayAlumna();
    if (especiales && a && a.id === especiales.alumnaId) pintarEspeciales(e.detail);
  });
  function pintarEspeciales(lista) {
    const t = especiales.t;
    if (!Array.isArray(lista)) {
      llenar(t, sello("NO SE PUDO REVISAR", "neutro"), elemento("p", "inicio-tarjeta-texto", "No pudimos leer los pagos especiales. Vuelve a abrir el portal o revisa en «Pagos»."));
      return;
    }
    const pendientes = lista.filter((p) => {
      if (String(p.estado || "").toUpperCase().trim() === "PAGADO") return false;
      return !(p.saldo !== null && p.saldo !== undefined && Number(p.saldo) <= 0);
    });
    if (!pendientes.length) {
      llenar(t, sello("AL DÍA", "aldia"), elemento("p", "inicio-tarjeta-texto", "Sin pagos especiales pendientes."));
      return;
    }
    const nodos = [sello("PENDIENTE", "pendiente")];
    pendientes.slice(0, 3).forEach((p) => {
      const caja = elemento("div", "inicio-especial");
      const fila = elemento("div", "inicio-fila");
      fila.appendChild(elemento("span", "inicio-tarjeta-fuerte", p.tipo || "Pago especial"));
      const debe = p.saldo !== null && p.saldo !== undefined ? p.saldo : p.montoTotal;
      if (debe !== null && debe !== undefined) fila.appendChild(elemento("span", "inicio-monto", quetzales(debe)));
      caja.appendChild(fila);
      if (p.montoTotal !== null && p.montoTotal !== undefined && p.saldo !== null && p.saldo !== undefined && Number(p.saldo) !== Number(p.montoTotal)) {
        caja.appendChild(elemento("p", "inicio-tarjeta-texto suave", `Pendiente de un total de ${quetzales(p.montoTotal)}.`));
      }
      if (p.fechaLimite && typeof formatearFechaCorta === "function") caja.appendChild(elemento("p", "inicio-tarjeta-texto suave", "⏰ Límite: " + formatearFechaCorta(p.fechaLimite)));
      if (p.tieneComprobantePendiente) caja.appendChild(elemento("p", "inicio-tarjeta-texto", "🕓 Comprobante en revisión."));
      let boton;
      if (p.linkPago) {
        boton = elemento("a", "btn-secundario inicio-btn-sec", "💳 Pagar" + (p.montoLink != null ? " " + quetzales(p.montoLink) : ""));
        boton.href = p.linkPago;
        boton.target = "_blank";
        boton.rel = "noopener";
      } else {
        // En «Pagos» se elige el monto (saldo completo o un abono), como siempre.
        boton = elemento("button", "btn-secundario inicio-btn-sec", "💳 Pagar");
        boton.type = "button";
        boton.addEventListener("click", () => irATab("pagos", irAEspeciales));
      }
      caja.appendChild(boton);
      nodos.push(caja);
    });
    if (pendientes.length > 3) nodos.push(elemento("p", "inicio-tarjeta-texto suave", `Y ${pendientes.length - 3} más en «Pagos».`));
    llenar(t, ...nodos);
  }

  // --- Asistencia del mes (con la racha) ---
  // Ingresos del mes: obtenerAsistenciaMes, los mismos de «📅 Ingresos del
  // mes» en Clases. Racha: la que trae el saludo semanal (portal:resumen).
  let asistencia = null; // { t, alumnaId, registros: undefined|null|[], racha: undefined|null|{} }
  let ultimoResumen = null;
  function tarjetaAsistencia(consulta, alumnaId) {
    const t = tarjeta("asistencia", "📅", "Asistencia del mes", () => irATab("clases"));
    asistencia = { t, alumnaId, registros: undefined, racha: ultimoResumen && ultimoResumen.alumnaId === alumnaId ? ultimoResumen : undefined };
    const actual = asistencia;
    llamarWorker({ accion: "obtenerAsistenciaMes", alumnaId, ...credencialesAlumna() })
      .then((d) => (actual.registros = Array.isArray(d.registros) ? d.registros : null))
      .catch(() => (actual.registros = null))
      .then(() => {
        if (vigente(consulta, alumnaId) && asistencia === actual) pintarAsistencia();
      });
    return t.nodo;
  }
  document.addEventListener("portal:resumen", (e) => {
    ultimoResumen = e.detail;
    if (asistencia && asistencia.alumnaId === e.detail.alumnaId) {
      asistencia.racha = e.detail;
      if (asistencia.registros !== undefined) pintarAsistencia();
    }
  });
  const DIA_CORTO = new Intl.DateTimeFormat("es-GT", { timeZone: "America/Guatemala", weekday: "short", day: "numeric" });
  function pintarAsistencia() {
    const { t, registros, racha } = asistencia;
    const mes = MESES[mesGuatemala()].toLowerCase();
    const nodos = [];
    if (registros === null) {
      nodos.push(elemento("p", "inicio-tarjeta-texto", "No pudimos leer la asistencia de este mes."));
    } else {
      // Días distintos (como la racha): dos marcas el mismo día son una clase.
      const dias = [];
      registros
        .slice()
        .sort((a, b) => new Date(a.fechaHoraIso) - new Date(b.fechaHoraIso))
        .forEach((r) => {
          let texto = r.fechaTexto || "";
          try {
            texto = DIA_CORTO.format(new Date(r.fechaHoraIso));
          } catch (e) {}
          if (texto && !dias.includes(texto)) dias.push(texto);
        });
      const n = dias.length;
      nodos.push(elemento("p", "inicio-tarjeta-fuerte", `${n} ${n === 1 ? "clase" : "clases"} en ${mes}`));
      if (n) {
        const chips = elemento("div", "inicio-chips inicio-fechas");
        dias.forEach((texto) => chips.appendChild(elemento("span", "inicio-fecha", texto)));
        nodos.push(chips);
      } else {
        nodos.push(elemento("p", "inicio-tarjeta-texto suave", "Todavía no hay ingresos registrados este mes."));
      }
    }
    if (racha === undefined) {
      nodos.push(elemento("p", "inicio-tarjeta-texto suave", "🔥 Racha: cargando…"));
    } else if (!racha || racha.racha === null || racha.racha === undefined) {
      nodos.push(elemento("p", "inicio-tarjeta-texto suave", "🔥 No pudimos leer la racha."));
    } else {
      const r = racha.racha;
      nodos.push(elemento("p", "inicio-racha", r > 0 ? `🔥 Racha: ${r} ${r === 1 ? "semana seguida" : "semanas seguidas"}` : "🔥 Racha: ¡empiézala esta semana!"));
    }
    llenar(t, ...nodos);
  }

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
    const t = tarjeta("avisoAcademia", "📢", "Aviso de la academia", () => abrirDesdeInicio(botonDestino));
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

  // --- Último reconocimiento ---
  function tarjetaReconocimientos(consulta, alumnaId) {
    const t = tarjeta("reconocimientos", "💗", "Reconocimientos", () => abrirDesdeInicio("btnMisReconocimientos"));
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
        // Con el panel cerrado (p. ej. el botón lo «toca» la tarjeta del show
        // del Inicio) no hay nada que cerrar: el toque sigue directo. Antes se
        // detenía y se volvía a tocar en el mismo instante, y el navegador
        // ignora un click() repetido sobre el mismo botón mientras todavía
        // procesa el primero: no pasaba nada (falla del 2026-12-22).
        if (!masAbierto || !b || b.dataset.irTab || b === dejarPasar) return;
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

  // Teclado abierto (2026-12-22, solo diseño): mientras se escribe en un campo
  // se marca el body con «escribiendo» y el CSS esconde la barra de abajo en el
  // celular, para que no tape el campo. Casillas, archivos y botones no cuentan.
  const ES_CAMPO_DE_TEXTO = (e) =>
    e && (e.tagName === "TEXTAREA" || e.tagName === "SELECT" || (e.tagName === "INPUT" && !["checkbox", "radio", "file", "button", "submit", "range", "color"].includes(e.type)));
  document.addEventListener("focusin", (ev) => {
    if (ES_CAMPO_DE_TEXTO(ev.target)) document.body.classList.add("escribiendo");
  });
  document.addEventListener("focusout", () => {
    // Si pasa de un campo a otro, el siguiente focusin lo vuelve a marcar.
    setTimeout(() => {
      if (!ES_CAMPO_DE_TEXTO(document.activeElement)) document.body.classList.remove("escribiendo");
    }, 0);
  });

  window.PortalMenu = { alMostrarPantalla, irATab, abrirMas, cerrarMas };
})();
