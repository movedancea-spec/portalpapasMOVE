// ==========================================
// MOVE RECEPCIÓN — panel (Fase 0, 2026-11-27)
// Todo pasa por el Worker portalalumnas (acciones mr*): esta página nunca ve
// Airtable ni sus IDs de tabla. Qué secciones y campos existen lo manda el
// Worker al entrar (catálogo); una sección del menú que todavía no está en el
// catálogo se ve como «Llega en la Fase N». Nada de alert/confirm: todo va en
// la ventana propia (#modal).
// ==========================================
(function () {
  "use strict";

  // En localhost se habla con el Worker local (el servidor de revisión cambia
  // 8787 por su puerto); en cualquier otro dominio, con el de producción.
  const WORKER_URL = ["localhost", "127.0.0.1"].includes(location.hostname)
    ? "http://localhost:8787"
    : "https://portalalumnas.movedancea.workers.dev";
  const LLAVE_SESION = "mr_sesion";
  const SEGUNDOS_VIVO = 15;

  // Menú completo del plan. "modulo" = id en el catálogo del Worker; si el
  // catálogo todavía no lo trae, la sección dice en qué fase llega.
  const MENU = [
    { id: "inicio", icono: "🏠", nombre: "Inicio", ruta: "#inicio", rapido: true },
    { grupo: "ALUMNAS" },
    { id: "alumnas", icono: "👧", nombre: "Alumnas", modulo: "alumnas", fase: 1, rapido: true },
    { id: "asistencia", icono: "✅", nombre: "Asistencia", modulo: "asistencia", fase: 4 },
    { id: "pruebas", icono: "🩰", nombre: "Clases de prueba", modulo: "pruebas", fase: 5 },
    { id: "prospectos", icono: "📇", nombre: "Prospectos", modulo: "prospectos", fase: 5 },
    { grupo: "DINERO" },
    { id: "mensualidades", icono: "💳", nombre: "Mensualidades", modulo: "pagos", fase: 1, rapido: true },
    { id: "especiales", icono: "🧾", nombre: "Pagos especiales y abonos", modulo: "pagosEspeciales", fase: 3 },
    { id: "ebi", icono: "🔗", nombre: "Pagos EBI Link", modulo: "ebiLink", fase: 3 },
    { id: "ingresos", icono: "💵", nombre: "Ingresos diarios", modulo: "ingresos", fase: 2, rapido: true },
    { id: "cortes", icono: "🏧", nombre: "Cortes POS", modulo: "cortesPos", fase: 2 },
    { grupo: "UNIFORMES" },
    { id: "ventaUniformes", icono: "👕", nombre: "Venta de uniformes", modulo: "ventaUniformes", fase: 6 },
    { id: "inventario", icono: "📦", nombre: "Inventario", modulo: "inventario", fase: 6 },
    { grupo: "MÁS" },
    { id: "historial", icono: "🕘", nombre: "Historial de cambios", modulo: "historial", fase: 0 },
    { id: "ajustesInicio", icono: "⚙️", nombre: "Ordenar el inicio", ruta: "#ajustes-inicio" },
    { id: "personas", icono: "👤", nombre: "Personas (Dirección)", ruta: "#personas" },
    // Lo que todavía vive en la Recepción de siempre (se irá pasando aquí).
    { id: "recepcionVieja", icono: "🗂️", nombre: "Recepción de siempre ↗", externo: "../recepcion.html" },
  ];
  // A qué sección lleva cada tarjeta del inicio.
  const DESTINO_TARJETA = {
    asistencias: "asistencia", mensualidades: "mensualidades", ingresos: "ingresos", porRevisar: "mensualidades",
    pruebas: "pruebas", prospectos: "prospectos", cumpleanos: "alumnas", uniformes: "inventario", cortePos: "cortes",
    pagosLink: "mensualidades", mensajesMaestras: "recepcionVieja",
  };

  const $ = (id) => document.getElementById(id);
  const crear = (tag, clase, texto) => {
    const n = document.createElement(tag);
    if (clase) n.className = clase;
    if (texto !== undefined && texto !== null) n.textContent = texto;
    return n;
  };

  let sesion = null; // { token, vence, usuario, inicio, tarjetas, modulos }
  let modulos = new Map();
  let versiones = null;
  let vistaActual = { tipo: "", modulo: "", editando: false };

  // ---------- Almacenamiento (solo conveniencia; nunca la fuente) ----------
  const guardarSesionLocal = (s) => {
    try {
      if (s) localStorage.setItem(LLAVE_SESION, JSON.stringify({ token: s.token, vence: s.vence }));
      else localStorage.removeItem(LLAVE_SESION);
    } catch (e) {
      /* sin almacenamiento: se entra cada vez */
    }
  };
  const leerSesionLocal = () => {
    try {
      const s = JSON.parse(localStorage.getItem(LLAVE_SESION) || "null");
      return s && s.token && s.vence > Date.now() ? s : null;
    } catch (e) {
      return null;
    }
  };
  const adminGuardado = () => {
    try {
      return JSON.parse(sessionStorage.getItem("mr_admin") || "null");
    } catch (e) {
      return null;
    }
  };

  // ---------- Worker ----------
  async function api(accion, datos = {}, { conSesion = true } = {}) {
    const cuerpo = { accion, ...datos };
    if (conSesion && sesion) cuerpo.token = sesion.token;
    let res;
    try {
      res = await fetch(WORKER_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
    } catch (e) {
      throw Object.assign(new Error("Sin conexión. Revisa el internet e intenta de nuevo."), { datos: {} });
    }
    const d = await res.json().catch(() => ({}));
    if (d.sesion === false && conSesion) {
      salir("Tu sesión terminó. Vuelve a entrar con tu PIN.");
      throw Object.assign(new Error(d.error || "Sesión terminada."), { datos: d });
    }
    if (!res.ok || !d.success) throw Object.assign(new Error(d.error || "Algo falló. Intenta de nuevo."), { datos: d, status: res.status });
    return d;
  }

  // ---------- Avisos y ventana ----------
  let toastTimer = null;
  function avisar(texto) {
    const t = $("toast");
    t.textContent = texto;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.hidden = true), 3500);
  }

  // Ventana propia: devuelve una promesa con true/false (o los valores).
  function ventana({ titulo, cuerpo, aceptar = "Aceptar", cancelar = "Cancelar", peligro = false, alAceptar }) {
    return new Promise((resolve) => {
      $("modalTitulo").textContent = titulo;
      const c = $("modalCuerpo");
      c.innerHTML = "";
      if (typeof cuerpo === "string") c.appendChild(crear("p", "", cuerpo));
      else if (cuerpo) c.appendChild(cuerpo);
      $("modalAceptar").textContent = aceptar;
      $("modalAceptar").className = "btn " + (peligro ? "btn-peligro" : "btn-rosa");
      $("modalCancelar").textContent = cancelar;
      $("modal").hidden = false;
      const cerrar = (v) => {
        $("modal").hidden = true;
        $("modalAceptar").onclick = $("modalCancelar").onclick = null;
        resolve(v);
      };
      $("modalCancelar").onclick = () => cerrar(false);
      $("modalAceptar").onclick = async () => {
        if (!alAceptar) return cerrar(true);
        $("modalAceptar").disabled = true;
        try {
          const r = await alAceptar();
          if (r !== false) cerrar(r === undefined ? true : r);
        } finally {
          $("modalAceptar").disabled = false;
        }
      };
      const primero = c.querySelector("input,textarea,select");
      if (primero) setTimeout(() => primero.focus(), 30);
    });
  }

  function pedirClaveDireccion(motivo) {
    const caja = crear("div");
    caja.appendChild(crear("p", "ayuda", motivo));
    const input = crear("input", "campo");
    input.type = "password";
    input.autocomplete = "off";
    input.placeholder = "Clave de Dirección";
    caja.appendChild(input);
    input.addEventListener("keydown", (e) => e.key === "Enter" && $("modalAceptar").click());
    return ventana({ titulo: "🔐 Clave de Dirección", cuerpo: caja, aceptar: "Seguir", alAceptar: () => input.value.trim() || false });
  }

  // ---------- Formato de valores ----------
  const FECHA_GT = new Intl.DateTimeFormat("es-GT", { timeZone: "America/Guatemala", day: "numeric", month: "short", year: "numeric" });
  const FECHA_HORA_GT = new Intl.DateTimeFormat("es-GT", { timeZone: "America/Guatemala", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
  function formatear(campo, v) {
    if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) return "—";
    switch (campo.tipo) {
      case "fecha": {
        const [a, m, d] = String(v).split("-").map(Number);
        return a ? FECHA_GT.format(new Date(Date.UTC(a, m - 1, d, 12))) : String(v);
      }
      case "fechaHora":
        return FECHA_HORA_GT.format(new Date(v));
      case "moneda":
        return "Q" + Number(v).toLocaleString("es-GT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      case "casilla":
        return v === true ? "Sí" : "No";
      case "opcion":
        return typeof v === "object" ? v.name || "" : String(v);
      case "opciones":
        return (Array.isArray(v) ? v : [v]).map((x) => (typeof x === "object" ? x.name : x)).join(", ");
      case "vinculo":
        return (Array.isArray(v) ? v.length : 1) + " vinculado(s)";
      case "adjuntos":
        return (Array.isArray(v) ? v.length : 0) + " archivo(s)";
      default:
        return String(v);
    }
  }
  const valorEditable = (campo, v) => {
    if (v === null || v === undefined) return campo.tipo === "casilla" ? false : campo.tipo === "opciones" || campo.tipo === "vinculo" ? [] : "";
    if (campo.tipo === "opcion") return typeof v === "object" ? v.name || "" : v;
    if (campo.tipo === "opciones") return (Array.isArray(v) ? v : []).map((x) => (typeof x === "object" ? x.name : x));
    return v;
  };

  // ---------- Entrar ----------
  let claveEntrada = "";
  let personaElegida = null;
  let pinTecleado = "";

  function mostrarEntrar(mensaje) {
    $("app").hidden = true;
    $("pantallaEntrar").hidden = false;
    $("entrarPasoClave").hidden = false;
    $("entrarPasoPersona").hidden = true;
    $("entrarPasoPin").hidden = true;
    $("entrarClave").value = "";
    claveEntrada = "";
    mensajeEntrar(mensaje || "", mensaje ? "error" : "");
    setTimeout(() => $("entrarClave").focus(), 50);
  }
  function mensajeEntrar(t, tipo) {
    $("entrarMensaje").textContent = t;
    $("entrarMensaje").className = "mensaje" + (tipo ? " " + tipo : "");
  }

  async function seguirConClave() {
    const clave = $("entrarClave").value.trim();
    if (!clave) return mensajeEntrar("Escribe la Clave de Recepción.", "error");
    $("entrarSeguir").disabled = true;
    try {
      const r = await api("mrUsuariosEntrada", { clave }, { conSesion: false });
      claveEntrada = clave;
      const lista = $("entrarPersonas");
      lista.innerHTML = "";
      r.usuarios.forEach((u) => {
        const b = crear("button", "persona", u.nombre);
        b.type = "button";
        b.addEventListener("click", () => elegirPersona(u));
        lista.appendChild(b);
      });
      $("entrarSinPersonas").hidden = r.usuarios.length > 0;
      $("entrarPasoClave").hidden = true;
      $("entrarPasoPersona").hidden = false;
      mensajeEntrar("");
    } catch (e) {
      mensajeEntrar(e.message, "error");
    } finally {
      $("entrarSeguir").disabled = false;
    }
  }

  function elegirPersona(u) {
    personaElegida = u;
    pinTecleado = "";
    $("entrarNombre").textContent = u.nombre;
    $("entrarPasoPersona").hidden = true;
    $("entrarPasoPin").hidden = false;
    pintarPin();
    mensajeEntrar("");
  }

  function pintarPin() {
    const p = $("entrarPuntos");
    p.innerHTML = "";
    for (let i = 0; i < pinTecleado.length; i++) p.appendChild(crear("i"));
  }

  async function teclaPin(t) {
    if (t === "⌫") pinTecleado = pinTecleado.slice(0, -1);
    else if (t === "OK") return enviarPin();
    else if (pinTecleado.length < 6) pinTecleado += t;
    pintarPin();
  }

  async function enviarPin() {
    if (pinTecleado.length < 4) return mensajeEntrar("El PIN es de 4 a 6 números.", "error");
    mensajeEntrar("Entrando…");
    try {
      const r = await api("mrEntrar", { clave: claveEntrada, usuarioId: personaElegida.id, pin: pinTecleado }, { conSesion: false });
      claveEntrada = "";
      pinTecleado = "";
      iniciarApp(r);
    } catch (e) {
      pinTecleado = "";
      pintarPin();
      mensajeEntrar(e.message, "error");
    }
  }

  function armarTeclado() {
    const t = $("entrarTeclado");
    ["1", "2", "3", "4", "5", "6", "7", "8", "9", "⌫", "0", "OK"].forEach((k) => {
      const b = crear("button", "", k);
      b.type = "button";
      if (k === "OK") b.setAttribute("aria-label", "Entrar");
      if (k === "⌫") b.setAttribute("aria-label", "Borrar");
      b.addEventListener("click", () => teclaPin(k));
      t.appendChild(b);
    });
    document.addEventListener("keydown", (e) => {
      if ($("entrarPasoPin").hidden || $("pantallaEntrar").hidden) return;
      if (/^\d$/.test(e.key)) teclaPin(e.key);
      else if (e.key === "Backspace") teclaPin("⌫");
      else if (e.key === "Enter") teclaPin("OK");
    });
  }

  function salir(mensaje) {
    sesion = null;
    guardarSesionLocal(null);
    detenerVivo();
    mostrarEntrar(mensaje);
  }

  // ---------- App ----------
  function iniciarApp(datos) {
    sesion = { ...(sesion || {}), ...datos };
    if (datos.token) guardarSesionLocal(sesion);
    modulos = new Map((sesion.modulos || []).map((m) => [m.id, m]));
    $("nombreUsuario").textContent = sesion.usuario.nombre;
    $("pantallaEntrar").hidden = true;
    $("app").hidden = false;
    pintarMenu();
    if (!location.hash) location.hash = "#inicio";
    else enrutar();
    iniciarVivo();
  }

  function rutaDe(item) {
    if (item.ruta) return item.ruta;
    if (item.externo) return item.externo;
    return modulos.has(item.modulo) ? `#m/${item.modulo}` : `#pronto/${item.id}`;
  }

  function pintarMenu() {
    const menu = $("menu");
    menu.innerHTML = "";
    const inferior = $("inferior");
    inferior.innerHTML = "";
    MENU.forEach((item) => {
      if (item.grupo) return menu.appendChild(crear("div", "grupo", item.grupo));
      const a = crear("a");
      a.href = rutaDe(item);
      a.dataset.id = item.id;
      if (item.externo) {
        a.target = "_blank";
        a.rel = "noopener";
      }
      a.appendChild(crear("span", "ico", item.icono));
      a.appendChild(crear("span", "", item.nombre));
      if (item.modulo && !modulos.has(item.modulo)) a.appendChild(crear("span", "pronto", `Fase ${item.fase}`));
      a.addEventListener("click", cerrarMenuMovil);
      menu.appendChild(a);
      if (item.rapido) {
        const r = crear("a");
        r.href = rutaDe(item);
        r.dataset.id = item.id;
        r.appendChild(crear("span", "ico", item.icono));
        r.appendChild(crear("span", "", item.nombre === "Mensualidades" ? "Pagos" : item.nombre === "Ingresos diarios" ? "Ingresos" : item.nombre));
        inferior.appendChild(r);
      }
    });
    const mas = crear("button");
    mas.type = "button";
    mas.appendChild(crear("span", "ico", "☰"));
    mas.appendChild(crear("span", "", "Más"));
    mas.addEventListener("click", abrirMenuMovil);
    inferior.appendChild(mas);
  }

  function marcarMenu(id) {
    document.querySelectorAll("#menu a, #inferior a").forEach((a) => a.classList.toggle("activo", a.dataset.id === id));
  }
  function abrirMenuMovil() {
    $("lateral").classList.add("abierto");
    $("velo").hidden = false;
  }
  function cerrarMenuMovil() {
    $("lateral").classList.remove("abierto");
    $("velo").hidden = true;
  }

  // ---------- Rutas ----------
  function enrutar() {
    if (!sesion) return;
    $("avisoNuevo").hidden = true;
    const partes = (location.hash || "#inicio").slice(1).split("/");
    const vista = $("vista");
    vista.innerHTML = "";
    window.scrollTo({ top: 0 });
    vistaActual = { tipo: partes[0], modulo: partes[1] || "", editando: false };
    if (partes[0] === "inicio") return verInicio(vista);
    if (partes[0] === "ajustes-inicio") return verOrdenarInicio(vista);
    if (partes[0] === "personas") return verPersonas(vista);
    if (partes[0] === "alumna") return verAlumnaPronto(vista, partes[1]);
    if (partes[0] === "m" && modulos.has(partes[1])) {
      const item = MENU.find((i) => i.modulo === partes[1]);
      marcarMenu(item ? item.id : "");
      return partes[2] ? verFicha(vista, modulos.get(partes[1]), partes[2]) : verLista(vista, modulos.get(partes[1]));
    }
    const item = MENU.find((i) => i.id === partes[1]) || MENU.find((i) => i.modulo === partes[1]);
    return verPronto(vista, item);
  }

  function encabezado(vista, titulo, sub, volver) {
    const fila = crear("div", "titulo-fila");
    const t = crear("div");
    if (volver) {
      const a = crear("a", "volver", "← " + volver.texto);
      a.href = volver.ruta;
      t.appendChild(a);
    }
    t.appendChild(crear("h1", "", titulo));
    if (sub) t.appendChild(crear("p", "sub", sub));
    fila.appendChild(t);
    vista.appendChild(fila);
    return fila;
  }

  function verPronto(vista, item) {
    marcarMenu(item ? item.id : "");
    encabezado(vista, item ? `${item.icono} ${item.nombre}` : "Sección", "", { texto: "Inicio", ruta: "#inicio" });
    const v = crear("div", "vacio");
    v.appendChild(crear("p", "", item && item.fase ? `Esta sección llega en la Fase ${item.fase} del panel.` : "Esta sección todavía no está lista."));
    v.appendChild(crear("p", "ayuda", "Mientras tanto se sigue usando la Recepción de siempre o Airtable."));
    vista.appendChild(v);
  }

  function verAlumnaPronto(vista, id) {
    marcarMenu("alumnas");
    encabezado(vista, "👧 Ficha de alumna", "", { texto: "Inicio", ruta: "#inicio" });
    const v = crear("div", "vacio");
    v.appendChild(crear("p", "", "La ficha de alumna (con sus pagos, abonos, asistencias y uniformes) llega en la Fase 1."));
    vista.appendChild(v);
  }

  // ---------- Inicio ----------
  async function verInicio(vista) {
    marcarMenu("inicio");
    const hora = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Guatemala", hour: "numeric", hourCycle: "h23" }).format(new Date()));
    const saludo = hora < 12 ? "¡Buenos días" : hora < 19 ? "¡Buenas tardes" : "¡Buenas noches";
    const hoy = new Intl.DateTimeFormat("es-GT", { timeZone: "America/Guatemala", weekday: "long", day: "numeric", month: "long" }).format(new Date());
    encabezado(vista, `${saludo}, ${sesion.usuario.nombre}! 👋`, hoy.charAt(0).toUpperCase() + hoy.slice(1));
    const grid = crear("div", "tarjetas");
    vista.appendChild(grid);
    const pie = crear("div", "pie-inicio");
    pie.appendChild(crear("span", "sub", "Tú eliges qué tarjetas ves y en qué orden."));
    const ord = crear("a", "btn btn-borde", "⚙️ Ordenar tarjetas");
    ord.href = "#ajustes-inicio";
    pie.appendChild(ord);
    vista.appendChild(pie);

    const visibles = (sesion.inicio || []).filter((t) => t.visible);
    const porId = new Map((sesion.tarjetas || []).map((t) => [t.id, t]));
    const nodos = new Map();
    visibles.forEach(({ id }) => {
      const def = porId.get(id);
      if (!def) return;
      const destino = MENU.find((i) => i.id === DESTINO_TARJETA[id]);
      const a = crear("a", "tarjeta" + (def.fase > 0 ? " pronto" : ""));
      a.href = destino ? rutaDe(destino) : "#inicio";
      if (destino && destino.externo) {
        a.target = "_blank";
        a.rel = "noopener";
      }
      a.appendChild(crear("span", "t-tit", `${def.icono} ${def.titulo}`));
      if (def.fase > 0) {
        a.appendChild(crear("span", "t-num", `Llega en la Fase ${def.fase}`));
      } else {
        a.appendChild(crear("span", "t-num", "…"));
      }
      grid.appendChild(a);
      nodos.set(id, a);
    });
    if (!nodos.size) grid.appendChild(crear("div", "vacio", "No hay tarjetas visibles. Tócale a «Ordenar tarjetas»."));
    try {
      const d = await api("mrInicioDatos");
      if (vistaActual.tipo !== "inicio") return;
      pintarTarjetaAsistencias(nodos.get("asistencias"), d.asistencias);
      pintarTarjetaCumpleanos(nodos.get("cumpleanos"), d.cumpleanos);
    } catch (e) {
      nodos.forEach((n, id) => {
        if ((porId.get(id) || {}).fase === 0) n.querySelector(".t-num").textContent = "No disponible";
      });
    }
  }

  function reemplazarCuerpo(a, partes) {
    if (!a) return;
    const tit = a.querySelector(".t-tit");
    a.innerHTML = "";
    a.appendChild(tit);
    partes.forEach((p) => a.appendChild(p));
  }

  function pintarTarjetaAsistencias(a, d) {
    if (!a) return;
    if (!d) return reemplazarCuerpo(a, [crear("span", "t-num", "—"), crear("span", "t-det", "No se pudo leer la asistencia.")]);
    a.classList.add("t-ok");
    const barra = crear("div", "barra-prog");
    const i = crear("i");
    i.style.width = Math.min(100, d.activas ? Math.round((d.hoy / d.activas) * 100) : 0) + "%";
    barra.appendChild(i);
    reemplazarCuerpo(a, [crear("span", "t-num", String(d.hoy)), crear("span", "t-det", `de ${d.activas} alumnas activas marcaron hoy`), barra, crear("span", "t-ir", "Ver asistencia →")]);
  }

  function pintarTarjetaCumpleanos(a, d) {
    if (!a) return;
    const num = crear("span", "t-num", String(d.hoy.length));
    num.appendChild(crear("small", "", " hoy"));
    num.lastChild.style.cssText = "font-size:14px;color:#888;font-weight:600";
    const lista = crear("div", "mini-lista");
    const dias = ["hoy", "mañana", "en 2 días", "en 3 días", "en 4 días", "en 5 días", "en 6 días"];
    d.semana.slice(0, 4).forEach((c) => {
      const s = crear("span");
      s.appendChild(document.createTextNode(c.nombre));
      s.appendChild(crear("em", "", c.enDias === 0 && c.cumple ? `${c.cumple} años` : dias[c.enDias]));
      lista.appendChild(s);
    });
    if (d.semana.length > 4) lista.appendChild(crear("span", "", `y ${d.semana.length - 4} más esta semana`));
    if (!d.semana.length) lista.appendChild(crear("span", "", "Nadie cumple esta semana."));
    reemplazarCuerpo(a, [num, lista]);
  }

  // ---------- Ordenar el inicio ----------
  function verOrdenarInicio(vista) {
    marcarMenu("ajustesInicio");
    encabezado(vista, "⚙️ Ordenar el inicio", "Sube o baja las tarjetas y elige cuáles ves. Se guarda para ti.", { texto: "Inicio", ruta: "#inicio" });
    let orden = (sesion.inicio || []).map((t) => ({ ...t }));
    const porId = new Map((sesion.tarjetas || []).map((t) => [t.id, t]));
    const lista = crear("div", "orden-lista");
    const pintar = () => {
      lista.innerHTML = "";
      orden.forEach((t, i) => {
        const def = porId.get(t.id);
        const f = crear("div", "orden-fila");
        const chk = crear("input");
        chk.type = "checkbox";
        chk.checked = t.visible;
        chk.setAttribute("aria-label", "Ver " + def.titulo);
        chk.addEventListener("change", () => (t.visible = chk.checked));
        f.appendChild(chk);
        f.appendChild(crear("span", "", `${def.icono} ${def.titulo}${def.fase > 0 ? ` (Fase ${def.fase})` : ""}`));
        const sube = crear("button", "", "↑");
        sube.type = "button";
        sube.disabled = i === 0;
        sube.setAttribute("aria-label", "Subir");
        sube.addEventListener("click", () => {
          [orden[i - 1], orden[i]] = [orden[i], orden[i - 1]];
          pintar();
        });
        const baja = crear("button", "", "↓");
        baja.type = "button";
        baja.disabled = i === orden.length - 1;
        baja.setAttribute("aria-label", "Bajar");
        baja.addEventListener("click", () => {
          [orden[i + 1], orden[i]] = [orden[i], orden[i + 1]];
          pintar();
        });
        f.appendChild(sube);
        f.appendChild(baja);
        lista.appendChild(f);
      });
    };
    pintar();
    vista.appendChild(lista);
    const guardar = crear("button", "btn btn-rosa", "Guardar");
    guardar.type = "button";
    guardar.style.marginTop = "14px";
    guardar.addEventListener("click", async () => {
      guardar.disabled = true;
      try {
        const r = await api("mrInicioGuardar", { inicio: orden });
        sesion.inicio = r.inicio;
        avisar("✅ Inicio guardado.");
        location.hash = "#inicio";
      } catch (e) {
        avisar(e.message);
      } finally {
        guardar.disabled = false;
      }
    });
    vista.appendChild(guardar);
  }

  // ---------- Listas ----------
  async function verLista(vista, m) {
    encabezado(vista, `${m.icono} ${m.nombre}`, "");
    const filtros = crear("div", "filtros");
    const buscar = crear("input", "campo");
    buscar.type = "search";
    buscar.placeholder = "Buscar…";
    filtros.appendChild(buscar);
    vista.appendChild(filtros);
    const columnas = m.campos.filter((c) => c.enLista);
    const tabla = crear("table");
    const thead = crear("thead");
    const trh = crear("tr");
    columnas.forEach((c) => trh.appendChild(crear("th", "", c.etiqueta)));
    thead.appendChild(trh);
    tabla.appendChild(thead);
    const tbody = crear("tbody");
    tabla.appendChild(tbody);
    const movil = crear("div", "lista-movil");
    const estado = crear("p", "sub", "Cargando…");
    const mas = crear("div", "mas");
    vista.appendChild(tabla);
    vista.appendChild(movil);
    vista.appendChild(estado);
    vista.appendChild(mas);
    let cursor = "";
    let pedido = 0;

    const cargar = async (desdeCero) => {
      const n = ++pedido;
      if (desdeCero) cursor = "";
      estado.textContent = "Cargando…";
      try {
        const r = await api("mrLista", { modulo: m.id, buscar: buscar.value.trim(), cursor });
        if (n !== pedido) return;
        if (desdeCero) {
          tbody.innerHTML = "";
          movil.innerHTML = "";
        }
        r.registros.forEach((reg) => {
          const ir = () => (location.hash = `#m/${m.id}/${reg.id}`);
          const tr = crear("tr");
          columnas.forEach((c) => tr.appendChild(crear("td", "", formatear(c, reg.campos[c.campo]))));
          tr.addEventListener("click", ir);
          tbody.appendChild(tr);
          const fm = crear("button", "fila-movil");
          fm.type = "button";
          fm.appendChild(crear("b", "", formatear(columnas[0] || {}, reg.campos[(columnas[0] || {}).campo])));
          fm.appendChild(crear("small", "", columnas.slice(1).map((c) => formatear(c, reg.campos[c.campo])).filter((x) => x !== "—").join(" · ")));
          fm.addEventListener("click", ir);
          movil.appendChild(fm);
        });
        cursor = r.cursor;
        estado.textContent = tbody.children.length ? "" : "No hay nada con esa búsqueda.";
        mas.innerHTML = "";
        if (cursor) {
          const b = crear("button", "btn btn-borde", "Cargar más");
          b.type = "button";
          b.addEventListener("click", () => cargar(false));
          mas.appendChild(b);
        }
      } catch (e) {
        if (n === pedido) estado.textContent = e.message;
      }
    };
    let t = null;
    buscar.addEventListener("input", () => {
      clearTimeout(t);
      t = setTimeout(() => cargar(true), 350);
    });
    vistaActual.recargar = () => cargar(true);
    await cargar(true);
  }

  // ---------- Ficha ----------
  async function verFicha(vista, m, id) {
    const fila = encabezado(vista, `${m.icono} ${m.nombre}`, "", { texto: m.nombre, ruta: `#m/${m.id}` });
    const caja = crear("div", "ficha");
    caja.appendChild(crear("p", "sub", "Cargando…"));
    vista.appendChild(caja);
    let registro;
    try {
      registro = (await api("mrRegistro", { modulo: m.id, id })).registro;
    } catch (e) {
      caja.innerHTML = "";
      caja.appendChild(crear("p", "mensaje error", e.message));
      return;
    }
    const pintarLectura = () => {
      vistaActual.editando = false;
      caja.innerHTML = "";
      fila.querySelector("h1").textContent = formatear(m.campos.find((c) => c.campo === m.titulo) || {}, registro.campos[m.titulo]);
      m.campos.forEach((c) => {
        const d = crear("div", "ficha-campo");
        const et = crear("span", "etiqueta", c.etiqueta);
        if (c.editar === "no") et.appendChild(crear("span", "candado", "  🔒 solo lectura"));
        if (c.editar === "direccion") et.appendChild(crear("span", "candado", "  🔐 con Clave de Dirección"));
        d.appendChild(et);
        d.appendChild(crear("span", "valor", formatear(c, registro.campos[c.campo])));
        caja.appendChild(d);
      });
      const botones = crear("div", "ficha-botones");
      if (m.campos.some((c) => c.editar !== "no" && c.tipo !== "vinculo" && c.tipo !== "adjuntos")) {
        const e = crear("button", "btn btn-borde", "✏️ Editar");
        e.type = "button";
        e.addEventListener("click", pintarEdicion);
        botones.appendChild(e);
      }
      if (m.borrar) {
        const b = crear("button", "btn btn-peligro", "🗑 Borrar");
        b.type = "button";
        b.addEventListener("click", borrar);
        botones.appendChild(b);
      }
      if (botones.children.length) caja.appendChild(botones);
    };

    const pintarEdicion = () => {
      vistaActual.editando = true;
      caja.innerHTML = "";
      const entradas = new Map();
      m.campos.forEach((c) => {
        const d = crear("div", "ficha-campo");
        d.appendChild(crear("label", "etiqueta", c.etiqueta + (c.editar === "direccion" ? " 🔐" : "")));
        const original = valorEditable(c, registro.campos[c.campo]);
        if (c.editar === "no" || c.tipo === "vinculo" || c.tipo === "adjuntos") {
          d.appendChild(crear("span", "valor", formatear(c, registro.campos[c.campo])));
        } else {
          let el;
          if (c.tipo === "textoLargo") el = crear("textarea", "campo");
          else if (c.tipo === "opcion") {
            el = crear("select", "campo");
            ["", ...(c.opciones || [])].forEach((o) => {
              const op = crear("option", "", o || "—");
              op.value = o;
              el.appendChild(op);
            });
          } else if (c.tipo === "casilla") {
            el = crear("input");
            el.type = "checkbox";
          } else {
            el = crear("input", "campo");
            el.type = { numero: "number", moneda: "number", fecha: "date", correo: "email", telefono: "tel", url: "url", fechaHora: "datetime-local" }[c.tipo] || "text";
            if (c.tipo === "moneda") el.step = "0.01";
          }
          if (c.tipo === "casilla") el.checked = original === true;
          else if (c.tipo === "opciones") el.value = original.join(", ");
          else if (c.tipo === "fechaHora" && original) el.value = new Date(original).toISOString().slice(0, 16);
          else el.value = original;
          entradas.set(c.campo, { c, el, original });
          d.appendChild(el);
        }
        caja.appendChild(d);
      });
      const msg = crear("p", "mensaje");
      const botones = crear("div", "ficha-botones");
      const g = crear("button", "btn btn-rosa", "Guardar");
      g.type = "button";
      const x = crear("button", "btn btn-borde", "Cancelar");
      x.type = "button";
      x.addEventListener("click", pintarLectura);
      botones.appendChild(g);
      botones.appendChild(x);
      caja.appendChild(msg);
      caja.appendChild(botones);
      g.addEventListener("click", async () => {
        const cambios = {};
        const antes = {};
        let pideDireccion = false;
        entradas.forEach(({ c, el, original }, campo) => {
          let v = c.tipo === "casilla" ? el.checked : el.value;
          if (c.tipo === "opciones") v = el.value.split(",").map((s) => s.trim()).filter(Boolean);
          if (c.tipo === "fechaHora" && v) v = new Date(v).toISOString();
          if (JSON.stringify(v) === JSON.stringify(original)) return;
          cambios[campo] = v;
          antes[campo] = registro.campos[campo] ?? "";
          if (c.editar === "direccion") pideDireccion = true;
        });
        if (!Object.keys(cambios).length) return pintarLectura();
        let claveDireccion;
        if (pideDireccion) {
          claveDireccion = await pedirClaveDireccion("Algunos de estos cambios piden la Clave de Dirección.");
          if (!claveDireccion) return;
        }
        g.disabled = true;
        msg.textContent = "Guardando…";
        try {
          const r = await api("mrGuardar", { modulo: m.id, id: registro.id, cambios, antes, claveDireccion });
          registro = r.registro;
          avisar("✅ Guardado.");
          pintarLectura();
        } catch (e) {
          msg.textContent = e.message;
          msg.className = "mensaje error";
          if (e.datos && e.datos.registro) registro = e.datos.registro;
        } finally {
          g.disabled = false;
        }
      });
    };

    const borrar = async () => {
      const claveDireccion = await pedirClaveDireccion("Borrar no se puede deshacer. Escribe la Clave de Dirección para confirmar.");
      if (!claveDireccion) return;
      try {
        await api("mrBorrar", { modulo: m.id, id: registro.id, claveDireccion });
        avisar("🗑 Borrado.");
        location.hash = `#m/${m.id}`;
      } catch (e) {
        avisar(e.message);
      }
    };
    vistaActual.recargar = async () => {
      if (vistaActual.editando) return ($("avisoNuevo").hidden = false);
      registro = (await api("mrRegistro", { modulo: m.id, id })).registro;
      pintarLectura();
    };
    pintarLectura();
  }

  // ---------- Personas (Clave de Dirección) ----------
  async function verPersonas(vista) {
    marcarMenu("personas");
    encabezado(vista, "👤 Personas", "Quién entra al panel y con qué PIN. Solo con la Clave de Dirección.", sesion ? { texto: "Inicio", ruta: "#inicio" } : null);
    const cont = crear("div");
    vista.appendChild(cont);
    let admin = adminGuardado();
    if (!admin) {
      const caja = crear("div");
      const c1 = crear("input", "campo");
      c1.type = "password";
      c1.placeholder = "Clave de Recepción";
      const c2 = crear("input", "campo");
      c2.type = "password";
      c2.placeholder = "Clave de Dirección";
      c2.style.marginTop = "8px";
      caja.appendChild(c1);
      caja.appendChild(c2);
      admin = await ventana({
        titulo: "🔐 Personas",
        cuerpo: caja,
        aceptar: "Entrar",
        alAceptar: async () => {
          try {
            await api("mrUsuarios", { clave: c1.value.trim(), claveDireccion: c2.value.trim(), op: "listar" }, { conSesion: false });
            return { clave: c1.value.trim(), claveDireccion: c2.value.trim() };
          } catch (e) {
            avisar(e.message);
            return false;
          }
        },
      });
      if (!admin) return (location.hash = sesion ? "#inicio" : "");
      try {
        sessionStorage.setItem("mr_admin", JSON.stringify(admin));
      } catch (e) {
        /* sin almacenamiento: se pide otra vez */
      }
    }
    const pedir = (datos) => api("mrUsuarios", { ...admin, ...datos }, { conSesion: false });
    const pintar = (usuarios) => {
      cont.innerHTML = "";
      const lista = crear("div", "orden-lista personas-tabla");
      usuarios.forEach((u) => {
        const f = crear("div", "orden-fila");
        const s = crear("span", "", u.nombre);
        s.appendChild(crear("small", "", (u.activo ? "Activa" : "Desactivada") + (u.ultimoIngreso ? ` · entró ${FECHA_HORA_GT.format(new Date(u.ultimoIngreso))}` : " · nunca ha entrado")));
        f.appendChild(s);
        const pin = crear("button", "", "🔑");
        pin.type = "button";
        pin.title = "Cambiar PIN";
        pin.setAttribute("aria-label", "Cambiar PIN de " + u.nombre);
        pin.addEventListener("click", () => editar(u, true));
        const act = crear("button", "", u.activo ? "⏸" : "▶");
        act.type = "button";
        act.title = u.activo ? "Desactivar" : "Activar";
        act.setAttribute("aria-label", (u.activo ? "Desactivar a " : "Activar a ") + u.nombre);
        act.addEventListener("click", async () => {
          try {
            pintar((await pedir({ op: "guardar", id: u.id, nombre: u.nombre, activo: !u.activo })).usuarios);
          } catch (e) {
            avisar(e.message);
          }
        });
        f.appendChild(pin);
        f.appendChild(act);
        lista.appendChild(f);
      });
      if (!usuarios.length) lista.appendChild(crear("p", "sub", "Todavía no hay personas."));
      cont.appendChild(lista);
      const nueva = crear("button", "btn btn-rosa", "➕ Persona nueva");
      nueva.type = "button";
      nueva.style.marginTop = "14px";
      nueva.addEventListener("click", () => editar(null, true));
      cont.appendChild(nueva);
      const fuera = crear("button", "btn-enlace", "Cerrar Personas en esta pestaña");
      fuera.type = "button";
      fuera.style.marginLeft = "10px";
      fuera.addEventListener("click", () => {
        try {
          sessionStorage.removeItem("mr_admin");
        } catch (e) {
          /* nada */
        }
        location.hash = sesion ? "#inicio" : "";
        if (!sesion) mostrarEntrar();
      });
      cont.appendChild(fuera);
    };
    const editar = async (u, conPin) => {
      const caja = crear("div");
      const nombre = crear("input", "campo");
      nombre.placeholder = "Nombre";
      nombre.value = u ? u.nombre : "";
      nombre.maxLength = 40;
      const pin = crear("input", "campo");
      pin.placeholder = u ? "PIN nuevo (4 a 6 números)" : "PIN (4 a 6 números)";
      pin.inputMode = "numeric";
      pin.maxLength = 6;
      pin.style.marginTop = "8px";
      caja.appendChild(nombre);
      if (conPin) caja.appendChild(pin);
      caja.appendChild(crear("p", "ayuda", "El PIN no se guarda en texto: si se olvida, se pone uno nuevo aquí."));
      await ventana({
        titulo: u ? `Editar a ${u.nombre}` : "Persona nueva",
        cuerpo: caja,
        aceptar: "Guardar",
        alAceptar: async () => {
          try {
            const r = await pedir({ op: "guardar", id: u ? u.id : undefined, nombre: nombre.value, pin: pin.value || undefined, activo: u ? u.activo : true });
            pintar(r.usuarios);
            avisar("✅ Guardado.");
            return true;
          } catch (e) {
            avisar(e.message);
            return false;
          }
        },
      });
    };
    try {
      pintar((await pedir({ op: "listar" })).usuarios);
    } catch (e) {
      try {
        sessionStorage.removeItem("mr_admin");
      } catch (x) {
        /* nada */
      }
      cont.appendChild(crear("p", "mensaje error", e.message));
    }
  }

  // ---------- Buscador global ----------
  function armarBuscador() {
    const input = $("buscadorGlobal");
    const caja = $("resultadosGlobal");
    let t = null;
    let n = 0;
    const cerrar = () => (caja.hidden = true);
    input.addEventListener("input", () => {
      clearTimeout(t);
      const texto = input.value.trim();
      if (!texto) return cerrar();
      t = setTimeout(async () => {
        const mio = ++n;
        try {
          const r = await api("mrBuscarAlumnas", { texto });
          if (mio !== n) return;
          caja.innerHTML = "";
          if (!r.alumnas.length) caja.appendChild(crear("p", "", "No se encontró ninguna alumna."));
          r.alumnas.forEach((a) => {
            const b = crear("button");
            b.type = "button";
            b.appendChild(crear("span", "", a.nombre));
            b.appendChild(crear("small", "", [a.codigo ? `Código ${a.codigo}` : "", a.estado && a.estado !== "ACTIVA" ? a.estado : ""].filter(Boolean).join(" · ")));
            b.addEventListener("click", () => {
              cerrar();
              input.value = "";
              location.hash = `#alumna/${a.id}`;
            });
            caja.appendChild(b);
          });
          caja.hidden = false;
        } catch (e) {
          caja.innerHTML = "";
          caja.appendChild(crear("p", "", e.message));
          caja.hidden = false;
        }
      }, 250);
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") cerrar();
      if (e.key === "Enter") {
        const primero = caja.querySelector("button");
        if (primero) primero.click();
      }
    });
    document.addEventListener("click", (e) => {
      if (!e.target.closest(".buscador-global")) cerrar();
    });
  }

  // ---------- En vivo ----------
  let vivoTimer = null;
  async function revisarVivo() {
    if (!sesion || document.visibilityState !== "visible") return;
    try {
      const r = await fetch(`${WORKER_URL}/mr-version`, { cache: "no-store" });
      const d = await r.json();
      $("puntoVivo").classList.add("vivo");
      const nuevas = d.v || {};
      if (versiones) {
        const cambio = Object.keys(nuevas).filter((k) => nuevas[k] !== versiones[k]);
        if (cambio.length && vistaActual.tipo === "m" && cambio.includes(vistaActual.modulo) && vistaActual.recargar) {
          if (vistaActual.editando) $("avisoNuevo").hidden = false;
          else vistaActual.recargar();
        }
      }
      versiones = nuevas;
    } catch (e) {
      $("puntoVivo").classList.remove("vivo");
    }
  }
  function iniciarVivo() {
    detenerVivo();
    revisarVivo();
    vivoTimer = setInterval(revisarVivo, SEGUNDOS_VIVO * 1000);
  }
  function detenerVivo() {
    clearInterval(vivoTimer);
    vivoTimer = null;
    versiones = null;
  }

  // ---------- Arranque ----------
  $("entrarSeguir").addEventListener("click", seguirConClave);
  $("entrarClave").addEventListener("keydown", (e) => e.key === "Enter" && seguirConClave());
  $("entrarOtraPersona").addEventListener("click", () => {
    $("entrarPasoPin").hidden = true;
    $("entrarPasoPersona").hidden = false;
    mensajeEntrar("");
  });
  $("entrarPersonasAdmin").addEventListener("click", () => {
    $("pantallaEntrar").hidden = true;
    $("app").hidden = false;
    $("vista").innerHTML = "";
    verPersonas($("vista"));
  });
  $("btnSalir").addEventListener("click", () => salir(""));
  $("btnMenu").addEventListener("click", abrirMenuMovil);
  $("velo").addEventListener("click", cerrarMenuMovil);
  $("btnActualizarVista").addEventListener("click", () => {
    $("avisoNuevo").hidden = true;
    enrutar();
  });
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && revisarVivo());
  addEventListener("hashchange", enrutar);
  armarTeclado();
  armarBuscador();

  (async () => {
    const guardada = leerSesionLocal();
    if (!guardada) return mostrarEntrar();
    sesion = { token: guardada.token, vence: guardada.vence };
    try {
      iniciarApp(await api("mrSesion"));
    } catch (e) {
      if (!$("pantallaEntrar").hidden) return;
      mostrarEntrar(e.message);
    }
  })();
})();
