// ==========================================
// MOVE RECEPCIÓN — panel (Fase 0, 2026-11-27; Fase 1 ALUMNAS y PAGOS, 2026-11-28)
// Todo pasa por el Worker portalalumnas (acciones mr*): esta página nunca ve
// Airtable ni sus IDs de tabla. Qué secciones y campos existen lo manda el
// Worker al entrar (catálogo); una sección del menú que todavía no está en el
// catálogo se ve como «Llega en la Fase N». Nada de alert/confirm: todo va en
// la ventana propia (#modal). Quién edita cada campo de CADA registro lo
// manda el Worker (registro.niveles); la página solo lo muestra, y el Worker
// lo vuelve a revisar al guardar.
// ==========================================
(function () {
  "use strict";

  // En localhost se habla con el Worker local (el servidor de revisión cambia
  // 8787 por su puerto); en cualquier otro dominio, con el de producción.
  const WORKER_URL = ["localhost", "127.0.0.1"].includes(location.hostname)
    ? "http://localhost:8787"
    : "https://portalalumnas.movedancea.workers.dev";
  const LLAVE_SESION = "mr_sesion";
  // Permiso firmado del dispositivo (nunca la clave): 90 días.
  const LLAVE_DISPOSITIVO = "mr_dispositivo";
  const leerDispositivo = () => {
    try {
      const d = JSON.parse(localStorage.getItem(LLAVE_DISPOSITIVO) || "null");
      return d && d.permiso && d.vence > Date.now() ? d : null;
    } catch (e) {
      return null;
    }
  };
  const guardarDispositivo = (d) => {
    try {
      if (d) localStorage.setItem(LLAVE_DISPOSITIVO, JSON.stringify(d));
      else localStorage.removeItem(LLAVE_DISPOSITIVO);
    } catch (e) {
      /* sin almacenamiento: se pide la clave cada vez, como antes */
    }
  };
  const MINUTOS_SIN_USO = 120; // 2 horas: igual que el Worker
  // Cada 10 s (sin Airtable): un cambio de fuera del panel se ve en menos de un minuto.
  const SEGUNDOS_VIVO = 10;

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
    { id: "especiales", icono: "🧾", nombre: "Pagos especiales", modulo: "pagosEspeciales", fase: 3 },
    { id: "abonos", icono: "💰", nombre: "Abonos", modulo: "abonos", fase: 3 },
    { id: "ebi", icono: "🔗", nombre: "Pagos EBI Link", modulo: "ebiLink", fase: 3 },
    { id: "ingresos", icono: "💵", nombre: "Ingresos diarios", modulo: "ingresos", fase: 2, rapido: true },
    { id: "cortes", icono: "🏧", nombre: "Cortes POS", modulo: "cortesPos", fase: 2 },
    { grupo: "UNIFORMES" },
    { id: "ventaUniformes", icono: "👕", nombre: "Venta de uniformes", modulo: "ventaUniformes", fase: 6 },
    { id: "inventario", icono: "📦", nombre: "Inventario", modulo: "inventario", fase: 6 },
    { grupo: "MÁS" },
    { id: "historial", icono: "🕘", nombre: "Historial de cambios", modulo: "historial", fase: 0 },
    { id: "papelera", icono: "🗑️", nombre: "Papelera", ruta: "#papelera" },
    { id: "ajustesInicio", icono: "⚙️", nombre: "Ordenar el inicio", ruta: "#ajustes-inicio" },
    { id: "personas", icono: "👤", nombre: "Personas (Dirección)", ruta: "#personas" },
    // Lo que todavía vive en la Recepción de siempre (se irá pasando aquí).
    { id: "recepcionVieja", icono: "🗂️", nombre: "Recepción de siempre ↗", externo: "../recepcion.html" },
  ];
  // A qué sección lleva cada tarjeta del inicio.
  const DESTINO_TARJETA = {
    asistencias: "asistencia", mensualidades: "mensualidades", ingresos: "ingresos", porRevisar: "abonos",
    pruebas: "pruebas", prospectos: "prospectos", cumpleanos: "alumnas", uniformes: "inventario", cortePos: "cortes",
    pagosLink: "mensualidades", mensajesMaestras: "recepcionVieja",
    // (ingresos → Ingresos diarios; cortePos → Registrar corte: los pone su tarjeta)
  };

  const TITULOS_NUEVO = {
    alumnas: "➕ Nueva alumna", pagos: "➕ Nuevo pago", ingresos: "➕ Nuevo ingreso", cortesPos: "🏧 Registrar corte",
    pagosEspeciales: "➕ Nuevo pago especial", abonos: "➕ Registrar abono", ebiLink: "➕ Nuevo pago EBI",
    asistencia: "✅ Marcar asistencia",
    pruebas: "➕ Nueva clase de prueba", prospectos: "➕ Nuevo prospecto",
    ventaUniformes: "➕ Registrar venta", inventario: "➕ Nueva prenda",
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

  // ---------- Permisos por persona ----------
  // Lo que pide la Clave de Dirección se puede hacer con un permiso de la
  // persona (lo da Dirección en 👤 Personas). Decide SIEMPRE el Worker: si
  // responde que hace falta la clave, se pide y se reintenta una vez.
  const tengoPermiso = (id) => {
    const p = (sesion && sesion.permisos) || [];
    return p.includes("todo") || p.includes(id);
  };
  const permisosPosibles = (m, c) => (c && c.extra ? [`${m.id}.masCampos`, `${m.id}.registro`] : [`${m.id}.campo:${c.campo}`, `${m.id}.registro`]);
  const cubre = (m, c) => permisosPosibles(m, c).some(tengoPermiso);
  // Solo lectura ≠ Dirección: lo calculado o que llena el sistema dice
  // «automático»; lo que Move decidió no editar aquí, «solo lectura».
  const etiquetaCandado = (m, c, n) =>
    n === "no" ? (c.automatico ? "  · automático" : "  · solo lectura") : n === "direccion" ? (cubre(m, c) ? "  🔓 con tu permiso" : "  🔐 con Clave de Dirección") : "";
  async function conClaveSiHaceFalta(motivo, pedirAntes, llamar) {
    let clave;
    if (pedirAntes) {
      clave = await pedirClaveDireccion(motivo);
      if (!clave) return null;
    }
    try {
      return await llamar(clave);
    } catch (e) {
      if (!clave && e.status === 403 && e.datos && e.datos.claveDireccion) {
        clave = await pedirClaveDireccion(motivo);
        if (!clave) return null;
        return await llamar(clave);
      }
      throw e;
    }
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
  // Formatos de fecha que NUNCA tiran error: una fecha vacía o inválida da
  // «—» (incidente del 2026-11-29: «date value is not finite» dejaba vacía
  // toda la lista de Mensualidades por una sola celda).
  const formatoSeguro = (opciones) => {
    const f = new Intl.DateTimeFormat("es-GT", { timeZone: "America/Guatemala", ...opciones });
    return {
      format: (d) => {
        const x = Array.isArray(d) ? d[0] : d;
        const t = x instanceof Date ? x.getTime() : x === null || x === undefined || x === "" ? NaN : new Date(x).getTime();
        return Number.isFinite(t) ? f.format(new Date(t)) : "—";
      },
    };
  };
  const FECHA_GT = formatoSeguro({ day: "numeric", month: "short", year: "numeric" });
  const FECHA_HORA_GT = formatoSeguro({ day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
  // Solo fecha: «AAAA-MM-DD» se muestra tal cual (sin mover el día por la
  // zona); con hora («…T16:00:00Z»), el día de Guatemala.
  const textoFecha = (v) => {
    const x = String((Array.isArray(v) ? v[0] : v) ?? "").trim();
    const m = x.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return FECHA_GT.format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], 12)));
    return x ? FECHA_GT.format(x) : "—";
  };
  const hoyGuatemala = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guatemala", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const quetzales = (n) => "Q" + Number(n || 0).toLocaleString("es-GT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const nombreOpcion = (x) => (x && typeof x === "object" ? x.name || "" : String(x ?? ""));
  // nombres: { id: nombre } que manda el Worker para los vínculos.
  // calc: lo que calcula el Worker (edad, mora); nunca se guarda.
  function formatear(campo, v, nombres = {}, calc = {}) {
    try {
      return formatearSinRed(campo, v, nombres, calc);
    } catch (e) {
      console.warn("[panel] no se pudo mostrar", campo && campo.campo, e);
      return "—";
    }
  }
  function formatearSinRed(campo, v, nombres = {}, calc = {}) {
    if (campo.calculado === "edad" && calc.edad !== null && calc.edad !== undefined) return `${calc.edad} años (calculada)`;
    if (campo.calculado === "mora" && calc.mora) return `${quetzales(calc.mensualidad)} + ${quetzales(calc.mora)} de mora = ${quetzales(calc.total)}`;
    if (v === null || v === undefined || v === "" || (Array.isArray(v) && !v.length)) return "—";
    // Un link (fórmula o botón): en texto corto; en la tabla y la ficha es un enlace.
    if (typeof v === "string" && /^https?:\/\//i.test(v.trim())) return /wa\.me|whatsapp\.com/i.test(v) ? "💬 WhatsApp" : "🔗 link";
    if (campo.tipo === "boton") return "—";
    switch (campo.tipo) {
      case "fecha":
        return textoFecha(v);
      case "fechaHora":
        return FECHA_HORA_GT.format(v);
      case "moneda":
        return quetzales(Array.isArray(v) ? v[0] : v);
      case "numero":
        return String(Array.isArray(v) ? v[0] : v);
      case "casilla":
        return v === true ? "Sí" : "No";
      case "opcion":
        return nombreOpcion(v);
      case "opciones":
        return (Array.isArray(v) ? v : [v]).map(nombreOpcion).join(", ");
      case "vinculo": {
        const ids = Array.isArray(v) ? v : [v];
        // Un vínculo de «Más campos» con muchos registros llega sin nombres.
        if (campo.extra && ids.some((id) => !nombres[id])) return `${ids.length} registro${ids.length === 1 ? "" : "s"}`;
        return ids.map((id) => nombres[id] || "…").join(", ");
      }
      case "adjuntos":
        return (Array.isArray(v) ? v.length : 0) + " archivo(s)";
      case "secreto":
        return v ? "••••••" : "—";
      default:
        return Array.isArray(v) ? v.map(nombreOpcion).join(", ") : String(v);
    }
  }
  const valorEditable = (campo, v) => {
    if (v === null || v === undefined) return campo.tipo === "casilla" ? false : campo.tipo === "opciones" || campo.tipo === "vinculo" ? [] : "";
    if (campo.tipo === "opcion") return nombreOpcion(v);
    if (campo.tipo === "opciones") return (Array.isArray(v) ? v : []).map(nombreOpcion);
    if (campo.tipo === "secreto") return "";
    return v;
  };
  const CHIP_ESTADO = { PAGADO: "c-verde", ACTIVA: "c-verde", PENDIENTE: "c-gris", "EN REVISION": "c-naranja", INACTIVA: "c-gris", ANULADO: "c-gris", AUSENTE: "c-gris" };
  function chip(texto, clase) {
    return crear("span", "chip " + (clase || CHIP_ESTADO[texto] || ""), texto);
  }

  // ---------- Entrar ----------
  let claveEntrada = "";
  let personaElegida = null;
  let pinTecleado = "";

  function mostrarEntrar(mensaje) {
    $("app").hidden = true;
    $("pantallaEntrar").hidden = false;
    $("entrarPasoClave").hidden = true;
    $("entrarPasoPersona").hidden = true;
    $("entrarPasoPin").hidden = true;
    $("entrarClave").value = "";
    claveEntrada = "";
    mensajeEntrar(mensaje || "", mensaje ? "error" : "");
    const disp = leerDispositivo();
    $("entrarOlvidarDispositivo").hidden = !disp;
    // Dispositivo autorizado: directo a elegir el nombre.
    if (disp) return cargarPersonas({ dispositivo: disp.permiso }, mensaje);
    $("entrarPasoClave").hidden = false;
    setTimeout(() => $("entrarClave").focus(), 50);
  }

  async function cargarPersonas(credencial, mensaje) {
    try {
      const r = await api("mrUsuariosEntrada", credencial, { conSesion: false });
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
      mensajeEntrar(mensaje || "", mensaje ? "error" : "");
    } catch (e) {
      if (e.datos && e.datos.dispositivo === false) {
        guardarDispositivo(null);
        $("entrarOlvidarDispositivo").hidden = true;
      }
      $("entrarPasoPersona").hidden = true;
      $("entrarPasoClave").hidden = false;
      mensajeEntrar(e.message, "error");
    }
  }
  function mensajeEntrar(t, tipo) {
    $("entrarMensaje").textContent = t;
    $("entrarMensaje").className = "mensaje" + (tipo ? " " + tipo : "");
  }

  // Primera vez en este dispositivo: la clave lo autoriza (el Worker devuelve
  // un permiso firmado; la clave no se guarda).
  async function seguirConClave() {
    const clave = $("entrarClave").value.trim();
    const nombre = $("entrarNombreDispositivo").value.trim();
    if (!clave) return mensajeEntrar("Escribe la Clave de Recepción.", "error");
    if (!nombre) return mensajeEntrar("Ponle un nombre a este dispositivo (ej. «Compu de recepción»).", "error");
    $("entrarSeguir").disabled = true;
    try {
      const r = await api("mrAutorizarDispositivo", { clave, nombre }, { conSesion: false });
      guardarDispositivo({ permiso: r.dispositivo, vence: r.vence, nombre: r.nombre });
      $("entrarClave").value = "";
      $("entrarOlvidarDispositivo").hidden = false;
      await cargarPersonas({ dispositivo: r.dispositivo });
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
      const disp = leerDispositivo();
      const r = await api("mrEntrar", { ...(disp ? { dispositivo: disp.permiso } : { clave: claveEntrada }), usuarioId: personaElegida.id, pin: pinTecleado }, { conSesion: false });
      claveEntrada = "";
      pinTecleado = "";
      iniciarApp(r);
    } catch (e) {
      pinTecleado = "";
      pintarPin();
      if (e.datos && e.datos.dispositivo === false) {
        guardarDispositivo(null);
        return mostrarEntrar(e.message);
      }
      mensajeEntrar(e.message, "error");
    }
  }

  // ---------- Sesión: 2 horas sin uso ----------
  // Mientras se usa (clics, teclas, toques), la sesión se renueva sola; sin
  // uso vence en el Worker y aquí se vuelve a pedir el PIN (el dispositivo
  // sigue autorizado).
  let ultimaActividad = Date.now();
  let ultimaRenovacion = Date.now();
  ["click", "keydown", "touchstart"].forEach((ev) => document.addEventListener(ev, () => (ultimaActividad = Date.now()), { passive: true }));
  setInterval(async () => {
    if (!sesion || !sesion.token) return;
    if (sesion.vence && Date.now() >= sesion.vence) return salir(`Se cerró tu sesión por no usarla en 2 horas. Pon tu PIN otra vez.`);
    if (ultimaActividad > ultimaRenovacion && Date.now() - ultimaRenovacion > 4 * 60000) {
      try {
        const r = await api("mrRenovar");
        sesion.token = r.token;
        sesion.vence = r.vence;
        guardarSesionLocal(sesion);
        ultimaRenovacion = Date.now();
      } catch (e) {
        /* sin internet: se intenta en el siguiente minuto */
      }
    }
  }, 60000);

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
    ultimaRenovacion = ultimaActividad = Date.now();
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
    const [ruta, consulta = ""] = (location.hash || "#inicio").slice(1).split("?");
    const partes = ruta.split("/");
    const params = new URLSearchParams(consulta);
    const vista = $("vista");
    vista.innerHTML = "";
    window.scrollTo({ top: 0 });
    vistaActual = { tipo: partes[0], modulo: partes[1] || "", editando: false, escucha: [partes[1] || ""] };
    if (partes[0] === "inicio") return verInicio(vista);
    if (partes[0] === "ajustes-inicio") return verOrdenarInicio(vista);
    if (partes[0] === "personas") return verPersonas(vista);
    if (partes[0] === "papelera") return verPapelera(vista);
    if (partes[0] === "alumna" && modulos.has("alumnas")) return verFichaAlumna(vista, partes[1], params);
    if (partes[0] === "m" && modulos.has(partes[1])) {
      const m = modulos.get(partes[1]);
      const item = MENU.find((i) => i.modulo === partes[1]);
      marcarMenu(item ? item.id : "");
      if (partes[2] === "nuevo") return verNuevo(vista, m, params);
      if (partes[2] && m.id === "alumnas") return verFichaAlumna(vista, partes[2]);
      return partes[2] ? verFicha(vista, m, partes[2]) : verLista(vista, m, params);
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
      const a = crear("a", "tarjeta");
      a.href = destino ? rutaDe(destino) : "#inicio";
      if (destino && destino.externo) {
        a.target = "_blank";
        a.rel = "noopener";
      }
      a.appendChild(crear("span", "t-tit", `${def.icono} ${def.titulo}`));
      a.appendChild(crear("span", "t-num", "…"));
      grid.appendChild(a);
      nodos.set(id, a);
    });
    if (!nodos.size) grid.appendChild(crear("div", "vacio", "No hay tarjetas visibles. Tócale a «Ordenar tarjetas»."));
    // Las tarjetas se actualizan solas (en su lugar, sin volver arriba) cuando
    // cambia cualquier sección o algo de lo que las alimenta fuera del panel.
    vistaActual.escucha = ["inicio", ...[...modulos.keys()]];
    vistaActual.recargar = async () => {
      try {
        const nuevo = await api("mrInicioDatos");
        if (vistaActual.tipo === "inicio") pintarTodas(nuevo, true);
      } catch (e) {
        // Si falla, se quedan los números de antes (no «No se pudo leer»).
      }
    };
    let d = {};
    try {
      d = await api("mrInicioDatos");
    } catch (e) {
      d = {};
    }
    if (vistaActual.tipo !== "inicio") return;
    pintarTodas(d, false);
    function pintarTodas(d, refresco) {
    const pintores = {
      asistencias: pintarTarjetaAsistencias, cumpleanos: pintarTarjetaCumpleanos, mensualidades: pintarTarjetaMensualidades,
      pagosLink: pintarTarjetaPagosLink, mensajesMaestras: pintarTarjetaMensajes, ingresos: pintarTarjetaIngresos, cortePos: pintarTarjetaCortePos,
      porRevisar: pintarTarjetaPorRevisar, pruebas: pintarTarjetaPruebas, prospectos: pintarTarjetaProspectos, uniformes: pintarTarjetaUniformes,
    };
    nodos.forEach((a, id) => {
      const def = porId.get(id);
      if (pintores[id] && d[id] !== undefined && d[id] !== null) return pintores[id](a, d[id]);
      if (refresco) return;
      if (pintores[id]) return reemplazarCuerpo(a, [crear("span", "t-num", "—"), crear("span", "t-det", "No se pudo leer. Intenta en un momento.")]);
      a.classList.add("pronto");
      a.querySelector(".t-num").textContent = `Llega en la Fase ${def.fase}`;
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
  function miniLista(filas) {
    const lista = crear("div", "mini-lista");
    filas.forEach(([izq, der]) => {
      const s = crear("span");
      s.appendChild(document.createTextNode(izq));
      if (der !== undefined) s.appendChild(crear("em", "", der));
      lista.appendChild(s);
    });
    return lista;
  }

  function pintarTarjetaAsistencias(a, d) {
    a.classList.add("t-ok");
    const barra = crear("div", "barra-prog");
    const i = crear("i");
    i.style.width = Math.min(100, d.activas ? Math.round((d.hoy / d.activas) * 100) : 0) + "%";
    barra.appendChild(i);
    reemplazarCuerpo(a, [crear("span", "t-num", String(d.hoy)), crear("span", "t-det", `de ${d.activas} alumnas activas marcaron hoy`), barra, crear("span", "t-ir", "Ver asistencia →")]);
  }

  function pintarTarjetaCumpleanos(a, d) {
    const num = crear("span", "t-num", String(d.hoy.length));
    const sm = crear("small", "", " hoy");
    sm.style.cssText = "font-size:14px;color:#888;font-weight:600";
    num.appendChild(sm);
    const dias = ["hoy", "mañana", "en 2 días", "en 3 días", "en 4 días", "en 5 días", "en 6 días"];
    const filas = d.semana.slice(0, 4).map((c) => [c.nombre, c.enDias === 0 && c.cumple ? `${c.cumple} años` : dias[c.enDias]]);
    if (d.semana.length > 4) filas.push([`y ${d.semana.length - 4} más esta semana`]);
    if (!d.semana.length) filas.push(["Nadie cumple esta semana."]);
    reemplazarCuerpo(a, [num, miniLista(filas)]);
  }

  function pintarTarjetaMensualidades(a, d) {
    if (d.conMora) a.classList.add("t-aviso");
    a.href = "#m/pagos";
    reemplazarCuerpo(a, [
      crear("span", "t-num", String(d.pendientes)),
      crear("span", "t-det", `pendientes de ${d.mes}`),
      miniLista([["Con mora (todas)", String(d.conMora)]]),
      crear("span", "t-ir", "Ver pendientes →"),
    ]);
  }

  function pintarTarjetaPagosLink(a, d) {
    reemplazarCuerpo(a, [
      crear("span", "t-num", String(d.total)),
      miniLista(d.ultimos.map((p) => [p.nombre, p.fecha ? FECHA_HORA_GT.format(new Date(p.fecha)).split(",").slice(-1)[0].trim() : ""])),
      crear("span", "t-ir", "Ver mensualidades →"),
    ]);
  }

  // Efectivo y POS de Ingresos diarios; links desde lo que confirmó Paggo.
  function pintarTarjetaIngresos(a, d) {
    a.href = "#m/ingresos";
    reemplazarCuerpo(a, [
      crear("span", "t-num", quetzales(d.hoy.total)),
      miniLista([["Efectivo", quetzales(d.hoy.efectivo)], ["POS (tarjeta)", quetzales(d.hoy.pos)], ["Links (Paggo)", quetzales(d.hoy.links)]]),
      crear("span", "t-ir", `${d.mesNombre}: ${quetzales(d.mes.total)} →`),
    ]);
  }

  function pintarTarjetaCortePos(a, d) {
    a.href = "#m/cortesPos/nuevo";
    a.classList.add("ancha");
    if (d.total >= d.limite) a.classList.add("t-alerta");
    else if (d.total >= d.limite * 0.8) a.classList.add("t-aviso");
    reemplazarCuerpo(a, [
      crear("span", "t-num", quetzales(d.total)),
      crear("span", "t-det", `con tarjeta desde el último corte${d.ultimoCorte ? ` (${FECHA_HORA_GT.format(new Date(d.ultimoCorte))})` : ""} · el banco cobra recargo arriba de ${quetzales(d.limite)}`),
      crear("span", "t-ir", "Registrar corte →"),
    ]);
  }

  // Comprobantes que esperan a Recepción. Los abonos se revisan aquí; las
  // mensualidades y el Video Show, donde ya se revisaban.
  function pintarTarjetaPorRevisar(a, d) {
    a.href = d.abonos ? `#m/abonos?ESTADO%20REVISION=${encodeURIComponent("Pendiente de revisión")}` : d.mensualidades ? "#m/pagos?ESTADO=EN%20REVISION" : "#m/abonos";
    if (d.total) a.classList.add("t-aviso");
    const filas = [["Abonos de pagos especiales", String(d.abonos)], ["Mensualidades EN REVISIÓN", String(d.mensualidades)], ["Video Show (en Recepción de siempre)", String(d.videoShow)]];
    reemplazarCuerpo(a, [
      crear("span", "t-num", String(d.total)),
      miniLista(filas),
      ...(d.ultimos.length ? [miniLista(d.ultimos.map((x) => [x.nombre, quetzales(x.monto)]))] : []),
      crear("span", "t-ir", d.total ? "Revisar →" : "Nada por revisar"),
    ]);
  }

  function pintarTarjetaPruebas(a, d) {
    a.href = `#m/pruebas?${encodeURIComponent("FECHA CLASE PRUEBA")}=${d.fechaHoy}`;
    const filas = d.lista.map((x) => [`${x.nombre}${x.clase ? " · " + x.clase : ""}`, `${x.hoy ? "hoy" : "mañana"}${x.hora ? " " + x.hora : ""}`]);
    if (!filas.length) filas.push(["No hay clases de prueba hoy ni mañana."]);
    if (d.sinReporte) filas.push(["Reportes por mandar (14 días)", String(d.sinReporte)]);
    reemplazarCuerpo(a, [crear("span", "t-num", String(d.hoy)), crear("span", "t-det", `hoy · ${d.manana} mañana`), miniLista(filas), crear("span", "t-ir", "Ver clases de prueba →")]);
  }

  function pintarTarjetaProspectos(a, d) {
    a.href = "#m/prospectos";
    if (d.porSeguir) a.classList.add("t-aviso");
    const filas = d.lista.map((x) => [x.nombre, x.fecha === hoyGuatemala() ? "hoy" : formatear({ tipo: "fecha" }, x.fecha)]);
    if (!filas.length) filas.push(["Nadie para seguir hoy."]);
    reemplazarCuerpo(a, [crear("span", "t-num", String(d.porSeguir)), crear("span", "t-det", "con seguimiento para hoy o atrasado"), miniLista(filas), crear("span", "t-ir", "Ver prospectos →")]);
  }

  function pintarTarjetaUniformes(a, d) {
    a.href = "#m/inventario";
    if (d.total) a.classList.add("t-aviso");
    const filas = d.lista.map((x) => [x.codigo, x.disponible <= 0 ? "agotado" : `quedan ${x.disponible}`]);
    if (!filas.length) filas.push(["Todas las prendas tienen suficiente."]);
    reemplazarCuerpo(a, [crear("span", "t-num", String(d.total)), crear("span", "t-det", "prendas en el mínimo o agotadas"), miniLista(filas), crear("span", "t-ir", "Ver inventario →")]);
  }

  function pintarTarjetaMensajes(a, d) {
    if (d.sinContestar) a.classList.add("t-aviso");
    reemplazarCuerpo(a, [
      crear("span", "t-num", String(d.sinContestar)),
      crear("span", "t-det", d.sinContestar ? `De: ${d.grupos.join(", ")}` : "Todo contestado hoy."),
      crear("span", "t-ir", "Abrir la Recepción de siempre ↗"),
    ]);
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
  // ---------- Listas: filtros como Airtable, vistas y edición en la celda ----------
  // Lo que se recuerda de cada lista (por persona, en este navegador).
  const llaveLista = (m) => `mr_lista:${(sesion && sesion.usuario && sesion.usuario.id) || ""}:${m.id}`;
  const leerEstadoLista = (m) => {
    try {
      return JSON.parse(localStorage.getItem(llaveLista(m)) || "null");
    } catch (e) {
      return null;
    }
  };
  const guardarEstadoLista = (m, e) => {
    try {
      localStorage.setItem(llaveLista(m), JSON.stringify(e));
    } catch (x) {
      /* sin almacenamiento: no se recuerda */
    }
  };
  // Filtros del panel encima de una vista de Airtable (2026-12-02): se
  // recuerdan por persona y por vista; abrir la vista otra vez los trae.
  const llaveExtrasVista = (m, vid) => `mr_vista_extra:${(sesion && sesion.usuario && sesion.usuario.id) || ""}:${m.id}@${vid}`;
  const leerExtrasVista = (m, vid) => {
    try {
      return JSON.parse(localStorage.getItem(llaveExtrasVista(m, vid)) || "null");
    } catch (e) {
      return null;
    }
  };
  const guardarExtrasVista = (m, vid, extras) => {
    try {
      if (extras) localStorage.setItem(llaveExtrasVista(m, vid), JSON.stringify(extras));
      else localStorage.removeItem(llaveExtrasVista(m, vid));
    } catch (x) {
      /* sin almacenamiento: no se recuerda */
    }
  };
  // Cuántos filtros del panel hay (arriba, «⚙ Filtrar», búsqueda y orden).
  const contarExtras = (e) =>
    Object.values(e.filtros || {}).filter(Boolean).length + ((e.filtroAvanzado && e.filtroAvanzado.condiciones) || []).length + (e.buscar ? 1 : 0) + ((e.orden || []).length ? 1 : 0);
  const ETIQUETAS_OP = {
    contiene: "contiene", noContiene: "no contiene", es: "es", noEs: "no es", vacio: "está vacío", noVacio: "no está vacío",
    "=": "=", "!=": "≠", "<": "<", ">": ">", "<=": "≤", ">=": "≥", cualquiera: "es cualquiera de", ninguno: "no es ninguno de",
    marcada: "está marcada", noMarcada: "no está marcada", hoy: "hoy", ayer: "ayer", manana: "mañana", estaSemana: "esta semana",
    semanaPasada: "semana pasada", esteMes: "este mes", mesPasado: "mes pasado", mesSiguiente: "mes siguiente", esteAnio: "este año",
    hoyOAntes: "hoy o antes", ultimosDias: "últimos N días", proximosDias: "próximos N días", exacta: "es la fecha", antes: "antes de",
    despues: "después de", entre: "entre",
  };
  // «Estado es INTERESADA · Fecha es este mes» (con «o» si la regla es «o»).
  const diaLegible = (iso) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ""))) return String(iso || "");
    const [a, mes, d] = iso.split("-").map(Number);
    return `${d} ${["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"][mes - 1]} ${a}`;
  };
  function textoCondicion(m, cond) {
    const def = (m.campos || []).find((c) => c.campo === cond.campo);
    const campo = (def && def.etiqueta) || String(cond.campo || "").trim();
    const op = String(cond.op || "");
    const v = cond.valor;
    const lista = (x) => (Array.isArray(x) ? x : [x]).map((y) => String(y).trim()).filter(Boolean).join(" o ");
    const fechas = { hoy: "hoy", ayer: "ayer", manana: "mañana", estaSemana: "esta semana", semanaPasada: "la semana pasada", esteMes: "este mes", mesPasado: "el mes pasado", mesSiguiente: "el mes siguiente", esteAnio: "este año" };
    if (fechas[op]) return `${campo} es ${fechas[op]}`;
    switch (op) {
      case "vacio": return `${campo} está vacío`;
      case "noVacio": return `${campo} no está vacío`;
      case "marcada": return `${campo} está marcada`;
      case "noMarcada": return `${campo} no está marcada`;
      case "hoyOAntes": return `${campo} es hoy o antes`;
      case "ultimosDias": return `${campo} en los últimos ${Number(v) || 0} días`;
      case "proximosDias": return `${campo} en los próximos ${Number(v) || 0} días`;
      case "exacta": return `${campo} es ${diaLegible(v)}`;
      case "antes": return `${campo} antes del ${diaLegible(v)}`;
      case "despues": return `${campo} después del ${diaLegible(v)}`;
      case "entre": return `${campo} entre ${diaLegible(v)} y ${diaLegible(cond.valor2)}`;
      case "cualquiera": return `${campo} es ${lista(v)}`;
      case "ninguno": return `${campo} no es ${lista(v)}`;
      default: return `${campo} ${ETIQUETAS_OP[op] || op} ${lista(v)}`.trim();
    }
  }
  const textoCondiciones = (m, f) => {
    const conds = (f && f.condiciones) || [];
    return conds.map((c) => textoCondicion(m, c)).join(f && f.y === "or" && conds.length > 1 ? " o " : " · ");
  };
  const OPS = {
    texto: ["contiene", "noContiene", "es", "noEs", "vacio", "noVacio"],
    numero: ["=", "!=", "<", ">", "<=", ">=", "vacio", "noVacio"],
    opcion: ["es", "noEs", "cualquiera", "ninguno", "vacio", "noVacio"],
    casilla: ["marcada", "noMarcada"],
    vinculo: ["contiene", "noContiene", "vacio", "noVacio"],
    fecha: ["hoy", "ayer", "manana", "estaSemana", "semanaPasada", "esteMes", "mesPasado", "mesSiguiente", "esteAnio", "hoyOAntes", "ultimosDias", "proximosDias", "exacta", "antes", "despues", "entre", "vacio", "noVacio"],
    adjuntos: ["vacio", "noVacio"],
  };
  const familia = (t) => (["numero", "moneda"].includes(t) ? "numero" : ["opcion", "opciones"].includes(t) ? "opcion" : ["fecha", "fechaHora"].includes(t) ? "fecha" : ["casilla", "vinculo", "adjuntos"].includes(t) ? t : "texto");
  const opSinValor = (op) => ["vacio", "noVacio", "marcada", "noMarcada", "hoy", "ayer", "manana", "estaSemana", "semanaPasada", "esteMes", "mesPasado", "mesSiguiente", "esteAnio", "hoyOAntes"].includes(op);

  // «FECHA CLASE PRUEBA — Fecha · fórmula»: el nombre de Airtable, el del panel
  // si es distinto y el tipo si es calculado.
  const textoCampo = (c) => c.campo + (c.etiqueta && c.etiqueta.trim().toLowerCase() !== c.campo.trim().toLowerCase() ? ` — ${c.etiqueta}` : "") + (c.tipoAirtable ? ` · ${c.tipoAirtable}` : "");
  // Todos los campos de la tabla (principales y «Más campos»), una vez por lista.
  const camposDeTabla = new Map();
  async function datosDeTabla(m) {
    if (!camposDeTabla.has(m.id)) camposDeTabla.set(m.id, await api("mrColumnas", { modulo: m.id }));
    return camposDeTabla.get(m.id);
  }
  async function camposFiltrables(m) {
    return (await datosDeTabla(m)).campos;
  }

  // «⚙ Filtrar»: condiciones sobre cualquier campo, con «y» / «o».
  async function editarFiltro(m, actual) {
    let campos;
    try {
      campos = await camposFiltrables(m);
    } catch (e) {
      avisar(e.message);
      return null;
    }
    const todos = campos;
    const botones = todos.filter((c) => c.filtrable === false);
    campos = todos.filter((c) => c.filtrable !== false);
    const filtro = JSON.parse(JSON.stringify(actual || { y: "and", condiciones: [] }));
    const cuerpo = crear("div", "filtro-editor");
    const pintar = () => {
      cuerpo.innerHTML = "";
      if (filtro.condiciones.length > 1) {
        const s = crear("select", "campo campo-corto");
        [["and", "Que cumplan TODAS (y)"], ["or", "Que cumplan ALGUNA (o)"]].forEach(([v, t]) => {
          const o = crear("option", "", t);
          o.value = v;
          s.appendChild(o);
        });
        s.value = filtro.y;
        s.addEventListener("change", () => (filtro.y = s.value));
        cuerpo.appendChild(s);
      }
      filtro.condiciones.forEach((cond, i) => {
        const fila = crear("div", "filtro-fila");
        // Buscador de campos (hay tablas con más de 100).
        const bq = crear("input", "campo buscar-campo-filtro");
        bq.type = "search";
        bq.placeholder = "🔎 Buscar campo…";
        const sc = crear("select", "campo");
        const llenar = () => {
          const t = sinTildes(bq.value.trim());
          sc.innerHTML = "";
          campos
            .filter((c) => !t || sinTildes(textoCampo(c)).includes(t) || c.campo === cond.campo)
            .forEach((c) => {
              const o = crear("option", "", textoCampo(c));
              o.value = c.campo;
              sc.appendChild(o);
            });
          sc.value = cond.campo;
        };
        bq.addEventListener("input", llenar);
        llenar();
        fila.appendChild(bq);
        const def = campos.find((c) => c.campo === cond.campo) || campos[0];
        const ops = OPS[familia(def.tipo)];
        if (!ops.includes(cond.op)) cond.op = ops[0];
        const so = crear("select", "campo campo-corto");
        ops.forEach((op) => {
          const o = crear("option", "", ETIQUETAS_OP[op]);
          o.value = op;
          so.appendChild(o);
        });
        so.value = cond.op;
        sc.addEventListener("change", () => {
          cond.campo = sc.value;
          cond.op = "";
          cond.valor = "";
          pintar();
        });
        so.addEventListener("change", () => {
          cond.op = so.value;
          pintar();
        });
        fila.appendChild(sc);
        fila.appendChild(so);
        // El valor, según el tipo y el operador.
        if (!opSinValor(cond.op)) {
          const fam = familia(def.tipo);
          if (fam === "opcion") {
            const varias = ["cualquiera", "ninguno"].includes(cond.op);
            const s = crear("select", "campo");
            if (varias) {
              s.multiple = true;
              s.size = Math.min(5, (def.opciones || []).length);
            }
            (def.opciones || []).forEach((op) => {
              const o = crear("option", "", op);
              o.value = op;
              o.selected = varias ? (Array.isArray(cond.valor) ? cond.valor : []).includes(op) : cond.valor === op;
              s.appendChild(o);
            });
            if (!varias && !cond.valor) cond.valor = (def.opciones || [])[0] || "";
            s.addEventListener("change", () => (cond.valor = varias ? [...s.selectedOptions].map((o) => o.value) : s.value));
            fila.appendChild(s);
          } else {
            const tipoInput = fam === "fecha" ? (["ultimosDias", "proximosDias"].includes(cond.op) ? "number" : "date") : fam === "numero" ? "number" : "text";
            const i = crear("input", "campo");
            i.type = tipoInput;
            i.value = cond.valor ?? "";
            i.placeholder = ["ultimosDias", "proximosDias"].includes(cond.op) ? "N días" : "Valor";
            i.addEventListener("input", () => (cond.valor = i.value));
            fila.appendChild(i);
            if (cond.op === "entre") {
              const i2 = crear("input", "campo");
              i2.type = "date";
              i2.value = cond.valor2 || "";
              i2.addEventListener("input", () => (cond.valor2 = i2.value));
              fila.appendChild(i2);
            }
          }
        }
        const x = crear("button", "btn-enlace", "✕");
        x.type = "button";
        x.setAttribute("aria-label", "Quitar condición");
        x.addEventListener("click", () => {
          filtro.condiciones.splice(i, 1);
          pintar();
        });
        fila.appendChild(x);
        cuerpo.appendChild(fila);
      });
      const mas = crear("button", "btn btn-borde btn-chico", "➕ Condición");
      mas.type = "button";
      mas.addEventListener("click", () => {
        filtro.condiciones.push({ campo: campos[0].campo, op: "" });
        pintar();
      });
      cuerpo.appendChild(mas);
      cuerpo.appendChild(crear("p", "ayuda", `Todos los campos de la tabla, en el orden de Airtable (${campos.length}). Las fechas se cuentan con el día de Guatemala. Las claves y tokens no aparecen.`));
      if (botones.length) cuerpo.appendChild(crear("p", "ayuda", `No se pueden filtrar (Airtable no deja usar botones en fórmulas): ${botones.map((c) => c.campo).join(", ")}.`));
    };
    if (!filtro.condiciones.length) filtro.condiciones.push({ campo: campos[0].campo, op: "" });
    pintar();
    return ventana({ titulo: "⚙ Filtrar", cuerpo, aceptar: "Aplicar", alAceptar: () => ({ y: filtro.y === "or" ? "or" : "and", condiciones: filtro.condiciones.filter((c) => c.campo && c.op) }) });
  }

  // «↕ Ordenar»: hasta 3 campos.
  async function editarOrden(m, actual) {
    let campos;
    try {
      campos = (await camposFiltrables(m)).filter((c) => c.filtrable !== false);
    } catch (e) {
      avisar(e.message);
      return null;
    }
    const orden = JSON.parse(JSON.stringify(actual && actual.length ? actual : [{ campo: "", direccion: "asc" }]));
    const cuerpo = crear("div");
    const pintar = () => {
      cuerpo.innerHTML = "";
      orden.forEach((o, i) => {
        const fila = crear("div", "filtro-fila");
        const sc = crear("select", "campo");
        const ninguno = crear("option", "", i === 0 ? "Como siempre" : "—");
        ninguno.value = "";
        sc.appendChild(ninguno);
        campos.forEach((c) => {
          const op = crear("option", "", textoCampo(c));
          op.value = c.campo;
          sc.appendChild(op);
        });
        sc.value = o.campo;
        sc.addEventListener("change", () => (o.campo = sc.value));
        const sd = crear("select", "campo campo-corto");
        [["asc", "A → Z / menor a mayor"], ["desc", "Z → A / mayor a menor"]].forEach(([v, t]) => {
          const op = crear("option", "", t);
          op.value = v;
          sd.appendChild(op);
        });
        sd.value = o.direccion;
        sd.addEventListener("change", () => (o.direccion = sd.value));
        fila.appendChild(sc);
        fila.appendChild(sd);
        cuerpo.appendChild(fila);
      });
      if (orden.length < 3) {
        const mas = crear("button", "btn btn-borde btn-chico", "➕ Otro campo");
        mas.type = "button";
        mas.addEventListener("click", () => {
          orden.push({ campo: "", direccion: "asc" });
          pintar();
        });
        cuerpo.appendChild(mas);
      }
    };
    pintar();
    return ventana({ titulo: "↕ Ordenar", cuerpo, aceptar: "Aplicar", alAceptar: () => orden.filter((o) => o.campo) });
  }

  async function verLista(vista, m, params = new URLSearchParams()) {
    const fila = encabezado(vista, `${m.icono} ${m.nombre}`, "");
    // «＋ Nuevo» (2026-12-02): en la cuadrícula agrega una fila vacía al final
    // (como Airtable); en celular (tarjetas) abre la ficha de siempre.
    let agregarBorrador = null;
    if (m.crear) {
      const nuevo = crear("a", "btn btn-rosa", "＋ Nuevo");
      nuevo.href = `#m/${m.id}/nuevo`;
      nuevo.title = TITULOS_NUEVO[m.id] || "Nuevo registro";
      nuevo.addEventListener("click", (ev) => {
        if (!agregarBorrador || !cuadriculaVisible()) return;
        ev.preventDefault();
        agregarBorrador();
      });
      fila.appendChild(nuevo);
    }
    // Estado de la lista: lo del link, o lo último que usó esta persona.
    const desdeLink = (m.filtros || []).some((f) => params.has(f.campo));
    const guardado = desdeLink ? null : leerEstadoLista(m);
    const estadoL = {
      buscar: (guardado && guardado.buscar) || "",
      filtros: {},
      filtroAvanzado: (guardado && guardado.filtroAvanzado) || { y: "and", condiciones: [] },
      orden: (guardado && guardado.orden) || [],
      rapido: (guardado && guardado.rapido) || "",
      // Columnas de una vista (si no, las de la persona) y vista de Airtable.
      columnas: (guardado && Array.isArray(guardado.columnas) && guardado.columnas.length && guardado.columnas) || null,
      vistaAirtable: (guardado && guardado.vistaAirtable) || null,
    };
    const filtros = crear("div", "filtros");
    const buscar = crear("input", "campo");
    buscar.type = "search";
    buscar.placeholder = "Buscar…";
    buscar.value = estadoL.buscar;
    filtros.appendChild(buscar);
    const controles = [];
    (m.filtros || []).forEach((f) => {
      const inicial = guardado && guardado.filtros ? guardado.filtros[f.campo] ?? "" : undefined;
      if (f.tipo === "mora") {
        const l = crear("label", "filtro-check");
        const chk = crear("input");
        chk.type = "checkbox";
        chk.checked = inicial === "si";
        estadoL.filtros[f.campo] = chk.checked ? "si" : "";
        chk.addEventListener("change", () => {
          estadoL.filtros[f.campo] = chk.checked ? "si" : "";
          cargar(true);
        });
        controles.push({ f, poner: (v) => (chk.checked = v === "si") });
        l.appendChild(chk);
        l.appendChild(document.createTextNode(" " + f.etiqueta));
        filtros.appendChild(l);
        return;
      }
      if (f.tipo === "fecha" || f.tipo === "dia") {
        const i = crear("input", "campo campo-corto");
        i.type = "date";
        i.setAttribute("aria-label", f.etiqueta);
        const delLink = params.get(f.campo);
        i.value = /^\d{4}-\d{2}-\d{2}$/.test(delLink || "") ? delLink : inicial !== undefined ? inicial : f.porDefecto === "hoy" ? hoyGuatemala() : "";
        estadoL.filtros[f.campo] = i.value;
        i.addEventListener("change", () => {
          estadoL.filtros[f.campo] = i.value;
          cargar(true);
        });
        controles.push({ f, poner: (v) => (i.value = v) });
        filtros.appendChild(i);
        return;
      }
      if (f.tipo === "anio") {
        const i = crear("input", "campo campo-corto");
        i.inputMode = "numeric";
        i.maxLength = 4;
        i.placeholder = f.etiqueta;
        i.setAttribute("aria-label", f.etiqueta);
        i.value = inicial || "";
        estadoL.filtros[f.campo] = i.value;
        i.addEventListener("change", () => {
          estadoL.filtros[f.campo] = /^\d{4}$/.test(i.value.trim()) ? i.value.trim() : "";
          cargar(true);
        });
        controles.push({ f, poner: (v) => (i.value = v) });
        filtros.appendChild(i);
        return;
      }
      const s = crear("select", "campo campo-corto");
      s.setAttribute("aria-label", f.etiqueta);
      const todos = crear("option", "", `${f.etiqueta}: todos`);
      todos.value = "";
      s.appendChild(todos);
      f.opciones.forEach((o) => {
        const op = crear("option", "", o);
        op.value = o;
        s.appendChild(op);
      });
      // Un filtro puede venir en el link (la tarjeta «Por revisar»).
      s.value = params.has(f.campo) && f.opciones.includes(params.get(f.campo)) ? params.get(f.campo) : inicial !== undefined ? inicial : f.porDefecto || "";
      estadoL.filtros[f.campo] = s.value;
      s.addEventListener("change", () => {
        estadoL.filtros[f.campo] = s.value;
        cargar(true);
      });
      controles.push({ f, poner: (v) => (s.value = v) });
      filtros.appendChild(s);
    });
    vista.appendChild(filtros);

    // Segunda fila: rápidos, Filtrar, Ordenar, Vistas, Columnas, Quitar filtros.
    const barra = crear("div", "filtros filtros-2");
    const chips = crear("div", "rapidos");
    (m.rapidos || []).forEach((q) => {
      const b = crear("button", "chip-filtro", q.etiqueta);
      b.type = "button";
      b.addEventListener("click", () => {
        const activo = estadoL.rapido === q.etiqueta;
        estadoL.rapido = activo ? "" : q.etiqueta;
        estadoL.filtroAvanzado = activo ? { y: "and", condiciones: [] } : JSON.parse(JSON.stringify(q.filtro));
        // Un rápido de fechas reemplaza al filtro de día de arriba.
        controles.filter((x) => (x.f.tipo === "fecha" || x.f.tipo === "dia") && !activo).forEach((x) => {
          x.poner("");
          estadoL.filtros[x.f.campo] = "";
        });
        cargar(true);
      });
      chips.appendChild(b);
    });
    barra.appendChild(chips);
    const bFiltrar = crear("button", "btn btn-borde btn-chico", "⚙ Filtrar");
    bFiltrar.type = "button";
    bFiltrar.addEventListener("click", async () => {
      const f = await editarFiltro(m, estadoL.filtroAvanzado);
      if (!f) return;
      estadoL.filtroAvanzado = f;
      estadoL.rapido = "";
      cargar(true);
    });
    const bOrden = crear("button", "btn btn-borde btn-chico", "↕ Ordenar");
    bOrden.type = "button";
    bOrden.addEventListener("click", async () => {
      const o = await editarOrden(m, estadoL.orden);
      if (!o) return;
      estadoL.orden = o;
      cargar(true);
    });
    const bVistas = crear("button", "btn btn-borde btn-chico", "📑 Vistas");
    bVistas.type = "button";
    // Abrir una vista = poner EXACTAMENTE su estado (filtros, rápido, orden,
    // columnas, vista de Airtable) y volver a pintar la lista.
    bVistas.addEventListener("click", () => elegirVista(m, estadoL, columnasActuales(), (v) => {
      const filtrosVista = {};
      (m.filtros || []).forEach((f) => (filtrosVista[f.campo] = (v.filtros || {})[f.campo] ?? ""));
      guardarEstadoLista(m, {
        buscar: v.buscar || "",
        filtros: filtrosVista,
        filtroAvanzado: v.filtroAvanzado || { y: "and", condiciones: [] },
        orden: v.orden || [],
        rapido: v.rapido || "",
        columnas: v.columnas && v.columnas.length ? v.columnas : null,
        vistaAirtable: v.vistaAirtable || null,
      });
      // Sin los filtros que traía el link (p. ej. el día de la tarjeta del inicio).
      const limpio = `#m/${m.id}`;
      if (location.hash !== limpio) location.hash = limpio;
      else enrutar();
    }));
    const bCol = crear("button", "btn btn-borde btn-chico", "▦ Columnas");
    bCol.type = "button";
    bCol.addEventListener("click", () => elegirColumnas(m, estadoL, columnas.map((c) => c.campo)));
    const bQuitar = crear("button", "btn-enlace", "✕ Quitar filtros");
    bQuitar.type = "button";
    bQuitar.addEventListener("click", () => {
      estadoL.buscar = "";
      buscar.value = "";
      estadoL.filtroAvanzado = { y: "and", condiciones: [] };
      estadoL.orden = [];
      estadoL.rapido = "";
      // Con una vista de Airtable: vuelve a la vista tal cual (la vista se
      // quita con su propio «✕ Quitar vista»).
      controles.forEach((x) => {
        x.poner("");
        estadoL.filtros[x.f.campo] = "";
      });
      cargar(true);
    });
    [bFiltrar, bOrden, bVistas, bCol, bQuitar].forEach((b) => barra.appendChild(b));
    vista.appendChild(barra);
    // La vista de Airtable que se está usando (los filtros del panel se suman).
    const avisoVista = crear("div", "vista-airtable-activa");
    vista.appendChild(avisoVista);
    const pintarAvisoVista = () => {
      avisoVista.innerHTML = "";
      avisoVista.hidden = !estadoL.vistaAirtable;
      if (!estadoL.vistaAirtable) return;
      const n = contarExtras(estadoL);
      avisoVista.appendChild(crear("span", "", `🟦 Vista de Airtable: ${estadoL.vistaAirtable.nombre}${n ? ` + ${n} filtro${n === 1 ? "" : "s"}` : " (tal cual)"}`));
      if (n) {
        const q = crear("button", "btn-enlace", "✕ Quitar filtros extra");
        q.type = "button";
        q.title = "Volver a la vista de Airtable tal cual";
        q.addEventListener("click", () => bQuitar.click());
        avisoVista.appendChild(q);
      }
      const x = crear("button", "btn-enlace", "✕ Quitar vista");
      x.type = "button";
      x.addEventListener("click", () => {
        estadoL.vistaAirtable = null;
        cargar(true);
      });
      avisoVista.appendChild(x);
    };
    const resumenFiltro = crear("p", "resumen-filtro");
    vista.appendChild(resumenFiltro);
    // Varias filas: «Cambiar un campo» (solo campos sin candado ni ⚠️).
    const seleccion = new Set();
    const barraSel = crear("div", "barra-seleccion");
    barraSel.hidden = true;
    const textoSel = crear("span", "");
    const bCambiar = crear("button", "btn btn-rosa btn-chico", "✏️ Cambiar un campo");
    bCambiar.type = "button";
    const bSoltar = crear("button", "btn-enlace", "Quitar selección");
    bSoltar.type = "button";
    barraSel.appendChild(textoSel);
    barraSel.appendChild(bCambiar);
    if (m.borrar) {
      const bBorrarSel = crear("button", "btn btn-peligro btn-chico", "🗑 Borrar");
      bBorrarSel.type = "button";
      bBorrarSel.addEventListener("click", () => borrarRegistros(m, [...seleccion], () => vistaActual.recargarDespuesDeBorrar && vistaActual.recargarDespuesDeBorrar()));
      barraSel.appendChild(bBorrarSel);
    }
    barraSel.appendChild(bSoltar);
    vista.appendChild(barraSel);
    const pintarSeleccion = () => {
      barraSel.hidden = !seleccion.size;
      textoSel.textContent = `${seleccion.size} fila${seleccion.size === 1 ? "" : "s"} elegida${seleccion.size === 1 ? "" : "s"}`;
      document.querySelectorAll(".sel-fila").forEach((x) => (x.checked = seleccion.has(x.value)));
    };

    // Columnas: las que eligió la persona («▦ Columnas») o las de siempre.
    // Columnas: las propias para esta vista de Airtable, las de la vista
    // (o de una vista guardada), las de la persona para la tabla o las de siempre.
    const llaveVista = estadoL.vistaAirtable ? `${m.id}@${estadoL.vistaAirtable.id}` : "";
    const elegidas = ((llaveVista && (sesion.columnas || {})[llaveVista]) || estadoL.columnas || (sesion.columnas || {})[m.id] || []).filter(Boolean);
    const columnasActuales = () => (elegidas.length ? elegidas.slice() : []);
    const columnas = elegidas.length
      ? elegidas.map((n) => m.campos.find((c) => c.campo === n) || { campo: n, etiqueta: n, tipo: "texto", extra: true })
      : m.campos.filter((c) => c.enLista);
    const tabla = crear("table", "tabla-editable cuadricula");
    const anchos = anchosDe(m, columnas);
    const colgroup = crear("colgroup");
    const colSel = crear("col");
    colSel.style.width = ANCHO_COL_ABRIR + "px";
    colgroup.appendChild(colSel);
    const cols = columnas.map((c) => {
      const col = crear("col");
      col.style.width = anchos[c.campo] + "px";
      colgroup.appendChild(col);
      return col;
    });
    const ajustarAnchoTabla = () => (tabla.style.width = ANCHO_COL_ABRIR + columnas.reduce((t, c) => t + anchos[c.campo], 0) + "px");
    ajustarAnchoTabla();
    tabla.appendChild(colgroup);
    const thead = crear("thead");
    const trh = crear("tr");
    const thSel = crear("th", "col-abrir");
    const todasSel = crear("input");
    todasSel.type = "checkbox";
    todasSel.title = "Elegir las filas de la lista (máximo 50)";
    todasSel.setAttribute("aria-label", "Elegir todas las filas");
    thSel.appendChild(todasSel);
    trh.appendChild(thSel);
    columnas.forEach((c, i) => {
      const th = crear("th", i === 0 ? "col-principal" : "");
      const txt = crear("span", "th-texto", c.etiqueta);
      th.appendChild(txt);
      th.title = c.etiqueta + (c.campo !== c.etiqueta ? ` (${c.campo})` : "");
      if (c.aviso || c.confirmar) {
        txt.appendChild(crear("span", "aviso-th", " ⚠️"));
        th.title += "\n⚠️ " + (c.confirmar || c.aviso);
      }
      // Cambiar el ancho arrastrando el borde (se guarda por persona).
      const asa = crear("span", "redimensionar");
      asa.setAttribute("aria-hidden", "true");
      asa.addEventListener("pointerdown", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const x0 = ev.clientX;
        const w0 = anchos[c.campo];
        asa.setPointerCapture(ev.pointerId);
        document.body.classList.add("redimensionando");
        const mover = (e) => {
          anchos[c.campo] = Math.min(640, Math.max(56, Math.round(w0 + e.clientX - x0)));
          cols[i].style.width = anchos[c.campo] + "px";
          ajustarAnchoTabla();
        };
        const soltar = () => {
          asa.removeEventListener("pointermove", mover);
          asa.removeEventListener("pointerup", soltar);
          asa.removeEventListener("pointercancel", soltar);
          document.body.classList.remove("redimensionando");
          if (anchos[c.campo] !== w0) guardarAnchos(m, c.campo, anchos[c.campo]);
        };
        asa.addEventListener("pointermove", mover);
        asa.addEventListener("pointerup", soltar);
        asa.addEventListener("pointercancel", soltar);
      });
      // Doble clic en el borde: vuelve al ancho automático.
      asa.addEventListener("dblclick", (ev) => {
        ev.stopPropagation();
        anchos[c.campo] = anchoAutomatico(c, i === 0);
        cols[i].style.width = anchos[c.campo] + "px";
        ajustarAnchoTabla();
        guardarAnchos(m, c.campo, null);
      });
      th.appendChild(asa);
      trh.appendChild(th);
    });
    thead.appendChild(trh);
    tabla.appendChild(thead);
    const tbody = crear("tbody");
    tabla.appendChild(tbody);
    // Filas nuevas (borradores) y registros recién creados que no cumplen el
    // filtro: aparte, para que recargar la lista no los quite.
    const tbodyNuevos = crear("tbody", "nuevos");
    tabla.appendChild(tbodyNuevos);
    if (m.crear) {
      const tfoot = crear("tfoot");
      const trMas = crear("tr", "fila-agregar");
      const tdMas = crear("td", "col-abrir", "＋");
      const tdTexto = crear("td", "col-principal", "＋ Agregar un registro");
      tdTexto.colSpan = columnas.length;
      [tdMas, tdTexto].forEach((td) => td.addEventListener("click", () => agregarBorrador && agregarBorrador()));
      trMas.title = "Agregar un registro nuevo en esta tabla";
      trMas.appendChild(tdMas);
      trMas.appendChild(tdTexto);
      tfoot.appendChild(trMas);
      tabla.appendChild(tfoot);
    }
    const movil = crear("div", "lista-movil");
    const estado = crear("p", "sub", "Cargando…");
    const mas = crear("div", "mas");
    const total = crear("p", "total-lista");
    total.hidden = true;
    vista.appendChild(total);
    const desliza = crear("div", "tabla-scroll");
    desliza.appendChild(tabla);
    vista.appendChild(desliza);
    vista.appendChild(movil);
    vista.appendChild(estado);
    vista.appendChild(mas);
    let cursor = "";
    let pedido = 0;
    const nombres = {};

    const hayFiltro = () => Boolean(estadoL.buscar) || Boolean(estadoL.vistaAirtable) || Object.values(estadoL.filtros).some(Boolean) || estadoL.filtroAvanzado.condiciones.length > 0;
    const consulta = () => ({ modulo: m.id, buscar: estadoL.buscar, filtros: estadoL.filtros, filtroAvanzado: estadoL.filtroAvanzado, orden: estadoL.orden, ...(estadoL.vistaAirtable ? { vistaAirtable: estadoL.vistaAirtable } : {}) });
    const pintarBarra = () => {
      chips.querySelectorAll(".chip-filtro").forEach((b) => b.classList.toggle("activo", b.textContent === estadoL.rapido));
      const n = estadoL.filtroAvanzado.condiciones.length;
      bFiltrar.textContent = n ? `⚙ Filtrar (${n})` : "⚙ Filtrar";
      bFiltrar.classList.toggle("activo", n > 0 && !estadoL.rapido);
      bOrden.textContent = estadoL.orden.length ? `↕ Ordenar (${estadoL.orden.length})` : "↕ Ordenar";
      bQuitar.hidden = estadoL.vistaAirtable ? !contarExtras(estadoL) : !hayFiltro() && !estadoL.orden.length;
      bQuitar.textContent = estadoL.vistaAirtable ? "✕ Quitar filtros extra" : "✕ Quitar filtros";
      pintarAvisoVista();
    };
    let pedidoConteo = 0;
    let ultimoConteo = null;
    // Fila nueva o recién creados abajo (con su aviso): la lista no está vacía.
    const hayNuevosVisibles = () => Boolean(tbodyNuevos.querySelector("tr.fila-borrador, tr.fuera-filtro")) || [...tbodyNuevos.children].some((tr) => !tr.classList.contains("aviso-borrador"));
    const pintarVacio = () => {
      estado.textContent = tbody.children.length || hayNuevosVisibles() ? "" : "No hay nada con este filtro.";
    };
    const pintarResumen = () => {
      const r = ultimoConteo;
      if (!r) return;
      const encima = estadoL.vistaAirtable ? controles.filter((x) => estadoL.filtros[x.f.campo]).map((x) => `${x.f.etiqueta}: ${textoFiltroArriba(x.f, estadoL.filtros[x.f.campo])}`) : [];
      if (estadoL.vistaAirtable) {
        if (estadoL.filtroAvanzado.condiciones.length) encima.push(textoCondiciones(m, estadoL.filtroAvanzado));
        if (estadoL.buscar) encima.push(`Buscar: «${estadoL.buscar}»`);
        if (estadoL.orden.length) encima.push("orden propio");
      }
      const nuevos = !r.cantidad && hayNuevosVisibles();
      const cuantos = nuevos ? (tbodyNuevos.querySelector("tr.fila-borrador") ? "Solo la fila nueva de abajo" : "Ninguno cumple este filtro, salvo lo que acabas de crear (abajo)") : `${r.mas ? "Más de " : ""}${r.cantidad.toLocaleString("es-GT")} registro${r.cantidad === 1 ? "" : "s"} con este filtro`;
      resumenFiltro.textContent = cuantos + (r.campoSuma && !nuevos ? ` · Suma de ${r.campoSuma}: ${quetzales(r.suma)}` : "") + (encima.length ? ` · además de la vista: ${encima.join(" · ")}` : "");
    };
    const contar = async () => {
      const n = ++pedidoConteo;
      if (!hayFiltro()) {
        ultimoConteo = null;
        resumenFiltro.textContent = "";
        return;
      }
      resumenFiltro.textContent = "Contando…";
      try {
        const r = await api("mrContar", consulta());
        if (n !== pedidoConteo) return;
        ultimoConteo = r;
        pintarResumen();
      } catch (e) {
        if (n === pedidoConteo) resumenFiltro.textContent = "";
      }
    };

    const alBorrar = () => {
      seleccion.clear();
      todasSel.checked = false;
      pintarSeleccion();
      cargar(true);
    };
    const ctx = { m, columnas, nombres, seleccion, alElegir: pintarSeleccion, alBorrar };
    vistaActual.recargarDespuesDeBorrar = alBorrar;

    // ---------- Fila nueva en la cuadrícula (2026-12-02) ----------
    // Qué se puede llenar y con qué nace (los filtros de la lista) lo dice el
    // Worker en mrLista; al guardar, el Worker vuelve a revisar todo.
    const nuevoDatos = { niveles: { ...(m.nivelesAlCrear || {}) }, con: {}, etiquetas: {} };
    const fijadas = new Map(); // id → tr de registros creados aquí que no cumplen el filtro
    let borrador = null;
    agregarBorrador = () => {
      if (borrador) {
        const primera = borrador.tr.querySelector("td.ed");
        if (primera) primera.focus();
        return avisar("Termina o descarta la fila nueva primero.");
      }
      const iniciales = Object.fromEntries(Object.entries(valoresInicialesNuevo(m)).filter(([n]) => (nuevoDatos.niveles[n] || "no") !== "no"));
      borrador = { campos: { ...iniciales, ...JSON.parse(JSON.stringify(nuevoDatos.con)) }, niveles: { ...nuevoDatos.niveles }, archivos: {} };
      Object.assign(borrador, filaBorrador(ctx, borrador, {
        consulta,
        conFiltro: nuevoDatos.etiquetas,
        alTerminar: (reg, cumple) => {
          borrador = null;
          if (!reg) {
            pintarVacio();
            pintarResumen();
            return;
          }
          const tr = filaEditable(ctx, reg);
          tbodyNuevos.appendChild(tr);
          if (cumple === false) {
            // Se queda a la vista (con su aviso en una línea aparte) hasta
            // salir de la vista; recargar la lista no lo quita.
            tr.classList.add("fuera-filtro");
            const nota = crear("tr", "aviso-borrador aviso-fuera-filtro");
            const td = crear("td", "", "⚠️ Se guardó, pero no cumple el filtro de esta vista: se queda aquí hasta que salgas de la vista.");
            td.colSpan = columnas.length + 1;
            nota.appendChild(td);
            tbodyNuevos.appendChild(nota);
            fijadas.set(reg.id, tr);
          }
          movil.prepend(tarjetaMovilEditable(ctx, reg));
          // Lo creado que cumple el filtro cuenta: se vuelve a contar.
          if (cumple === false) {
            pintarVacio();
            pintarResumen();
          } else contar();
        },
      }));
      tbodyNuevos.appendChild(borrador.tr);
      tbodyNuevos.appendChild(borrador.trAviso);
      pintarVacio();
      pintarResumen();
      borrador.tr.scrollIntoView({ block: "nearest" });
      const primera = borrador.tr.querySelector("td.ed");
      if (primera) primera.focus();
    };
    todasSel.addEventListener("change", () => {
      if (todasSel.checked) {
        [...tbody.querySelectorAll(".sel-fila")].slice(0, 50).forEach((x) => seleccion.add(x.value));
        if (tbody.querySelectorAll(".sel-fila").length > 50) avisar("Se eligieron las primeras 50 (máximo).");
      } else seleccion.clear();
      pintarSeleccion();
    });
    bSoltar.addEventListener("click", () => {
      seleccion.clear();
      todasSel.checked = false;
      pintarSeleccion();
    });
    bCambiar.addEventListener("click", async () => {
      const elegibles = m.campos.filter((c) => c.varias);
      if (!elegibles.length) return avisar("En esta sección no hay campos que se cambien a varias filas.");
      const cuerpo = crear("div", "ficha");
      const s = crear("select", "campo");
      elegibles.forEach((c) => {
        const o = crear("option", "", c.etiqueta);
        o.value = c.campo;
        s.appendChild(o);
      });
      const lugar = crear("div", "ficha-campo");
      let editor = null;
      const ponerEditor = () => {
        const c = elegibles.find((x) => x.campo === s.value);
        lugar.innerHTML = "";
        lugar.appendChild(crear("label", "etiqueta", "Nuevo valor"));
        editor = { c, el: editorDe(m, c, valorEditable(c, null), nombres) };
        lugar.appendChild(editor.el.nodo);
      };
      s.addEventListener("change", ponerEditor);
      cuerpo.appendChild(crear("label", "etiqueta", "Campo"));
      cuerpo.appendChild(s);
      cuerpo.appendChild(lugar);
      cuerpo.appendChild(crear("p", "ayuda", "Solo aparecen los campos sin candado ni ⚠️. Las filas que pidan la Clave de Dirección se saltan."));
      ponerEditor();
      const elegido = await ventana({ titulo: `✏️ Cambiar ${seleccion.size} filas`, cuerpo, aceptar: "Seguir", alAceptar: () => ({ c: editor.c, valor: editor.el.valor() }) });
      if (!elegido) return;
      const valorTexto = formatear(elegido.c, elegido.valor, nombres);
      const ok = await ventana({
        titulo: "¿Seguro?",
        cuerpo: `Cambiar «${elegido.c.etiqueta}» a «${valorTexto}» en ${seleccion.size} fila${seleccion.size === 1 ? "" : "s"}. Queda en el historial, una línea por fila.`,
        aceptar: `Sí, cambiar ${seleccion.size}`,
      });
      if (!ok) return;
      bCambiar.disabled = true;
      textoSel.textContent = "Guardando…";
      try {
        const r = await api("mrGuardarVarios", { modulo: m.id, ids: [...seleccion], campo: elegido.c.campo, valor: elegido.valor });
        let texto = `✅ Cambiadas: ${r.cambiados}` + (r.sinCambio ? ` · ya lo tenían: ${r.sinCambio}` : "");
        if (r.saltados.length) texto += ` · saltadas: ${r.saltados.length} (${r.saltados[0].motivo})`;
        avisar(texto);
        seleccion.clear();
        todasSel.checked = false;
        pintarSeleccion();
        cargar(true);
      } catch (e) {
        avisar("⚠️ " + e.message);
        pintarSeleccion();
      } finally {
        bCambiar.disabled = false;
      }
    });
    const cargar = async (desdeCero) => {
      const n = ++pedido;
      if (desdeCero) cursor = "";
      estado.textContent = "Cargando…";
      if (desdeCero) {
        guardarEstadoLista(m, estadoL);
        if (estadoL.vistaAirtable) {
          const extras = { buscar: estadoL.buscar, filtros: estadoL.filtros, filtroAvanzado: estadoL.filtroAvanzado, orden: estadoL.orden, rapido: estadoL.rapido };
          guardarExtrasVista(m, estadoL.vistaAirtable.id, contarExtras(extras) ? extras : null);
        }
        pintarBarra();
        contar();
      }
      try {
        const r = await api("mrLista", { ...consulta(), cursor, ...(elegidas.length ? { columnas: elegidas } : {}) });
        if (n !== pedido) return;
        // Cómo se ve cada columna extra (su tipo lo da el Worker).
        (r.columnasExtra || []).forEach((d) => {
          const col = columnas.find((c) => c.campo === d.campo);
          if (col) Object.assign(col, d);
        });
        Object.assign(nombres, r.nombres);
        if (r.nivelesNuevo) {
          nuevoDatos.niveles = { ...(m.nivelesAlCrear || {}), ...r.nivelesNuevo };
          nuevoDatos.con = r.nuevoCon || {};
          nuevoDatos.etiquetas = r.nuevoConEtiquetas || {};
        }
        if (desdeCero) {
          tbody.innerHTML = "";
          movil.innerHTML = "";
          // Lo creado aquí que sí cumple ya viene en la lista: se quita de abajo
          // (lo que no cumple se queda, con su aviso, hasta salir de la vista).
          [...tbodyNuevos.children].forEach((tr) => {
            if (tr.classList.contains("fila-borrador") || tr.classList.contains("aviso-borrador")) return;
            const id = tr.querySelector(".sel-fila")?.value || tr.querySelector(".abrir-ficha")?.getAttribute("href")?.split("/").pop();
            if (!fijadas.has(id)) tr.remove();
          });
        }
        r.registros.forEach((reg) => {
          tbody.appendChild(filaEditable(ctx, reg));
          movil.appendChild(tarjetaMovilEditable(ctx, reg));
        });
        cursor = r.cursor;
        if (desdeCero) {
          total.hidden = r.total === null || r.total === undefined;
          total.textContent = total.hidden ? "" : `Total de lo filtrado: ${quetzales(r.total)}`;
        }
        pintarVacio();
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
      t = setTimeout(() => {
        estadoL.buscar = buscar.value.trim();
        cargar(true);
      }, 350);
    });
    // Mientras alguien edita una celda, los cambios de otros esperan.
    // Tampoco con filas elegidas («✏️ Cambiar un campo»): recargar las soltaría.
    vistaActual.recargar = () => (vistaActual.editando || seleccion.size || borrador ? ($("avisoNuevo").hidden = false) : cargar(true));
    await cargar(true);
  }

  // La cuadrícula se ve en computadora; en celular, las tarjetas.
  const cuadriculaVisible = () => {
    const t = document.querySelector("#vista .tabla-scroll");
    return Boolean(t && t.offsetParent !== null);
  };

  // ---------- Anchos de columna (como la cuadrícula de Airtable) ----------
  const ANCHO_COL_ABRIR = 92;
  // Ancho automático: según el tipo, y nunca menos que la palabra más larga
  // del encabezado (los encabezados no se parten a media palabra).
  function anchoAutomatico(c, principal) {
    const nombre = String(c.campo || "").toUpperCase();
    let w;
    if (principal) w = 220;
    else if (/TELEFONO|WHATSAPP|CELULAR/.test(nombre) || c.tipo === "telefono") w = 140;
    else if (c.tipo === "casilla") w = 90;
    else if (c.tipo === "anio" || /^(EDAD|AÑO|ANIO)$/.test(nombre.trim())) w = 76;
    else if (c.tipo === "numero") w = 96;
    else if (c.tipo === "moneda" || c.calculado === "mora") w = 124;
    else if (c.tipo === "fecha" || c.tipo === "dia") w = 112;
    else if (c.tipo === "fechaHora") w = 156;
    else if (c.tipo === "opcion") w = 150;
    else if (c.tipo === "opciones") w = 180;
    else if (c.tipo === "vinculo") w = 190;
    else if (c.tipo === "textoLargo") w = 240;
    else if (c.tipo === "correo" || c.tipo === "url") w = 200;
    else if (/ALUMNA|NOMBRE|RESPONSABLE|MAESTRA|PRENDA/.test(nombre)) w = 190;
    else w = 160;
    // Opciones: que quepa la etiqueta más larga (p. ej. «PENDIENTE DE SEGUIMIENTO»).
    if ((c.tipo === "opcion" || c.tipo === "opciones") && Array.isArray(c.opciones) && c.opciones.length) {
      const larga = Math.max(...c.opciones.map((o) => String(o.nombre || o).trim().length));
      w = Math.max(w, Math.min(280, Math.round(larga * 7.4 + 44)));
    }
    const palabras = String(c.etiqueta || "").split(/\s+/);
    const masLarga = Math.max(...palabras.map((p) => p.length));
    return Math.max(w, Math.round(masLarga * 7.6 + 34));
  }
  function anchosDe(m, columnas) {
    const guardados = (sesion.anchos || {})[m.id] || {};
    const fuera = {};
    columnas.forEach((c, i) => (fuera[c.campo] = guardados[c.campo] || anchoAutomatico(c, i === 0)));
    return fuera;
  }
  let esperaAnchos = null;
  function guardarAnchos(m, campo, px) {
    sesion.anchos = sesion.anchos || {};
    const deEsta = { ...(sesion.anchos[m.id] || {}) };
    if (px) deEsta[campo] = px;
    else delete deEsta[campo];
    sesion.anchos[m.id] = deEsta;
    clearTimeout(esperaAnchos);
    // Una sola escritura aunque se arrastren varias columnas seguidas.
    esperaAnchos = setTimeout(() => {
      api("mrAnchosGuardar", { modulo: m.id, anchos: deEsta })
        .then((r) => (sesion.anchos = r.anchos))
        .catch((e) => avisar("No se guardó el ancho: " + e.message));
    }, 800);
  }
  function textoFiltroArriba(f, v) {
    if ((f.tipo === "fecha" || f.tipo === "dia") && /^\d{4}-\d{2}-\d{2}$/.test(v)) return v.split("-").reverse().join("/");
    if (f.tipo === "mora") return "sí";
    return String(v).trim();
  }

  // «📑 Vistas»: las propias (todo lo que hay puesto: filtros, rápido,
  // orden, columnas y vista de Airtable) y las vistas de Airtable de la tabla.
  async function elegirVista(m, estadoL, columnasAhora, aplicar) {
    const vistas = ((sesion.vistas || {})[m.id] || []).slice();
    const cuerpo = crear("div", "vistas");
    let elegida = null;
    let datos = null;
    try {
      datos = await datosDeTabla(m);
    } catch (e) {
      datos = { vistasAirtable: [], vistasFuera: [] };
    }
    const estadoActual = () => ({ filtros: { ...estadoL.filtros }, filtroAvanzado: JSON.parse(JSON.stringify(estadoL.filtroAvanzado)), orden: estadoL.orden.slice(), buscar: estadoL.buscar, rapido: estadoL.rapido, columnas: columnasAhora, vistaAirtable: estadoL.vistaAirtable });
    const guardarTodas = async (texto) => {
      sesion.vistas = (await api("mrVistasGuardar", { modulo: m.id, vistas })).vistas;
      vistas.splice(0, vistas.length, ...((sesion.vistas || {})[m.id] || []));
      if (texto) avisar(texto);
      pintar();
    };
    const abrir = (v) => {
      elegida = v;
      $("modalAceptar").click();
    };
    const resumenDe = (v) => {
      const partes = [];
      if (v.vistaAirtable) partes.push(`Airtable: ${v.vistaAirtable.nombre}`);
      if (v.rapido) partes.push(v.rapido);
      const n = ((v.filtroAvanzado || {}).condiciones || []).length;
      if (n && !v.rapido) partes.push(`${n} condición${n === 1 ? "" : "es"}`);
      const legacy = Object.values(v.filtros || {}).filter(Boolean).length;
      if (legacy) partes.push(`${legacy} filtro${legacy === 1 ? "" : "s"} de arriba`);
      if (v.buscar) partes.push(`busca «${v.buscar}»`);
      if ((v.orden || []).length) partes.push("con orden");
      if ((v.columnas || []).length) partes.push(`${v.columnas.length} columnas`);
      return partes.join(" · ") || "sin filtros";
    };
    const pintar = () => {
      cuerpo.innerHTML = "";
      cuerpo.appendChild(crear("h3", "vistas-titulo", "Mis vistas"));
      if (!vistas.length) cuerpo.appendChild(crear("p", "sub", "Todavía no tienes vistas guardadas en esta sección."));
      vistas.forEach((v, i) => {
        const f = crear("div", "vista-fila");
        const info = crear("button", "vista-nombre");
        info.type = "button";
        info.appendChild(crear("b", "", "📑 " + v.nombre));
        info.appendChild(crear("small", "", resumenDe(v)));
        info.addEventListener("click", () => abrir(v));
        f.appendChild(info);
        const acciones = crear("div", "vista-acciones");
        const ren = crear("button", "btn btn-borde btn-chico", "✏️");
        ren.type = "button";
        ren.title = "Renombrar";
        ren.setAttribute("aria-label", "Renombrar " + v.nombre);
        ren.addEventListener("click", () => {
          const input = crear("input", "campo");
          input.value = v.nombre;
          input.maxLength = 60;
          const ok = crear("button", "btn btn-rosa btn-chico", "✓");
          ok.type = "button";
          ok.setAttribute("aria-label", "Guardar el nombre");
          f.innerHTML = "";
          f.appendChild(input);
          f.appendChild(ok);
          input.focus();
          const confirmar = async () => {
            const nombre = input.value.trim();
            if (!nombre) return avisar("Ponle un nombre.");
            if (vistas.some((x, j) => j !== i && x.nombre.toLowerCase() === nombre.toLowerCase())) return avisar("Ya tienes una vista con ese nombre.");
            vistas[i] = { ...v, nombre };
            try {
              await guardarTodas("✅ Vista renombrada.");
            } catch (e) {
              avisar(e.message);
            }
          };
          ok.addEventListener("click", confirmar);
          input.addEventListener("keydown", (ev) => ev.key === "Enter" && confirmar());
        });
        const act = crear("button", "btn btn-borde btn-chico", "↻");
        act.type = "button";
        act.title = "Actualizar con los filtros de ahora";
        act.setAttribute("aria-label", "Actualizar " + v.nombre + " con los filtros de ahora");
        act.addEventListener("click", async () => {
          vistas[i] = { ...estadoActual(), nombre: v.nombre };
          try {
            await guardarTodas("✅ Vista actualizada con los filtros de ahora.");
          } catch (e) {
            avisar(e.message);
          }
        });
        const x = crear("button", "btn btn-borde btn-chico", "🗑");
        x.type = "button";
        x.title = "Borrar";
        x.setAttribute("aria-label", "Borrar la vista " + v.nombre);
        x.addEventListener("click", async () => {
          vistas.splice(i, 1);
          try {
            await guardarTodas("🗑 Vista borrada.");
          } catch (e) {
            avisar(e.message);
          }
        });
        [ren, act, x].forEach((b) => acciones.appendChild(b));
        f.appendChild(acciones);
        cuerpo.appendChild(f);
      });
      const nueva = crear("div", "vista-nueva");
      const i = crear("input", "campo");
      i.placeholder = "Nombre (ej. Pruebas de este mes)";
      i.maxLength = 60;
      const g = crear("button", "btn btn-rosa btn-chico", "Guardar lo de ahora");
      g.type = "button";
      g.addEventListener("click", async () => {
        const nombre = i.value.trim();
        if (!nombre) return avisar("Ponle un nombre a la vista.");
        const nuevaVista = { ...estadoActual(), nombre };
        const pos = vistas.findIndex((v) => v.nombre.toLowerCase() === nombre.toLowerCase());
        if (pos >= 0) vistas[pos] = nuevaVista;
        else vistas.push(nuevaVista);
        try {
          await guardarTodas("✅ Vista guardada.");
        } catch (e) {
          avisar(e.message);
        }
      });
      nueva.appendChild(i);
      nueva.appendChild(g);
      cuerpo.appendChild(nueva);
      cuerpo.appendChild(crear("p", "ayuda", "Guarda lo que tienes puesto ahora: filtros de arriba, filtro rápido, «⚙ Filtrar», orden, búsqueda, columnas y vista de Airtable."));

      // Vistas de Airtable: para todas las personas, siempre al día con Airtable.
      cuerpo.appendChild(crear("h3", "vistas-titulo", "Vistas de Airtable"));
      const deAirtable = (datos && datos.vistasAirtable) || [];
      if (!deAirtable.length) cuerpo.appendChild(crear("p", "sub", datos && datos.esquema === "respaldo" ? "No se pudieron leer las vistas de Airtable (el panel usa la lista de campos guardada)." : "Esta tabla no tiene vistas compartidas en Airtable."));
      deAirtable.forEach((v) => {
        const f = crear("div", "vista-fila");
        const info = crear("button", "vista-nombre");
        info.type = "button";
        info.appendChild(crear("b", "", "🟦 " + v.nombre));
        info.appendChild(crear("small", "", (v.tipo === "grid" ? "cuadrícula" : v.tipo) + (v.columnas.length ? ` · ${v.columnas.length} columnas${v.totalVisibles > v.columnas.length ? ` (de ${v.totalVisibles} visibles)` : ""}` : " · columnas del panel")));
        const extras = leerExtrasVista(m, v.id);
        const nExtras = extras ? contarExtras(extras) : 0;
        if (nExtras) info.appendChild(crear("small", "", ` · + ${nExtras} filtro${nExtras === 1 ? "" : "s"} tuyo${nExtras === 1 ? "" : "s"}`));
        info.addEventListener("click", () =>
          abrir({ nombre: v.nombre, vistaAirtable: { id: v.id, nombre: v.nombre }, columnas: v.columnas, filtros: (extras && extras.filtros) || {}, filtroAvanzado: (extras && extras.filtroAvanzado) || { y: "and", condiciones: [] }, orden: (extras && extras.orden) || [], buscar: (extras && extras.buscar) || "", rapido: (extras && extras.rapido) || "" })
        );
        f.appendChild(info);
        cuerpo.appendChild(f);
      });
      if ((datos && datos.vistasFuera || []).length) {
        cuerpo.appendChild(crear("p", "ayuda", "No se pueden usar: " + datos.vistasFuera.map((v) => `${v.nombre} (${v.motivo.replace(/\.$/, "")})`).join("; ") + "."));
      }
    };
    pintar();
    const ok = await ventana({ titulo: "📑 Vistas", cuerpo, aceptar: "Cerrar", cancelar: "Cancelar" });
    if (ok && elegida) aplicar(elegida);
  }

  // ---------- Edición en la celda ----------
  // Mismas reglas que la ficha: el Worker manda los niveles por registro
  // (no = 🔒, direccion = 🔐 o permiso de la persona), ⚠️ pide confirmación,
  // un cambio = una escritura (mrGuardar con «antes» para el conflicto).
  const editableEnCelda = (c) => !["adjuntos", "secreto"].includes(c.tipo) && !c.calculado;
  const nivelDe = (reg, c) => (reg.niveles || {})[c.campo] || "no";

  async function guardarCelda(ctx, reg, c, valor) {
    const { m } = ctx;
    if (c.confirmar && !(await ventana({ titulo: `⚠️ Cambiar ${c.etiqueta.toLowerCase()}`, cuerpo: textoConSaltos(c.confirmar), aceptar: "Sí, cambiar" }))) return { cancelado: true };
    // En la celda el aviso no se ve: se confirma antes de guardar.
    if (c.aviso && !c.confirmar && !(await ventana({ titulo: `⚠️ ${c.etiqueta}`, cuerpo: c.aviso, aceptar: "Guardar igual" }))) return { cancelado: true };
    const r = await conClaveSiHaceFalta("Este cambio pide la Clave de Dirección.", nivelDe(reg, c) === "direccion" && !cubre(m, c), (claveDireccion) =>
      api("mrGuardar", { modulo: m.id, id: reg.id, cambios: { [c.campo]: valor }, antes: { [c.campo]: reg.campos[c.campo] ?? "" }, claveDireccion })
    );
    if (!r) return { cancelado: true };
    const nuevo = r.registros[0];
    Object.assign(reg.campos, nuevo.campos);
    if (c.extra) reg.campos[c.campo] = valor;
    reg.niveles = { ...reg.niveles, ...nuevo.niveles };
    reg.calc = nuevo.calc;
    Object.assign(ctx.nombres, r.nombres || {});
    return { ok: true };
  }

  function contenidoCelda(td, c, reg, nombres) {
    td.innerHTML = "";
    try {
      td.appendChild(celdaRegistro(c, reg, nombres));
    } catch (e) {
      console.warn("[panel] celda", c.campo, e);
      td.textContent = "—";
    }
  }

  function filaEditable(ctx, reg) {
    const { m, columnas, nombres } = ctx;
    const tr = crear("tr");
    const abrir = crear("td", "col-abrir");
    if (ctx.seleccion) {
      const sel = crear("input", "sel-fila");
      sel.type = "checkbox";
      sel.value = reg.id;
      sel.checked = ctx.seleccion.has(reg.id);
      sel.setAttribute("aria-label", "Elegir esta fila");
      sel.addEventListener("change", () => {
        if (sel.checked && ctx.seleccion.size >= 50) {
          sel.checked = false;
          return avisar("Máximo 50 filas a la vez.");
        }
        if (sel.checked) ctx.seleccion.add(reg.id);
        else ctx.seleccion.delete(reg.id);
        ctx.alElegir();
      });
      abrir.appendChild(sel);
    }
    const a = crear("a", "abrir-ficha", "↗");
    a.href = m.id === "alumnas" ? `#alumna/${reg.id}` : `#m/${m.id}/${reg.id}`;
    a.title = "Abrir la ficha";
    a.setAttribute("aria-label", "Abrir la ficha");
    abrir.appendChild(a);
    if (m.borrar && ctx.alBorrar) {
      const b = crear("button", "borrar-fila", "🗑");
      b.type = "button";
      b.title = "Borrar (queda en la Papelera 30 días)";
      b.setAttribute("aria-label", "Borrar este registro");
      b.addEventListener("click", (ev) => {
        ev.stopPropagation();
        borrarRegistros(m, [reg.id], ctx.alBorrar);
      });
      abrir.appendChild(b);
    }
    tr.appendChild(abrir);
    columnas.forEach((c, i) => {
      const td = crear("td");
      td.dataset.campo = c.campo;
      const pintar = () => {
        contenidoCelda(td, c, reg, nombres);
        const n = nivelDe(reg, c);
        const editable = editableEnCelda(c) && n !== "no";
        td.className = (editable ? "ed" + (n === "direccion" ? (cubre(m, c) ? " permiso" : " dir") : "") : "bloq" + (c.automatico ? " auto" : "")) + (i === 0 ? " col-principal" : "") + (["moneda", "numero", "anio", "mora"].includes(c.tipo) || c.calculado === "mora" ? " num" : "");
        td.tabIndex = editable ? 0 : -1;
        const completo = td.textContent.trim();
        const pista = editable ? (n === "direccion" ? (cubre(m, c) ? "Con tu permiso" : "🔐 Pide la Clave de Dirección") : "Toca para editar") : c.automatico ? `Automático: ${c.motivo || "lo calcula Airtable"}` : "Solo lectura";
        td.title = completo && completo !== "—" ? `${completo}\n${pista}` : pista;
      };
      pintar();
      let editando = false;
      const indicar = (clase, texto) => {
        td.querySelectorAll(".marca-celda").forEach((x) => x.remove());
        td.classList.remove("guardando", "guardado", "fallo");
        if (!clase) return;
        td.classList.add(clase);
        const s = crear("span", "marca-celda", texto);
        td.appendChild(s);
        if (clase === "guardado") setTimeout(() => s.remove() || td.classList.remove("guardado"), 1800);
      };
      const abrirEditor = async () => {
        const n = nivelDe(reg, c);
        if (editando || !editableEnCelda(c) || n === "no") return;
        // Casilla: un clic.
        if (c.tipo === "casilla") {
          indicar("guardando", "⏳");
          try {
            const r = await guardarCelda(ctx, reg, c, !(reg.campos[c.campo] === true));
            pintar();
            if (!r.cancelado) indicar("guardado", "✅");
          } catch (e) {
            pintar();
            indicar("fallo", "⚠️");
            td.title = e.message;
            avisar(e.message);
          }
          return;
        }
        editando = true;
        vistaActual.editando = true;
        const original = valorEditable(c, reg.campos[c.campo]);
        const el = editorDe(m, c, original, nombres);
        td.innerHTML = "";
        const caja = crear("div", "editor-celda");
        caja.appendChild(el.nodo);
        const msg = crear("div", "error-celda");
        caja.appendChild(msg);
        td.appendChild(caja);
        const conBotones = c.tipo === "vinculo" || (c.tipo === "opciones" && !c.una) || c.tipo === "textoLargo";
        let terminado = false;
        let valorForzado;
        // «🧹 Vaciar»: deja el campo sin dato (mismas reglas que editar;
        // un campo obligatorio no se vacía, lo dice el Worker).
        const vacio = ["vinculo", "opciones"].includes(c.tipo) ? [] : "";
        const tieneDato = !(original === "" || original === null || original === undefined || (Array.isArray(original) && !original.length));
        if (tieneDato) {
          const bVaciar = crear("button", "btn-enlace vaciar-celda", "🧹 Vaciar");
          bVaciar.type = "button";
          bVaciar.title = "Dejar este campo vacío";
          // mousedown: que el editor no se cierre (blur) antes del clic.
          bVaciar.addEventListener("mousedown", (ev) => ev.preventDefault());
          bVaciar.addEventListener("click", () => {
            valorForzado = vacio;
            confirmar();
          });
          caja.insertBefore(bVaciar, msg);
        }
        const cerrar = () => {
          editando = false;
          vistaActual.editando = false;
          pintar();
        };
        const confirmar = async () => {
          if (terminado) return;
          const v = valorForzado !== undefined ? valorForzado : el.valor();
          valorForzado = undefined;
          if (JSON.stringify(v) === JSON.stringify(original)) {
            terminado = true;
            return cerrar();
          }
          terminado = true;
          caja.classList.add("guardando");
          msg.textContent = "Guardando…";
          try {
            const r = await guardarCelda(ctx, reg, c, v);
            if (r.cancelado) {
              terminado = false;
              caja.classList.remove("guardando");
              msg.textContent = "";
              return;
            }
            cerrar();
            indicar("guardado", "✅");
          } catch (e) {
            // Se queda abierto con lo escrito y el motivo.
            terminado = false;
            caja.classList.remove("guardando");
            caja.classList.add("fallo");
            msg.textContent = "⚠️ " + e.message;
            if (e.datos && e.datos.registros && e.datos.registros[0]) {
              Object.assign(reg.campos, e.datos.registros[0].campos);
              reg.niveles = { ...reg.niveles, ...e.datos.registros[0].niveles };
            }
          }
        };
        const cancelar = () => {
          terminado = true;
          cerrar();
          td.focus();
        };
        if (conBotones) {
          const b = crear("div", "botones-celda");
          const ok = crear("button", "btn btn-rosa btn-chico", "✓");
          ok.type = "button";
          ok.setAttribute("aria-label", "Guardar");
          ok.addEventListener("click", confirmar);
          const x = crear("button", "btn btn-borde btn-chico", "✕");
          x.type = "button";
          x.setAttribute("aria-label", "Cancelar");
          x.addEventListener("click", cancelar);
          b.appendChild(ok);
          b.appendChild(x);
          caja.appendChild(b);
        }
        const input = el.nodo.matches("input,select,textarea") ? el.nodo : el.nodo.querySelector("input,select,textarea");
        if (input) {
          input.focus();
          input.addEventListener("keydown", (ev) => {
            if (ev.key === "Escape") {
              ev.preventDefault();
              cancelar();
            } else if (ev.key === "Enter" && !(input.tagName === "TEXTAREA" && !ev.ctrlKey) && c.tipo !== "vinculo") {
              ev.preventDefault();
              confirmar();
            }
          });
          if (!conBotones) {
            if (input.tagName === "SELECT") input.addEventListener("change", confirmar);
            input.addEventListener("blur", () => setTimeout(() => !terminado && document.activeElement && !caja.contains(document.activeElement) && confirmar(), 120));
          }
        }
      };
      td.addEventListener("click", (ev) => {
        if (ev.target.closest(".editor-celda")) return;
        abrirEditor();
      });
      td.addEventListener("keydown", (ev) => {
        if (editando || ev.target !== td) return;
        if (ev.key === "Enter" || ev.key === "F2") {
          ev.preventDefault();
          abrirEditor();
          return;
        }
        // Flechas: moverse entre celdas.
        const mover = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[ev.key];
        if (!mover) return;
        ev.preventDefault();
        const celdas = [...tr.children];
        const col = celdas.indexOf(td);
        const filaDestino = mover[0] === 0 ? tr : mover[0] > 0 ? tr.nextElementSibling : tr.previousElementSibling;
        if (!filaDestino) return;
        const destino = filaDestino.children[col + mover[1]];
        if (destino && destino.tabIndex >= 0) destino.focus();
      });
      tr.appendChild(td);
    });
    return tr;
  }

  // ---------- Fila nueva en la cuadrícula (2026-12-02) ----------
  // Se llena celda por celda con los mismos editores de la edición en línea
  // (aquí solo cambian el valor en la página) y se crea con «✓ Guardar» en UNA
  // escritura (mrGuardar sin id), así los obligatorios se revisan juntos.
  // Lo que no se puede escribir al crear (fórmulas, lookups, automáticos…)
  // se ve bloqueado y nunca se manda. Los archivos se suben al terminar de
  // crear (Airtable necesita el registro).
  const vacioValor = (v) => v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);

  function filaBorrador(ctx, b, { consulta, conFiltro = {}, alTerminar }) {
    const { m, columnas, nombres } = ctx;
    const tr = crear("tr", "fila-borrador");
    const trAviso = crear("tr", "aviso-borrador");
    const tdAviso = crear("td", "");
    tdAviso.colSpan = columnas.length + 1;
    trAviso.appendChild(tdAviso);
    const nivel = (c) => b.niveles[c.campo] || "no";
    const obligatorio = (c) => (m.obligatorios || []).includes(c.campo) && nivel(c) !== "no";
    const pintarAviso = (texto = "", error = false) => {
      tdAviso.innerHTML = "";
      const filtro = Object.keys(conFiltro).filter((n) => !vacioValor(b.campos[n]));
      const partes = [];
      if (texto) partes.push(crear("span", error ? "error-fila" : "", texto));
      else {
        partes.push(crear("span", "", "Fila nueva: toca cada celda para llenarla y luego «✓ Guardar»."));
        if (filtro.length) partes.push(crear("span", "con-filtro", ` Nace con lo del filtro: ${filtro.map((n) => `${conFiltro[n]} = ${formatear(columnas.find((c) => c.campo === n) || m.campos.find((c) => c.campo === n) || { campo: n, tipo: "texto" }, b.campos[n], nombres)}`).join(" · ")}.`));
        const fuera = filtro.filter((n) => !columnas.some((c) => c.campo === n));
        if (fuera.length) partes.push(crear("span", "ayuda", " (algunos no están en las columnas de esta vista)"));
      }
      partes.forEach((p) => tdAviso.appendChild(p));
    };

    // Columna de la casilla: ✓ Guardar y ✕ Descartar.
    const tdAcc = crear("td", "col-abrir");
    const cajaAcc = crear("div", "acciones-borrador");
    const bOk = crear("button", "btn btn-rosa btn-chico", "✓");
    bOk.type = "button";
    bOk.title = "Guardar el registro nuevo";
    bOk.setAttribute("aria-label", "Guardar el registro nuevo");
    const bX = crear("button", "btn btn-borde btn-chico", "✕");
    bX.type = "button";
    bX.title = "Descartar la fila nueva";
    bX.setAttribute("aria-label", "Descartar la fila nueva");
    cajaAcc.appendChild(bOk);
    cajaAcc.appendChild(bX);
    tdAcc.appendChild(cajaAcc);
    tr.appendChild(tdAcc);

    const celdas = new Map();
    columnas.forEach((c, i) => {
      const td = crear("td");
      td.dataset.campo = c.campo;
      celdas.set(c.campo, td);
      const n = nivel(c);
      const esArchivo = c.tipo === "adjuntos" && n !== "no";
      const editable = (editableEnCelda(c) && n !== "no") || esArchivo;
      const pintar = () => {
        td.innerHTML = "";
        const v = b.campos[c.campo];
        if (esArchivo) {
          const lista = b.archivos[c.campo] || [];
          td.textContent = lista.length ? `📎 ${lista.map((f) => f.name).join(", ")}` : "📎 Adjuntar";
        } else if (!editable) td.textContent = "🔒";
        else if (vacioValor(v)) td.appendChild(crear("span", "placeholder-celda", obligatorio(c) ? "obligatorio *" : ""));
        else contenidoCelda(td, c, { campos: b.campos, niveles: b.niveles, calc: {} }, nombres);
        td.className = (editable ? "ed" + (n === "direccion" ? (cubre(m, c) ? " permiso" : " dir") : "") : "bloq" + (c.automatico || c.calculado ? " auto" : "")) + (i === 0 ? " col-principal" : "") + (obligatorio(c) && vacioValor(v) ? " falta" : "");
        td.tabIndex = editable ? 0 : -1;
        td.title = editable
          ? esArchivo
            ? "Elige el archivo: se sube al guardar el registro"
            : n === "direccion"
              ? cubre(m, c) ? "Con tu permiso" : "🔐 Pide la Clave de Dirección"
              : obligatorio(c) ? "Obligatorio · toca para llenar" : "Toca para llenar"
          : c.automatico || c.calculado ? "Automático: lo llena Airtable, no se escribe al crear" : "No se llena al crear desde el panel";
      };
      pintar();
      let abierto = false;
      const abrir = () => {
        if (abierto || !editable || b.guardando) return;
        if (esArchivo) {
          const input = crear("input");
          input.type = "file";
          input.multiple = true;
          input.accept = "image/*,.heic,.heif,.pdf,application/pdf";
          input.addEventListener("change", () => {
            const lista = [...(input.files || [])].filter((f) => {
              if (f.size > 5 * 1024 * 1024) avisar(`«${f.name}» pesa más de 5 MB.`);
              return f.size <= 5 * 1024 * 1024;
            });
            b.archivos[c.campo] = lista;
            pintar();
          });
          input.click();
          return;
        }
        if (c.tipo === "casilla") {
          b.campos[c.campo] = !(b.campos[c.campo] === true);
          pintar();
          pintarAviso();
          return;
        }
        abierto = true;
        const original = valorEditable(c, b.campos[c.campo]);
        const el = editorDe(m, c, original, nombres);
        td.innerHTML = "";
        const caja = crear("div", "editor-celda");
        caja.appendChild(el.nodo);
        td.appendChild(caja);
        const conBotones = c.tipo === "vinculo" || (c.tipo === "opciones" && !c.una) || c.tipo === "textoLargo";
        let listo = false;
        const cerrar = (guardar) => {
          if (listo) return;
          listo = true;
          abierto = false;
          if (guardar) {
            const v = el.valor();
            if (vacioValor(v)) delete b.campos[c.campo];
            else b.campos[c.campo] = v;
          }
          pintar();
          pintarAviso();
        };
        if (conBotones) {
          const bb = crear("div", "botones-celda");
          const ok = crear("button", "btn btn-rosa btn-chico", "✓");
          ok.type = "button";
          ok.setAttribute("aria-label", "Listo");
          ok.addEventListener("click", () => cerrar(true));
          const x = crear("button", "btn btn-borde btn-chico", "✕");
          x.type = "button";
          x.setAttribute("aria-label", "Cancelar");
          x.addEventListener("click", () => cerrar(false));
          bb.appendChild(ok);
          bb.appendChild(x);
          caja.appendChild(bb);
        }
        const input = el.nodo.matches("input,select,textarea") ? el.nodo : el.nodo.querySelector("input,select,textarea");
        if (input) {
          input.focus();
          input.addEventListener("keydown", (ev) => {
            if (ev.key === "Escape") {
              ev.preventDefault();
              cerrar(false);
              td.focus();
            } else if (ev.key === "Enter" && !(input.tagName === "TEXTAREA" && !ev.ctrlKey) && c.tipo !== "vinculo") {
              ev.preventDefault();
              cerrar(true);
              // Enter pasa a la siguiente celda que se puede llenar.
              let sig = td.nextElementSibling;
              while (sig && sig.tabIndex < 0) sig = sig.nextElementSibling;
              if (sig) sig.focus();
            }
          });
          if (!conBotones) {
            if (input.tagName === "SELECT") input.addEventListener("change", () => cerrar(true));
            input.addEventListener("blur", () => setTimeout(() => !listo && document.activeElement && !caja.contains(document.activeElement) && cerrar(true), 120));
          }
        }
      };
      td.addEventListener("click", (ev) => {
        if (ev.target.closest(".editor-celda")) return;
        abrir();
      });
      td.addEventListener("keydown", (ev) => {
        if (abierto || ev.target !== td) return;
        if (ev.key === "Enter" || ev.key === "F2") {
          ev.preventDefault();
          abrir();
        }
      });
      tr.appendChild(td);
    });
    pintarAviso();

    const terminar = (reg, cumple) => {
      tr.remove();
      trAviso.remove();
      alTerminar(reg, cumple);
    };
    bX.addEventListener("click", async () => {
      const algo = Object.keys(b.campos).some((n) => !vacioValor(b.campos[n]) && !Object.prototype.hasOwnProperty.call(conFiltro, n)) || Object.values(b.archivos).some((l) => l.length);
      if (algo && !(await ventana({ titulo: "Descartar la fila nueva", cuerpo: "Lo que llenaste en esta fila no se guarda.", aceptar: "Descartar" }))) return;
      terminar(null);
    });
    bOk.addEventListener("click", async () => {
      if (b.guardando) return;
      // Solo lo que se puede escribir al crear; nada vacío.
      const cambios = {};
      Object.entries(b.campos).forEach(([n, v]) => {
        if ((b.niveles[n] || "no") !== "no" && !vacioValor(v)) cambios[n] = v;
      });
      const faltan = (m.obligatorios || []).filter((n) => (b.niveles[n] || "no") !== "no" && vacioValor(cambios[n]));
      if (faltan.length) {
        const etq = faltan.map((n) => (columnas.find((c) => c.campo === n) || m.campos.find((c) => c.campo === n) || { etiqueta: n }).etiqueta);
        const noVisibles = faltan.filter((n) => !celdas.has(n));
        celdas.forEach((td, n) => td.classList.toggle("falta", faltan.includes(n)));
        return pintarAviso(`⚠️ Falta: ${etq.join(", ")}.` + (noVisibles.length ? " Algunos no están en las columnas de esta vista: agrégalos con «▦ Columnas» o usa la ficha (botón ↗ «Nuevo» en celular)." : ""), true);
      }
      if (!Object.keys(cambios).length && !m.crearVacio) return pintarAviso("⚠️ Llena al menos un dato.", true);
      const defDe = (n) => columnas.find((c) => c.campo === n) || m.campos.find((c) => c.campo === n) || { campo: n, extra: true };
      const pideDireccion = !tengoPermiso(`${m.id}.crear`) || Object.keys(cambios).some((n) => b.niveles[n] === "direccion" && !cubre(m, defDe(n)));
      b.guardando = true;
      bOk.disabled = true;
      tr.classList.add("guardando");
      pintarAviso("Guardando…");
      let r;
      try {
        r = await conClaveSiHaceFalta("Crear registros en esta tabla pide tu permiso «Crear registros» o la Clave de Dirección.", pideDireccion, (claveDireccion) =>
          api("mrGuardar", { modulo: m.id, cambios, consulta: consulta(), claveDireccion })
        );
      } catch (e) {
        // No se guardó: la fila se queda con lo escrito y el motivo.
        b.guardando = false;
        bOk.disabled = false;
        tr.classList.remove("guardando");
        if (e.datos && e.datos.campo && celdas.has(e.datos.campo)) celdas.get(e.datos.campo).classList.add("falta");
        return pintarAviso("⚠️ No se guardó: " + e.message, true);
      }
      b.guardando = false;
      bOk.disabled = false;
      tr.classList.remove("guardando");
      if (!r) return pintarAviso();
      const reg = r.registros[0];
      Object.assign(nombres, r.nombres || {});
      // Archivos: se suben ya con el registro creado.
      const pendientes = Object.entries(b.archivos).flatMap(([campo, lista]) => lista.map((f) => ({ campo, f })));
      let fallaron = 0;
      for (const { campo, f } of pendientes) {
        try {
          const base64 = await new Promise((resolve, reject) => {
            const lector = new FileReader();
            lector.onload = () => resolve(String(lector.result).split(",")[1] || "");
            lector.onerror = () => reject(new Error("No se pudo leer el archivo."));
            lector.readAsDataURL(f);
          });
          await api("mrSubirAdjunto", { modulo: m.id, id: reg.id, campo, archivoBase64: base64, nombre: f.name });
        } catch (e) {
          fallaron++;
        }
      }
      avisar(fallaron ? `✅ Creado, pero ${fallaron} archivo${fallaron === 1 ? "" : "s"} no se subi${fallaron === 1 ? "ó" : "eron"}: súbelo${fallaron === 1 ? "" : "s"} desde la ficha.` : r.cumpleFiltro === false ? "✅ Creado. ⚠️ No cumple el filtro de esta vista." : "✅ Creado.");
      terminar(reg, r.cumpleFiltro);
    });
    return { tr, trAviso };
  }

  // Celular: la tarjeta abre la ficha; «✏️» abre un editor pequeño con los
  // campos de la lista (lo cambiado se guarda en UNA escritura).
  function tarjetaMovilEditable(ctx, reg) {
    const { m, columnas, nombres } = ctx;
    const caja = crear("div", "fila-movil-caja");
    const { fm } = filaRegistro(m, columnas, reg, nombres);
    caja.appendChild(fm);
    const editables = columnas.filter((c) => editableEnCelda(c) && nivelDe(reg, c) !== "no");
    if (editables.length) {
      const b = crear("button", "editar-movil", "✏️");
      b.type = "button";
      b.setAttribute("aria-label", "Editar aquí");
      b.addEventListener("click", async () => {
        const cuerpo = crear("div", "ficha");
        const entradas = new Map();
        editables.forEach((c) => {
          const d = crear("div", "ficha-campo");
          const n = nivelDe(reg, c);
          d.appendChild(crear("label", "etiqueta", c.etiqueta + (n === "direccion" ? (cubre(m, c) ? " 🔓" : " 🔐") : "")));
          const original = valorEditable(c, reg.campos[c.campo]);
          const el = editorDe(m, c, original, nombres);
          entradas.set(c.campo, { c, el, original, n });
          d.appendChild(el.nodo);
          if (c.aviso) d.appendChild(crear("span", "aviso-campo", "⚠️ " + c.aviso));
          cuerpo.appendChild(d);
        });
        vistaActual.editando = true;
        const guardar = await ventana({
          titulo: "✏️ Editar",
          cuerpo,
          aceptar: "Guardar",
          alAceptar: () => {
            const cambios = {};
            entradas.forEach(({ el, original }, campo) => {
              const v = el.valor();
              if (JSON.stringify(v) !== JSON.stringify(original)) cambios[campo] = v;
            });
            return cambios;
          },
        });
        vistaActual.editando = false;
        if (!guardar || !Object.keys(guardar).length) return;
        const conf = [...entradas.values()].filter((x) => guardar[x.c.campo] !== undefined && x.c.confirmar);
        for (const x of conf) if (!(await ventana({ titulo: `⚠️ Cambiar ${x.c.etiqueta.toLowerCase()}`, cuerpo: textoConSaltos(x.c.confirmar), aceptar: "Sí, cambiar" }))) return;
        const pide = [...entradas.values()].some((x) => guardar[x.c.campo] !== undefined && x.n === "direccion" && !cubre(m, x.c));
        const antes = Object.fromEntries(Object.keys(guardar).map((k) => [k, reg.campos[k] ?? ""]));
        try {
          const r = await conClaveSiHaceFalta("Algunos de estos cambios piden la Clave de Dirección.", pide, (claveDireccion) => api("mrGuardar", { modulo: m.id, id: reg.id, cambios: guardar, antes, claveDireccion }));
          if (!r) return;
          Object.assign(reg.campos, r.registros[0].campos);
          Object.keys(guardar).forEach((k) => columnas.find((c) => c.campo === k && c.extra) && (reg.campos[k] = guardar[k]));
          reg.niveles = { ...reg.niveles, ...r.registros[0].niveles };
          Object.assign(nombres, r.nombres || {});
          caja.replaceWith(tarjetaMovilEditable(ctx, reg));
          avisar("✅ Guardado.");
        } catch (e) {
          avisar("⚠️ " + e.message);
        }
      });
      caja.appendChild(b);
    }
    return caja;
  }

  // «▦ Columnas»: elegir qué campos se ven en la lista (guardado por persona).
  // «▦ Columnas»: todas las que quieras (sin límite), con buscador, «Mostrar
  // todas» / «Ocultar todas» y arrastrar para ordenar. Por persona y tabla;
  // con una vista de Airtable abierta, por vista.
  async function elegirColumnas(m, estadoL, enPantalla) {
    const vista = estadoL && estadoL.vistaAirtable;
    let d;
    try {
      d = await api("mrColumnas", { modulo: m.id, ...(vista ? { vista: vista.id } : {}) });
    } catch (e) {
      return avisar(e.message);
    }
    const disponibles = d.campos.filter((c) => c.filtrable !== false || c.tipo === "boton");
    const porNombre = new Map(disponibles.map((c) => [c.campo, c]));
    // Orden: lo que se ve ahora primero (en su orden), luego el resto como en Airtable.
    const visibles = (enPantalla || []).filter((n) => porNombre.has(n));
    const orden = [...visibles, ...disponibles.map((c) => c.campo).filter((n) => !visibles.includes(n))];
    const marcadas = new Set(visibles);
    const cuerpo = crear("div", "columnas-elegir");
    cuerpo.appendChild(crear("p", "sub", `${vista ? `Para la vista de Airtable «${vista.nombre}». ` : ""}Marca las que quieres ver y arrástralas (⠿) para ordenarlas. Solo cambia tu vista.`));
    const arriba = crear("div", "columnas-arriba");
    const buscarCol = crear("input", "campo");
    buscarCol.type = "search";
    buscarCol.placeholder = "🔎 Buscar un campo…";
    const todas = crear("button", "btn btn-borde btn-chico", "Mostrar todas");
    todas.type = "button";
    const ninguna = crear("button", "btn btn-borde btn-chico", "Ocultar todas");
    ninguna.type = "button";
    const cuenta = crear("span", "sub columnas-cuenta");
    [buscarCol, todas, ninguna, cuenta].forEach((x) => arriba.appendChild(x));
    cuerpo.appendChild(arriba);
    const lista = crear("div", "columnas-lista");
    cuerpo.appendChild(lista);
    const contar = () => (cuenta.textContent = `${marcadas.size} de ${orden.length}`);
    let arrastrada = null;
    const pintar = () => {
      lista.innerHTML = "";
      const t = sinTildes(buscarCol.value.trim());
      orden.forEach((nombre) => {
        const c = porNombre.get(nombre);
        const fila = crear("div", "columna-fila" + (marcadas.has(nombre) ? " marcada" : ""));
        fila.draggable = !t;
        fila.dataset.campo = nombre;
        const asa = crear("span", "asa", "⠿");
        asa.title = "Arrastra para ordenar";
        const l = crear("label", "casilla");
        const chk = crear("input");
        chk.type = "checkbox";
        chk.checked = marcadas.has(nombre);
        chk.addEventListener("change", () => {
          if (chk.checked) marcadas.add(nombre);
          else marcadas.delete(nombre);
          fila.classList.toggle("marcada", chk.checked);
          contar();
        });
        l.appendChild(chk);
        l.appendChild(document.createTextNode(" " + textoCampo(c)));
        fila.appendChild(asa);
        fila.appendChild(l);
        // Botones de flecha: ordenar también en celular (sin arrastrar).
        const sube = crear("button", "btn-enlace mover-col", "▲");
        sube.type = "button";
        sube.setAttribute("aria-label", "Subir " + c.etiqueta);
        sube.addEventListener("click", () => mover(nombre, -1));
        const baja = crear("button", "btn-enlace mover-col", "▼");
        baja.type = "button";
        baja.setAttribute("aria-label", "Bajar " + c.etiqueta);
        baja.addEventListener("click", () => mover(nombre, 1));
        fila.appendChild(sube);
        fila.appendChild(baja);
        fila.hidden = Boolean(t) && !sinTildes(textoCampo(c)).includes(t);
        fila.addEventListener("dragstart", (ev) => {
          arrastrada = nombre;
          fila.classList.add("arrastrando");
          ev.dataTransfer.effectAllowed = "move";
        });
        fila.addEventListener("dragend", () => fila.classList.remove("arrastrando"));
        fila.addEventListener("dragover", (ev) => {
          ev.preventDefault();
          fila.classList.add("destino");
        });
        fila.addEventListener("dragleave", () => fila.classList.remove("destino"));
        fila.addEventListener("drop", (ev) => {
          ev.preventDefault();
          if (!arrastrada || arrastrada === nombre) return;
          orden.splice(orden.indexOf(arrastrada), 1);
          orden.splice(orden.indexOf(nombre), 0, arrastrada);
          arrastrada = null;
          pintar();
        });
        lista.appendChild(fila);
      });
      contar();
    };
    const mover = (nombre, paso) => {
      const i = orden.indexOf(nombre);
      const j = i + paso;
      if (j < 0 || j >= orden.length) return;
      [orden[i], orden[j]] = [orden[j], orden[i]];
      pintar();
    };
    buscarCol.addEventListener("input", pintar);
    // «Mostrar/Ocultar todas» respetan el buscador: solo las que se ven.
    todas.addEventListener("click", () => {
      lista.querySelectorAll(".columna-fila:not([hidden])").forEach((f) => marcadas.add(f.dataset.campo));
      pintar();
    });
    ninguna.addEventListener("click", () => {
      lista.querySelectorAll(".columna-fila:not([hidden])").forEach((f) => marcadas.delete(f.dataset.campo));
      pintar();
    });
    const restablecer = crear("button", "btn-enlace", vista ? "Volver a las columnas de la vista" : "Volver a las columnas de siempre");
    restablecer.type = "button";
    let restablecida = false;
    restablecer.addEventListener("click", () => {
      restablecida = true;
      $("modalAceptar").click();
    });
    cuerpo.appendChild(restablecer);
    pintar();
    const elegidas = await ventana({
      titulo: "▦ Columnas",
      cuerpo,
      aceptar: "Guardar",
      alAceptar: () => {
        if (restablecida) return [];
        const lasMarcadas = orden.filter((n) => marcadas.has(n));
        if (!lasMarcadas.length) return (avisar("Elige al menos una columna."), false);
        return lasMarcadas;
      },
    });
    if (!elegidas) return;
    const deSiempre = d.campos.filter((c) => c.enLista).map((c) => c.campo);
    const iguales = !vista && elegidas.length === deSiempre.length && elegidas.every((x, i) => x === deSiempre[i]);
    try {
      const r = await api("mrColumnasGuardar", { modulo: m.id, columnas: iguales ? [] : elegidas, ...(vista ? { vista: vista.id } : {}) });
      sesion.columnas = r.columnas;
      if (!vista) {
        const e = leerEstadoLista(m);
        if (e) guardarEstadoLista(m, { ...e, columnas: null });
      }
      enrutar();
    } catch (e) {
      avisar(e.message);
    }
  }

  // Un link (fórmula con wa.me, botón de Airtable): se toca para abrirlo en
  // una pestaña nueva. Devuelve null si el valor no es un link.
  function nodoEnlace(c, v) {
    const url = typeof v === "string" ? v.trim() : "";
    if (!/^https?:\/\/\S+$/i.test(url)) return null;
    const wa = /^https:\/\/(wa\.me|api\.whatsapp\.com)\//i.test(url);
    const a = crear("a", c.tipo === "boton" ? "btn-airtable" : "enlace enlace-valor", c.tipo === "boton" ? `${wa ? "💬" : "🔗"} ${c.etiqueta}` : wa ? "💬 Abrir WhatsApp" : "🔗 Abrir link");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener";
    a.title = url.length > 300 ? url.slice(0, 300) + "…" : url;
    a.addEventListener("click", (ev) => ev.stopPropagation());
    return a;
  }

  // Una fila de lista (tabla en computadora, botón en celular).
  function celdaRegistro(c, reg, nombres) {
    const v = reg.campos[c.campo];
    const enlace = nodoEnlace(c, v);
    if (enlace) return enlace;
    if (c.tipo === "boton") return document.createTextNode("—");
    if (c.tipo === "opcion" && v) return chip(nombreOpcion(v));
    if (c.calculado === "mora" && reg.calc && reg.calc.mora) {
      const s = crear("span", "", quetzales(reg.calc.total));
      s.appendChild(crear("span", "chip c-rojo chip-mini", "mora"));
      return s;
    }
    return document.createTextNode(formatear(c, v, nombres, reg.calc || {}));
  }
  function filaRegistro(m, columnas, reg, nombres) {
    const ir = () => (location.hash = m.id === "alumnas" ? `#alumna/${reg.id}` : `#m/${m.id}/${reg.id}`);
    const tr = crear("tr");
    columnas.forEach((c) => {
      const td = crear("td");
      td.appendChild(celdaRegistro(c, reg, nombres));
      if (["moneda", "numero", "anio"].includes(c.tipo)) td.className = "num";
      td.title = td.textContent;
      tr.appendChild(td);
    });
    tr.addEventListener("click", ir);
    const fm = crear("button", "fila-movil");
    fm.type = "button";
    const arriba = crear("div", "arriba");
    arriba.appendChild(crear("b", "", formatear(columnas[0], reg.campos[columnas[0].campo], nombres, reg.calc)));
    const estadoCol = columnas.find((c) => c.campo === "ESTADO" || c.campo === "ESTADO REVISION");
    if (estadoCol && reg.campos[estadoCol.campo]) arriba.appendChild(chip(nombreOpcion(reg.campos[estadoCol.campo])));
    fm.appendChild(arriba);
    // Cada dato entero en su renglón (una fecha, un teléfono o un monto nunca
    // se parten); si un dato no cabe en la tarjeta, se corta con «…».
    const datos = crear("small", "datos-movil");
    columnas.slice(1).filter((c) => c !== estadoCol).map((c) => formatear(c, reg.campos[c.campo], nombres, reg.calc || {})).filter((x) => x !== "—").forEach((x, i) => {
      if (i) datos.appendChild(document.createTextNode(" · "));
      const d = crear("span", "dato", x);
      d.title = x;
      datos.appendChild(d);
    });
    fm.appendChild(datos);
    fm.addEventListener("click", ir);
    return { tr, fm };
  }
  // Tabla corta dentro de una ficha (abonos de un pago especial, pagos
  // especiales de una alumna). sinCampo: la columna que ya se sabe.
  function tablaRegistros(m, registros, nombres, { sinCampo = "", vacio = "No hay nada todavía." } = {}) {
    const caja = crear("div");
    if (!registros.length) {
      caja.appendChild(crear("div", "vacio", vacio));
      return caja;
    }
    const columnas = m.campos.filter((c) => c.enLista && c.campo !== sinCampo);
    const tabla = crear("table");
    const thead = crear("thead");
    const trh = crear("tr");
    columnas.forEach((c) => trh.appendChild(crear("th", "", c.etiqueta)));
    thead.appendChild(trh);
    tabla.appendChild(thead);
    const tbody = crear("tbody");
    const movil = crear("div", "lista-movil");
    registros.forEach((reg) => {
      const { tr, fm } = filaRegistro(m, columnas, reg, nombres);
      tbody.appendChild(tr);
      movil.appendChild(fm);
    });
    tabla.appendChild(tbody);
    const desliza = crear("div", "tabla-scroll tabla-corta");
    desliza.appendChild(tabla);
    caja.appendChild(desliza);
    caja.appendChild(movil);
    return caja;
  }

  // ---------- Ficha (ver, editar, crear) ----------
  // Pinta la ficha de un registro dentro de "caja". registro trae campos,
  // niveles (quién edita cada campo en ESTE registro), calc y los nombres.
  function pintarFicha(caja, m, estado, opciones = {}) {
    const { alGuardar, creando = false, prellenado = {} } = opciones;
    const nivel = (c) => (creando ? m.nivelesAlCrear[c.campo] : (estado.registro.niveles || {})[c.campo]) || "no";

    const pintarLectura = () => {
      vistaActual.editando = false;
      caja.innerHTML = "";
      const reg = estado.registro;
      m.campos.forEach((c) => {
        if (c.campo === m.titulo) return; // ya es el título de la ficha
        const d = crear("div", "ficha-campo");
        const et = crear("span", "etiqueta", c.etiqueta);
        const n = nivel(c);
        if (n !== "recepcion") et.appendChild(crear("span", "candado", etiquetaCandado(m, c, n)));
        d.appendChild(et);
        const v = reg.campos[c.campo];
        if (c.tipo === "url" && v) {
          const a = crear("a", "valor enlace", v);
          a.href = v;
          a.target = "_blank";
          a.rel = "noopener";
          d.appendChild(a);
        } else if (c.tipo === "adjuntos") {
          d.appendChild(cajaAdjuntos(m, c, reg, n !== "no"));
        } else if (c.tipo === "secreto") {
          d.appendChild(cajaSecreto(m, c, reg));
        } else if (c.tipo === "vinculo" && c.vinculo === "alumnas" && Array.isArray(v) && v.length) {
          const s = crear("span", "valor");
          v.forEach((id, i) => {
            const a = crear("a", "enlace", estado.nombres[id] || "Alumna");
            a.href = `#alumna/${id}`;
            s.appendChild(a);
            if (i < v.length - 1) s.appendChild(document.createTextNode(", "));
          });
          d.appendChild(s);
        } else if (c.tipo === "opcion" && v) {
          d.appendChild(chip(nombreOpcion(v)));
        } else {
          d.appendChild(nodoEnlace(c, v) || crear("span", "valor", formatear(c, v, estado.nombres, reg.calc || {})));
        }
        if (c.ayuda) d.appendChild(crear("span", "ayuda", c.ayuda));
        // Un dato que viene de otra ficha (el NIT de la alumna): enlace para cambiarlo allá.
        const idOrigen = c.editarEn && (reg.campos[c.editarEn] || [])[0];
        if (idOrigen) {
          const a = crear("a", "enlace enlace-chico", "✏️ Cambiarlo en la ficha de la alumna →");
          a.href = `#alumna/${idOrigen}?pestana=datos`;
          d.appendChild(a);
        }
        caja.appendChild(d);
      });
      const botones = crear("div", "ficha-botones");
      if (m.campos.some((c) => nivel(c) !== "no" && c.tipo !== "adjuntos")) {
        const e = crear("button", "btn btn-borde", "✏️ Editar");
        e.type = "button";
        e.addEventListener("click", () => pintarEdicion());
        botones.appendChild(e);
      }
      if (m.id === "pagos" && nombreOpcion(reg.campos.ESTADO) !== "PAGADO" && !reg.campos.LINK_PAGO) {
        const g = crear("button", "btn btn-rosa", "💳 Generar link de pago");
        g.type = "button";
        g.addEventListener("click", async () => {
          g.disabled = true;
          g.textContent = "Generando… (unos segundos)";
          try {
            const r = await api("mrGenerarLink", { id: reg.id });
            estado.registro = r.registros[0];
            Object.assign(estado.nombres, r.nombres);
            avisar(r.generando ? "El link se está generando; actualiza en unos segundos." : "✅ Link de pago listo.");
            pintarLectura();
          } catch (e) {
            avisar(e.message);
            g.disabled = false;
            g.textContent = "💳 Generar link de pago";
          }
        });
        botones.appendChild(g);
      }
      // Clase de prueba: mandar el reporte de la maestra a la familia (marca
      // «ENVIAR»; la automatización manda el WhatsApp).
      if (m.id === "pruebas" && reg.campos["REPORTE YA ENVIADO"] !== true) {
        const r = crear("button", "btn btn-rosa", "📄 Mandar reporte a la familia");
        r.type = "button";
        r.addEventListener("click", async () => {
          const ok = await ventana({
            titulo: "📄 Mandar reporte",
            cuerpo: `Se manda por WhatsApp al ${reg.campos.TELEFONO || "teléfono de la ficha"} con lo que llenó la maestra (sin los comentarios internos).`,
            aceptar: "Mandar",
          });
          if (!ok) return;
          r.disabled = true;
          try {
            await api("mrMandarReportePrueba", { id: reg.id });
            avisar("✅ Se está mandando. En un momento queda «Reporte enviado».");
          } catch (e) {
            avisar(e.message);
            r.disabled = false;
          }
        });
        botones.appendChild(r);
      }
      if (m.id === "prospectos" && /^https:\/\//.test(String(reg.campos["LINK WHATSAPP"] || ""))) {
        const w = crear("a", "btn btn-borde", "💬 Abrir WhatsApp");
        w.href = reg.campos["LINK WHATSAPP"];
        w.target = "_blank";
        w.rel = "noopener";
        botones.appendChild(w);
      }
      if (m.borrar) {
        const b = crear("button", "btn btn-peligro", "🗑 Borrar");
        b.type = "button";
        b.addEventListener("click", borrar);
        botones.appendChild(b);
      }
      // Botones de Airtable (todos abren un link, casi siempre WhatsApp con el
      // mensaje listo): aquí con su mismo nombre, sin pedir clave.
      if ((reg.botones || []).length) {
        const sec = crear("div", "botones-airtable");
        sec.appendChild(crear("span", "etiqueta", "🔘 Botones de Airtable"));
        const fila = crear("div", "botones-airtable-lista");
        reg.botones.forEach((b) => {
          const a = nodoEnlace({ tipo: "boton", etiqueta: b.campo }, b.url);
          if (a) fila.appendChild(a);
          else {
            const x = crear("span", "btn-airtable sin-link", b.campo);
            x.title = "Sin link: le falta un dato en Airtable (por ejemplo el teléfono).";
            fila.appendChild(x);
          }
        });
        sec.appendChild(fila);
        // Arriba de la ficha (debajo del buscador de campos), a la vista.
        caja.insertBefore(sec, caja.firstChild);
      }
      if (botones.children.length) caja.appendChild(botones);
      // Buscador de campos (arriba) y «📂 Más campos» (abajo).
      caja.insertBefore(buscadorCampos(caja, () => mas.abrir()), caja.firstChild);
      caja.appendChild(mas.nodo());
    };
    const mas = seccionMasCampos(m, () => estado.registro.id);

    const pintarEdicion = () => {
      vistaActual.editando = true;
      caja.innerHTML = "";
      const reg = estado.registro;
      const entradas = new Map();
      m.campos.forEach((c) => {
        if (c.campo === m.titulo && m.id === "pagos") return;
        const n = nivel(c);
        const d = crear("div", "ficha-campo");
        d.appendChild(crear("label", "etiqueta", c.etiqueta + (n === "direccion" ? " 🔐" : "") + (creando && (m.obligatorios || []).includes(c.campo) ? " *" : "")));
        const original = creando ? valorEditable(c, prellenado[c.campo]) : valorEditable(c, reg.campos[c.campo]);
        if (n === "no" || c.tipo === "adjuntos") {
          if (creando) return; // al crear solo se ve lo que se llena
          d.appendChild(crear("span", "valor", formatear(c, reg.campos[c.campo], estado.nombres, reg.calc || {})));
        } else {
          const el = editorDe(m, c, original, estado.nombres);
          entradas.set(c.campo, { c, el, original, nivel: n });
          d.appendChild(el.nodo);
          if (c.aviso) d.appendChild(crear("span", "aviso-campo", "⚠️ " + c.aviso));
        }
        caja.appendChild(d);
      });
      // Elegir la prenda del inventario llena prenda, talla y color (se
      // pueden corregir antes de guardar).
      entradas.forEach(({ c, el }) => {
        if (!c.rellena) return;
        el.nodo.addEventListener("vinculo-elegido", (ev) => {
          const valores = ev.detail.rellenar || {};
          Object.entries(valores).forEach(([destino, valor]) => {
            const e = entradas.get(destino);
            const input = e && e.el.nodo.matches("input,select,textarea") ? e.el.nodo : e && e.el.nodo.querySelector("input,select,textarea");
            if (input && valor) {
              input.value = valor;
              input.classList.add("relleno");
              setTimeout(() => input.classList.remove("relleno"), 1500);
            }
          });
        });
      });
      const msg = crear("p", "mensaje");
      const botones = crear("div", "ficha-botones");
      const g = crear("button", "btn btn-rosa", creando ? (m.id === "cortesPos" ? "Registrar corte" : "Crear") : "Guardar");
      g.type = "button";
      const x = crear("button", "btn btn-borde", "Cancelar");
      x.type = "button";
      x.addEventListener("click", () => (creando ? history.back() : pintarLectura()));
      botones.appendChild(g);
      botones.appendChild(x);
      caja.appendChild(msg);
      caja.appendChild(botones);
      g.addEventListener("click", async () => {
        const cambios = {};
        const antes = {};
        let pideDireccion = false;
        const confirmaciones = [];
        entradas.forEach(({ c, el, original, nivel: n }, campo) => {
          const v = el.valor();
          const vacio = v === "" || v === null || (Array.isArray(v) && !v.length) || v === false;
          // Al crear se manda todo lo que tenga valor (también lo que ya venía
          // llenado, como la fecha de hoy); al editar, solo lo que cambió.
          if (creando ? vacio : JSON.stringify(v) === JSON.stringify(original)) return;
          if (c.tipo === "secreto" && v === "") return;
          cambios[campo] = v;
          if (!creando) antes[campo] = reg.campos[campo] ?? "";
          if (n === "direccion" && !cubre(m, c)) pideDireccion = true;
          // La confirmación es por CAMBIAR algo que ya existía (el estado de una
          // alumna); al crear no se pregunta.
          if (c.confirmar && !creando) confirmaciones.push(c);
        });
        if (!Object.keys(cambios).length && !(creando && m.crearVacio)) return creando ? avisar("Llena los datos.") : pintarLectura();
        for (const c of confirmaciones) {
          const ok = await ventana({ titulo: `⚠️ Cambiar ${c.etiqueta.toLowerCase()}`, cuerpo: textoConSaltos(c.confirmar), aceptar: "Sí, cambiar" });
          if (!ok) return;
        }
        g.disabled = true;
        msg.className = "mensaje";
        msg.textContent = "Guardando…";
        try {
          const r = await conClaveSiHaceFalta("Algunos de estos cambios piden la Clave de Dirección.", pideDireccion, (claveDireccion) =>
            api("mrGuardar", { modulo: m.id, id: creando ? undefined : reg.id, cambios, antes, claveDireccion })
          );
          if (!r) {
            msg.textContent = "";
            return;
          }
          estado.registro = r.registros[0];
          Object.assign(estado.nombres, r.nombres);
          avisar(creando ? "✅ Creado." : "✅ Guardado.");
          if (alGuardar) return alGuardar(estado.registro);
          mas.olvidar();
          pintarLectura();
        } catch (e) {
          msg.textContent = e.message;
          msg.className = "mensaje error";
          if (e.datos && e.datos.registros) {
            estado.registro = e.datos.registros[0];
            Object.assign(estado.nombres, e.datos.nombres || {});
          }
        } finally {
          g.disabled = false;
        }
      });
    };

    const borrar = () => borrarRegistros(m, [estado.registro.id], () => (location.hash = `#m/${m.id}`));
    if (creando) pintarEdicion();
    else pintarLectura();
    // Al recargar por cambios de otros, «Más campos» se vuelve a pedir.
    return {
      pintarLectura: () => {
        mas.olvidar();
        pintarLectura();
      },
    };
  }

  const sinTildes = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  // Filtra los campos de la ficha por nombre (también los de «Más campos»).
  function buscadorCampos(caja, abrirMas) {
    const i = crear("input", "campo buscar-campo");
    i.type = "search";
    i.placeholder = "🔎 Buscar un campo por nombre…";
    i.setAttribute("aria-label", "Buscar un campo");
    const filtrar = () => {
      const t = sinTildes(i.value.trim());
      caja.querySelectorAll(".ficha-campo").forEach((d) => {
        const et = d.querySelector(".etiqueta");
        d.hidden = Boolean(t) && !sinTildes(et ? et.textContent : "").includes(t);
      });
    };
    i.addEventListener("input", () => {
      if (i.value.trim()) abrirMas(filtrar);
      filtrar();
    });
    caja.filtrarCampos = filtrar;
    return i;
  }

  // «📂 Más campos»: todos los campos de la tabla que no son los principales.
  // Se piden al Worker solo al abrir la sección (y se recuerdan en la ficha).
  function seccionMasCampos(m, idDe) {
    let datos = null;
    let abierto = false;
    let nodoActual = null;
    let alCargar = [];
    const cargar = async (cuerpo) => {
      cuerpo.innerHTML = "";
      cuerpo.appendChild(crear("p", "sub", "Cargando todos los campos…"));
      try {
        datos = await api("mrMasCampos", { modulo: m.id, id: idDe() });
        pintarLecturaMas(cuerpo);
      } catch (e) {
        cuerpo.innerHTML = "";
        cuerpo.appendChild(crear("p", "mensaje error", e.message));
      }
      alCargar.splice(0).forEach((f) => f());
    };
    const reg = () => ({ id: idDe(), campos: datos.valores });
    const pintarLecturaMas = (cuerpo) => {
      cuerpo.innerHTML = "";
      if (!datos.campos.length) return cuerpo.appendChild(crear("p", "sub", "Esta tabla no tiene más campos."));
      // Los botones de Airtable ya están arriba («🔘 Botones de Airtable»).
      datos.campos.filter((c) => c.tipo !== "boton").forEach((c) => {
        const d = crear("div", "ficha-campo");
        const et = crear("span", "etiqueta", c.etiqueta);
        const n = datos.niveles[c.campo] || "no";
        if (n !== "recepcion") et.appendChild(crear("span", "candado", etiquetaCandado(m, c, n)));
        d.appendChild(et);
        const v = datos.valores[c.campo];
        if (c.tipo === "adjuntos") d.appendChild(cajaAdjuntos(m, c, reg(), false));
        else if (c.tipo === "secreto") d.appendChild(crear("span", "valor", v ? "•••••• (oculto)" : "—"));
        else if (c.tipo === "opcion" && v) d.appendChild(chip(nombreOpcion(v)));
        else d.appendChild(nodoEnlace(c, v) || crear("span", "valor", formatear(c, v, datos.nombres)));
        if (c.aviso) d.appendChild(crear("span", "aviso-campo", "⚠️ " + c.aviso));
        if (c.motivo) d.appendChild(crear("span", "ayuda", c.motivo));
        cuerpo.appendChild(d);
      });
      if (datos.campos.some((c) => (datos.niveles[c.campo] || "no") !== "no")) {
        const b = crear("button", "btn btn-borde", "✏️ Editar estos campos");
        b.type = "button";
        b.addEventListener("click", () => pintarEdicionMas(cuerpo));
        const fila = crear("div", "ficha-botones");
        fila.appendChild(b);
        cuerpo.appendChild(fila);
      }
      // De dónde salió la lista: "airtable" (al día) o "respaldo" (copia guardada).
      cuerpo.appendChild(
        crear("p", "ayuda origen-esquema", datos.esquema === "airtable" ? "Campos al día con Airtable (airtable)." : "Lista de campos guardada el 28 nov (respaldo): un campo nuevo de Airtable todavía no sale aquí.")
      );
      const caja = cuerpo.closest(".ficha");
      if (caja && caja.filtrarCampos) caja.filtrarCampos();
    };
    const pintarEdicionMas = (cuerpo) => {
      vistaActual.editando = true;
      cuerpo.innerHTML = "";
      const entradas = new Map();
      datos.campos.forEach((c) => {
        const n = datos.niveles[c.campo] || "no";
        if (n === "no") return; // en edición solo los que se pueden cambiar
        const d = crear("div", "ficha-campo");
        d.appendChild(crear("label", "etiqueta", c.etiqueta + (n === "direccion" ? " 🔐" : "")));
        const original = valorEditable(c, datos.valores[c.campo]);
        const el = editorDe(m, c, original, datos.nombres);
        entradas.set(c.campo, { c, el, original, nivel: n });
        d.appendChild(el.nodo);
        if (c.tipo === "secreto") d.appendChild(crear("span", "ayuda", "Nunca se muestra. Escribe uno nuevo solo si lo quieres reemplazar."));
        if (c.aviso) d.appendChild(crear("span", "aviso-campo", "⚠️ " + c.aviso));
        cuerpo.appendChild(d);
      });
      const msg = crear("p", "mensaje");
      const botones = crear("div", "ficha-botones");
      const g = crear("button", "btn btn-rosa", "Guardar");
      g.type = "button";
      const x = crear("button", "btn btn-borde", "Cancelar");
      x.type = "button";
      x.addEventListener("click", () => {
        vistaActual.editando = false;
        pintarLecturaMas(cuerpo);
      });
      botones.appendChild(g);
      botones.appendChild(x);
      cuerpo.appendChild(msg);
      cuerpo.appendChild(botones);
      g.addEventListener("click", async () => {
        const cambios = {};
        const antes = {};
        let pideDireccion = false;
        const confirmaciones = [];
        entradas.forEach(({ c, el, original, nivel: n }, campo) => {
          const v = el.valor();
          if (JSON.stringify(v) === JSON.stringify(original)) return;
          if (c.tipo === "secreto" && v === "") return;
          cambios[campo] = v;
          if (c.tipo !== "secreto") antes[campo] = datos.valores[campo] ?? "";
          if (n === "direccion" && !cubre(m, c)) pideDireccion = true;
          if (c.confirmar) confirmaciones.push(c);
        });
        if (!Object.keys(cambios).length) {
          vistaActual.editando = false;
          return pintarLecturaMas(cuerpo);
        }
        for (const c of confirmaciones) {
          const ok = await ventana({ titulo: `⚠️ Cambiar ${c.etiqueta.toLowerCase()}`, cuerpo: textoConSaltos(c.confirmar), aceptar: "Sí, cambiar" });
          if (!ok) return;
        }
        g.disabled = true;
        msg.className = "mensaje";
        msg.textContent = "Guardando…";
        try {
          const r = await conClaveSiHaceFalta("Algunos de estos cambios piden la Clave de Dirección.", pideDireccion, (claveDireccion) =>
            api("mrGuardar", { modulo: m.id, id: idDe(), cambios, antes, claveDireccion })
          );
          if (!r) {
            msg.textContent = "";
            g.disabled = false;
            return;
          }
          avisar("✅ Guardado.");
          vistaActual.editando = false;
          await cargar(cuerpo);
        } catch (e) {
          msg.textContent = e.message;
          msg.className = "mensaje error";
          g.disabled = false;
        }
      });
    };
    return {
      // Se vuelve a pintar con la ficha; lo ya cargado se conserva.
      nodo() {
        const det = crear("details", "mas-campos");
        const sum = crear("summary", "", "📂 Más campos");
        sum.appendChild(crear("small", "", "  todos los demás campos de la tabla, como en Airtable"));
        det.appendChild(sum);
        const cuerpo = crear("div", "mas-cuerpo");
        det.appendChild(cuerpo);
        det.open = abierto;
        det.addEventListener("toggle", () => {
          abierto = det.open;
          if (det.open && !datos) cargar(cuerpo);
        });
        if (abierto && datos) pintarLecturaMas(cuerpo);
        else if (abierto) cargar(cuerpo);
        nodoActual = det;
        return det;
      },
      abrir(despues) {
        if (despues) alCargar.push(despues);
        if (nodoActual && !nodoActual.open) nodoActual.open = true; // dispara la carga
        else if (datos) alCargar.splice(0).forEach((f) => f());
      },
      olvidar() {
        datos = null;
      },
    };
  }

  function textoConSaltos(texto) {
    const d = crear("div");
    String(texto).split("\n").forEach((l) => d.appendChild(crear("p", "confirmar-linea", l)));
    return d;
  }

  // Editor de un campo según su tipo. Devuelve { nodo, valor() }.
  function editorDe(m, c, original, nombres) {
    if (c.tipo === "casilla") {
      const el = crear("input");
      el.type = "checkbox";
      el.checked = original === true;
      return { nodo: el, valor: () => el.checked };
    }
    if (c.tipo === "opcion") {
      const el = crear("select", "campo");
      ["", ...(c.opciones || [])].forEach((o) => {
        const op = crear("option", "", o || "—");
        op.value = o;
        el.appendChild(op);
      });
      el.value = original;
      return { nodo: el, valor: () => el.value };
    }
    // Selección múltiple en Airtable que se usa como una sola (FACTURA).
    if (c.tipo === "opciones" && c.una) {
      const el = crear("select", "campo");
      ["", ...(c.opciones || [])].forEach((o) => {
        const op = crear("option", "", o || "—");
        op.value = o;
        el.appendChild(op);
      });
      el.value = Array.isArray(original) ? original[0] || "" : original || "";
      return { nodo: el, valor: () => (el.value ? [el.value] : []) };
    }
    if (c.tipo === "opciones") {
      const caja = crear("div", "casillas");
      const marcadas = new Set(original);
      (c.opciones || []).forEach((o) => {
        const l = crear("label", "casilla");
        const chk = crear("input");
        chk.type = "checkbox";
        chk.value = o;
        chk.checked = marcadas.has(o);
        l.appendChild(chk);
        l.appendChild(document.createTextNode(" " + o));
        caja.appendChild(l);
      });
      return { nodo: caja, valor: () => [...caja.querySelectorAll("input:checked")].map((x) => x.value) };
    }
    if (c.tipo === "vinculo") return editorVinculo(m, c, original, nombres);
    if (c.tipo === "textoLargo") {
      const el = crear("textarea", "campo");
      el.value = original;
      return { nodo: el, valor: () => el.value };
    }
    const el = crear("input", "campo");
    el.type = { numero: "number", moneda: "number", fecha: "date", correo: "email", telefono: "tel", url: "url", fechaHora: "datetime-local", secreto: "password" }[c.tipo] || "text";
    if (c.tipo === "moneda") el.step = "0.01";
    if (c.tipo === "secreto") {
      el.placeholder = "Escribe una nueva solo si la quieres cambiar";
      el.autocomplete = "new-password";
    }
    if (c.tipo === "fechaHora" && original) el.value = new Date(original).toISOString().slice(0, 16);
    else el.value = Array.isArray(original) ? original[0] ?? "" : original;
    return {
      nodo: el,
      valor: () => (c.tipo === "fechaHora" && el.value ? new Date(el.value).toISOString() : c.tipo === "numero" || c.tipo === "moneda" ? (el.value === "" ? "" : Number(el.value)) : el.value),
    };
  }

  // Vínculo: chips con nombre + buscador (las opciones las da el Worker).
  function editorVinculo(m, c, original, nombres) {
    const elegidos = [...original];
    const caja = crear("div", "vinculo");
    const chips = crear("div", "vinculo-chips");
    const buscar = crear("input", "campo");
    buscar.type = "search";
    buscar.placeholder = c.vinculo === "alumnas" ? "Buscar alumna por nombre o código…" : "Buscar…";
    const lista = crear("div", "vinculo-opciones");
    const pintarChips = () => {
      chips.innerHTML = "";
      elegidos.forEach((id, i) => {
        const ch = crear("span", "chip vinculo-chip", nombres[id] || "…");
        const x = crear("button", "", "✕");
        x.type = "button";
        x.setAttribute("aria-label", "Quitar " + (nombres[id] || ""));
        x.addEventListener("click", () => {
          elegidos.splice(i, 1);
          pintarChips();
        });
        ch.appendChild(x);
        chips.appendChild(ch);
      });
    };
    let t = null;
    const pedir = async () => {
      try {
        const r = await api("mrOpcionesVinculo", { modulo: m.id, campo: c.campo, buscar: buscar.value.trim() });
        lista.innerHTML = "";
        r.opciones.slice(0, 12).forEach((o) => {
          const b = crear("button", "vinculo-opcion");
          b.type = "button";
          b.appendChild(crear("span", "", o.nombre));
          if (o.detalle) b.appendChild(crear("small", "", o.detalle));
          b.addEventListener("click", () => {
            nombres[o.id] = o.nombre;
            if (c.uno) elegidos.splice(0, elegidos.length, o.id);
            else if (!elegidos.includes(o.id)) elegidos.push(o.id);
            pintarChips();
            // Para llenar otros campos con lo de la opción (prenda, talla, color).
            caja.dispatchEvent(new CustomEvent("vinculo-elegido", { detail: o }));
            lista.innerHTML = "";
            buscar.value = "";
          });
          lista.appendChild(b);
        });
        if (!r.opciones.length) lista.appendChild(crear("p", "ayuda", "Nada con ese nombre."));
      } catch (e) {
        lista.innerHTML = "";
        lista.appendChild(crear("p", "ayuda", e.message));
      }
    };
    buscar.addEventListener("input", () => {
      clearTimeout(t);
      t = setTimeout(pedir, 250);
    });
    buscar.addEventListener("focus", () => !lista.children.length && pedir());
    caja.appendChild(chips);
    caja.appendChild(buscar);
    caja.appendChild(lista);
    pintarChips();
    return { nodo: caja, valor: () => [...elegidos] };
  }

  // Adjuntos: se ven por el Worker (la URL de Airtable nunca llega aquí).
  function cajaAdjuntos(m, c, reg, puedeSubir) {
    const caja = crear("div", "adjuntos");
    const lista = Array.isArray(reg.campos[c.campo]) ? reg.campos[c.campo] : [];
    if (!lista.length) caja.appendChild(crear("span", "valor", "—"));
    lista.forEach((a, i) => {
      const b = crear("button", "btn btn-borde btn-chico", `📎 ${a.filename || "archivo " + (i + 1)}`);
      b.type = "button";
      b.addEventListener("click", async () => {
        const ventanaNueva = window.open("", "_blank");
        try {
          const res = await fetch(WORKER_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: "mrAdjunto", token: sesion.token, modulo: m.id, id: reg.id, campo: c.campo, indice: i }) });
          if (!res.ok || (res.headers.get("Content-Type") || "").includes("json")) throw new Error("No se pudo abrir el archivo.");
          const url = URL.createObjectURL(await res.blob());
          if (ventanaNueva) ventanaNueva.location = url;
          else location.href = url;
        } catch (e) {
          if (ventanaNueva) ventanaNueva.close();
          avisar(e.message);
        }
      });
      caja.appendChild(b);
      if (puedeSubir) {
        const x = crear("button", "btn btn-borde btn-chico quitar-adjunto", "✕");
        x.type = "button";
        x.title = "Quitar este archivo";
        x.setAttribute("aria-label", `Quitar ${a.filename || "el archivo"}`);
        x.addEventListener("click", async () => {
          const ok = await ventana({ titulo: "✕ Quitar archivo", cuerpo: `Se quita «${a.filename || "el archivo"}» de ${c.etiqueta}. Queda anotado en el Historial (el archivo no se guarda en la Papelera).`, aceptar: "Quitar", peligro: true });
          if (!ok) return;
          const pideClave = (reg.niveles || {})[c.campo] === "direccion" && !tengoPermiso(`${m.id}.registro`);
          try {
            const r = await conClaveSiHaceFalta("Este pago ya está PAGADO: quitar un archivo pide la Clave de Dirección.", pideClave, (claveDireccion) =>
              api("mrQuitarAdjunto", { modulo: m.id, id: reg.id, campo: c.campo, indice: i, claveDireccion })
            );
            if (!r) return;
            avisar("✕ Archivo quitado.");
            enrutar();
          } catch (e) {
            avisar(e.message);
          }
        });
        caja.appendChild(x);
      }
    });
    if (puedeSubir) {
      const label = crear("label", "btn btn-rosa btn-chico subir");
      const span = crear("span", "", "⬆️ Subir comprobante");
      const input = crear("input");
      input.type = "file";
      input.accept = "image/*,.heic,.heif,.pdf,application/pdf";
      input.hidden = true;
      input.addEventListener("change", async () => {
        const archivo = input.files && input.files[0];
        input.value = "";
        if (!archivo) return;
        if (archivo.size > 5 * 1024 * 1024) return avisar("El archivo pesa más de 5 MB.");
        if (c.aviso) {
          const ok = await ventana({ titulo: "⚠️ Subir comprobante", cuerpo: c.aviso, aceptar: "Subir" });
          if (!ok) return;
        }
        const pideClave = (reg.niveles || {})[c.campo] === "direccion" && !tengoPermiso(`${m.id}.registro`);
        span.textContent = "Subiendo…";
        try {
          const base64 = await new Promise((resolve, reject) => {
            const lector = new FileReader();
            lector.onload = () => resolve(String(lector.result).split(",")[1] || "");
            lector.onerror = () => reject(new Error("No se pudo leer el archivo."));
            lector.readAsDataURL(archivo);
          });
          const r = await conClaveSiHaceFalta("Este pago ya está PAGADO: subir un archivo pide la Clave de Dirección.", pideClave, (claveDireccion) =>
            api("mrSubirAdjunto", { modulo: m.id, id: reg.id, campo: c.campo, archivoBase64: base64, nombre: archivo.name, claveDireccion })
          );
          if (!r) {
            span.textContent = "⬆️ Subir comprobante";
            return;
          }
          avisar("✅ Archivo subido.");
          enrutar();
        } catch (e) {
          span.textContent = "⬆️ Subir comprobante";
          avisar(e.message);
        }
      });
      label.appendChild(span);
      label.appendChild(input);
      caja.appendChild(label);
    }
    return caja;
  }

  // Secreto (clave del portal): oculto; «Mostrar» pide la Clave de Dirección.
  function cajaSecreto(m, c, reg) {
    const caja = crear("div", "secreto");
    const valor = crear("span", "valor", reg.campos[c.campo] ? "••••••" : "—");
    caja.appendChild(valor);
    if (reg.campos[c.campo]) {
      const conPermiso = tengoPermiso(`${m.id}.campo:${c.campo}`);
      const b = crear("button", "btn-enlace", conPermiso ? "Mostrar (queda en el historial)" : "Mostrar (Dirección)");
      b.type = "button";
      b.addEventListener("click", async () => {
        try {
          const r = await conClaveSiHaceFalta("Ver la clave queda anotado en el historial.", !conPermiso, (claveDireccion) =>
            api("mrVerSecreto", { modulo: m.id, id: reg.id, campo: c.campo, claveDireccion })
          );
          if (!r) return;
          valor.textContent = r.valor;
          b.remove();
        } catch (e) {
          avisar(e.message);
        }
      });
      caja.appendChild(b);
    }
    return caja;
  }

  async function verFicha(vista, m, id) {
    const fila = encabezado(vista, `${m.icono} ${m.nombre}`, "", { texto: m.nombre, ruta: `#m/${m.id}` });
    const caja = crear("div", "ficha");
    caja.appendChild(crear("p", "sub", "Cargando…"));
    vista.appendChild(caja);
    let estado;
    let r;
    try {
      r = await api("mrRegistro", { modulo: m.id, id });
      estado = { registro: r.registros[0], nombres: r.nombres || {} };
    } catch (e) {
      caja.innerHTML = "";
      caja.appendChild(crear("p", "mensaje error", e.message));
      return;
    }
    const titulo = () => (fila.querySelector("h1").textContent = formatear(m.campos.find((c) => c.campo === m.titulo) || { tipo: "texto" }, estado.registro.campos[m.titulo], estado.nombres) || m.nombre);
    titulo();
    const ficha = pintarFicha(caja, m, estado);
    // Los abonos de un pago especial, debajo de su ficha.
    const relacion = crear("section", "relacionados");
    vista.appendChild(relacion);
    const pintarRelacionados = (rel) => {
      relacion.innerHTML = "";
      const mR = rel && modulos.get(rel.modulo);
      if (!mR) return;
      vistaActual.escucha = [m.id, mR.id];
      const cab = crear("div", "titulo-fila");
      cab.appendChild(crear("h2", "", `${mR.icono} ${mR.nombre} (${rel.registros.length})`));
      if (mR.crear && rel.nuevo) {
        const b = crear("a", "btn btn-rosa", TITULOS_NUEVO[mR.id] || "➕ Nuevo");
        b.href = `#m/${mR.id}/nuevo?${rel.nuevo}=${id}&nombre=${encodeURIComponent(fila.querySelector("h1").textContent)}`;
        cab.appendChild(b);
      }
      relacion.appendChild(cab);
      const campoPadre = mR.campos.find((c) => c.vinculo === m.id);
      relacion.appendChild(tablaRegistros(mR, rel.registros, estado.nombres, { sinCampo: campoPadre ? campoPadre.campo : "", vacio: "Todavía no tiene." }));
    };
    pintarRelacionados(r.relacionados);
    vistaActual.recargar = async () => {
      if (vistaActual.editando) return ($("avisoNuevo").hidden = false);
      const r2 = await api("mrRegistro", { modulo: m.id, id });
      estado.registro = r2.registros[0];
      Object.assign(estado.nombres, r2.nombres);
      titulo();
      ficha.pintarLectura();
      pintarRelacionados(r2.relacionados);
    };
  }

  // Con qué nace un registro nuevo (la ficha «Nuevo» y la fila nueva de la
  // cuadrícula): fecha de hoy, estado de siempre… Los filtros de la lista y
  // el link (desde la ficha de una alumna) van encima.
  function valoresInicialesNuevo(m) {
    const v = {};
    const hoy = hoyGuatemala();
    if (m.id === "alumnas") v.ESTADO = "ACTIVA";
    if (m.id === "pagosEspeciales" && (m.campos.find((c) => c.campo === "AÑO") || {}).opciones?.includes(hoy.slice(0, 4))) v["AÑO"] = hoy.slice(0, 4);
    if (m.id === "abonos") v["ESTADO REVISION"] = "Confirmado"; // lo que cobra Recepción ya está revisado
    if (m.id === "asistencia") v.ESTADO = "✅ Presente"; // hora y método RECEPCION los pone el Worker
    if (m.id === "prospectos") v.FECHA = hoy;
    if (m.id === "ventaUniformes") {
      v["FECHA VENTA"] = hoy;
      v["CANTIDAD VENDIDA"] = 1;
    }
    if (m.id === "ebiLink") v.FECHA = hoy;
    if (m.id === "ingresos") v["FECHA DE PAGO"] = hoy;
    return v;
  }

  function verNuevo(vista, m, params) {
    const titulos = TITULOS_NUEVO;
    const ayuda =
      m.id === "cortesPos"
        ? "Queda con la fecha y hora de este momento. La nota es opcional."
        : m.id === "asistencia"
          ? "Queda con la hora de este momento y «Cómo se marcó: RECEPCION». Cambiar la hora pide la Clave de Dirección."
          : "Los campos con * son obligatorios.";
    encabezado(vista, titulos[m.id] || `➕ ${m.nombre}`, ayuda, { texto: m.nombre, ruta: `#m/${m.id}` });
    const caja = crear("div", "ficha");
    vista.appendChild(caja);
    const prellenado = {};
    const nombres = {};
    // Desde la ficha de una alumna: el pago ya viene con ella.
    const alumna = params.get("alumna");
    if (m.id === "pagos" && /^rec[A-Za-z0-9]{14}$/.test(alumna || "")) {
      prellenado.ALUMNA = [alumna];
      nombres[alumna] = params.get("nombre") || "Alumna";
      const hoy = new Intl.DateTimeFormat("es-GT", { timeZone: "America/Guatemala", year: "numeric" }).format(new Date());
      prellenado["AÑO"] = hoy;
      prellenado.ESTADO = "PENDIENTE";
    }
    Object.assign(prellenado, valoresInicialesNuevo(m));
    if (m.id === "pagosEspeciales") {
      if (/^rec[A-Za-z0-9]{14}$/.test(alumna || "")) {
        prellenado.ALUMNA = [alumna];
        nombres[alumna] = params.get("nombre") || "Alumna";
      }
    }
    if (m.id === "abonos") {
      // Desde la ficha del pago especial; la alumna la pone el Worker.
      const pe = params.get("pagoEspecial");
      if (/^rec[A-Za-z0-9]{14}$/.test(pe || "")) {
        prellenado["PAGO ESPECIAL"] = [pe];
        nombres[pe] = params.get("nombre") || "Pago especial";
      }
    }
    if (m.id === "asistencia") {
      // Queda con la hora de este momento y método RECEPCION (lo pone el Worker).
      if (/^rec[A-Za-z0-9]{14}$/.test(alumna || "")) {
        prellenado.ALUMNA = [alumna];
        nombres[alumna] = params.get("nombre") || "Alumna";
      }
    }
    if (m.id === "ventaUniformes") {
      if (/^rec[A-Za-z0-9]{14}$/.test(alumna || "")) {
        prellenado.ALUMNAS = [alumna];
        nombres[alumna] = params.get("nombre") || "Alumna";
      }
      // Desde la ficha de la prenda: prenda, talla y color los pone el Worker.
      const inv = params.get("inventario");
      if (/^rec[A-Za-z0-9]{14}$/.test(inv || "")) {
        prellenado.INVENTARIO = [inv];
        nombres[inv] = params.get("nombre") || "Prenda";
      }
    }
    if (m.id === "ebiLink") {
      if (/^rec[A-Za-z0-9]{14}$/.test(alumna || "")) {
        prellenado.ALUMNAS = [alumna];
        nombres[alumna] = params.get("nombre") || "Alumna";
      }
    }
    pintarFicha(caja, m, { registro: { campos: {}, niveles: m.nivelesAlCrear }, nombres }, {
      creando: true,
      prellenado,
      // Un abono desde su pago especial vuelve al pago especial (ahí se ve el saldo).
      alGuardar: (reg) =>
        (location.hash =
          m.id === "alumnas" ? `#alumna/${reg.id}` : m.id === "abonos" && prellenado["PAGO ESPECIAL"] ? `#m/pagosEspeciales/${prellenado["PAGO ESPECIAL"][0]}` : `#m/${m.id}/${reg.id}`),
    });
  }

  // ---------- Ficha de alumna (todo junto) ----------
  async function verFichaAlumna(vista, id, params = new URLSearchParams()) {
    marcarMenu("alumnas");
    vistaActual.escucha = ["alumnas", "pagos", "pagosEspeciales", "abonos", "asistencia", "ventaUniformes", "pruebas"];
    const m = modulos.get("alumnas");
    const mP = modulos.get("pagos");
    const fila = encabezado(vista, "👧 Alumna", "", { texto: "Alumnas", ruta: "#m/alumnas" });
    const cuerpo = crear("div");
    cuerpo.appendChild(crear("p", "sub", "Cargando…"));
    vista.appendChild(cuerpo);
    let d;
    try {
      d = await api("mrFichaAlumna", { id });
    } catch (e) {
      cuerpo.innerHTML = "";
      cuerpo.appendChild(crear("p", "mensaje error", e.message));
      return;
    }
    const a = d.alumna;
    const nombre = a.campos["ALUMNA/O"] || "Alumna";
    fila.querySelector("h1").textContent = nombre;
    const sub = crear("p", "sub");
    sub.appendChild(document.createTextNode(`Código ${a.campos["CODIGO MOVE"] || "—"} · `));
    if (a.campos.ESTADO) sub.appendChild(chip(nombreOpcion(a.campos.ESTADO)));
    fila.firstChild.appendChild(sub);
    if (mP && mP.crear) {
      const nuevo = crear("a", "btn btn-rosa", "➕ Registrar pago");
      nuevo.href = `#m/pagos/nuevo?alumna=${a.id}&nombre=${encodeURIComponent(nombre)}`;
      fila.appendChild(nuevo);
    }
    cuerpo.innerHTML = "";

    // Resumen
    const resumen = crear("div", "resumen-alumna");
    const mesActual = d.pagos.find((p) => p.calc && nombreOpcion(p.campos.ESTADO) !== "PAGADO" && p.calc.mora);
    const tarjeta = (titulo, valor, detalle, clase) => {
      const c = crear("div", "caja");
      c.appendChild(crear("small", "", titulo));
      c.appendChild(crear("b", clase || "", valor));
      if (detalle) c.appendChild(crear("small", "", detalle));
      return c;
    };
    const pendientes = d.pagos.filter((p) => nombreOpcion(p.campos.ESTADO) === "PENDIENTE");
    resumen.appendChild(tarjeta("Mensualidades pendientes", String(pendientes.length), mesActual ? "con mora" : pendientes.length ? "sin mora" : "al día", pendientes.length ? "texto-naranja" : "texto-verde"));
    resumen.appendChild(tarjeta("Asistencias del mes", formatear({ tipo: "numero" }, a.campos["ASISTENCIAS MES"]), formatear({ tipo: "texto" }, a.campos["% ASISTENCIA"])));
    resumen.appendChild(tarjeta("Edad", a.calc && a.calc.edad !== null && a.calc.edad !== undefined ? `${a.calc.edad} años` : formatear({ tipo: "texto" }, a.campos.EDAD), a.campos["CUMPLEAÑOS"] ? formatear({ tipo: "fecha" }, a.campos["CUMPLEAÑOS"]) : ""));
    resumen.appendChild(tarjeta("Grupos", formatear({ tipo: "vinculo" }, a.campos["GRUPOS MOVE"], d.nombres), ""));
    cuerpo.appendChild(resumen);

    if (d.hermanas.length) {
      const h = crear("p", "hermanas", "👭 Hermanas: ");
      d.hermanas.forEach((x, i) => {
        const l = crear("a", "enlace", x.nombre);
        l.href = `#alumna/${x.id}`;
        h.appendChild(l);
        if (i < d.hermanas.length - 1) h.appendChild(document.createTextNode(", "));
      });
      cuerpo.appendChild(h);
    }

    // Pestañas
    const pest = crear("div", "pest");
    const contenido = crear("div");
    const pestanas = [
      { id: "pagos", texto: `💳 Mensualidades (${d.pagos.length})` },
      { id: "datos", texto: "📝 Datos" },
      { id: "especiales", texto: `🧾 Pagos especiales (${(d.pagosEspeciales || []).length})` },
      { id: "asistencia", texto: `✅ Asistencia (${(d.asistencias || []).length})` },
      { id: "uniformes", texto: `👕 Uniformes (${(d.uniformes || []).length})` },
    ];
    const abrir = (pid) => {
      pest.querySelectorAll("button").forEach((b) => b.classList.toggle("activo", b.dataset.id === pid));
      contenido.innerHTML = "";
      const p = pestanas.find((x) => x.id === pid);
      if (pid === "datos") {
        const caja = crear("div", "ficha");
        contenido.appendChild(caja);
        pintarFicha(caja, m, { registro: a, nombres: d.nombres }, { alGuardar: () => enrutar() });
      } else if (pid === "pagos") {
        contenido.appendChild(listaPagosAlumna(mP, d));
      } else if (pid === "uniformes" && modulos.has("ventaUniformes")) {
        const mVU = modulos.get("ventaUniformes");
        const fila2 = crear("div", "acciones-pestana");
        const b = crear("a", "btn btn-borde", TITULOS_NUEVO.ventaUniformes);
        b.href = `#m/ventaUniformes/nuevo?alumna=${a.id}&nombre=${encodeURIComponent(nombre)}`;
        fila2.appendChild(b);
        contenido.appendChild(fila2);
        contenido.appendChild(tablaRegistros(mVU, d.uniformes || [], d.nombres, { sinCampo: "ALUMNAS", vacio: "No tiene uniformes vendidos." }));
      } else if (pid === "asistencia" && modulos.has("asistencia")) {
        const mAs = modulos.get("asistencia");
        const fila2 = crear("div", "acciones-pestana");
        const b = crear("a", "btn btn-borde", TITULOS_NUEVO.asistencia);
        b.href = `#m/asistencia/nuevo?alumna=${a.id}&nombre=${encodeURIComponent(nombre)}`;
        fila2.appendChild(b);
        contenido.appendChild(fila2);
        contenido.appendChild(crear("p", "sub", "Últimos 90 días."));
        contenido.appendChild(tablaRegistros(mAs, d.asistencias || [], d.nombres, { sinCampo: "ALUMNA", vacio: "No tiene asistencias en los últimos 90 días." }));
      } else if (pid === "especiales" && modulos.has("pagosEspeciales")) {
        const mPE = modulos.get("pagosEspeciales");
        if (mPE.crear) {
          const b = crear("a", "btn btn-borde", TITULOS_NUEVO.pagosEspeciales);
          b.href = `#m/pagosEspeciales/nuevo?alumna=${a.id}&nombre=${encodeURIComponent(nombre)}`;
          const fila2 = crear("div", "acciones-pestana");
          fila2.appendChild(b);
          contenido.appendChild(fila2);
        }
        contenido.appendChild(tablaRegistros(mPE, d.pagosEspeciales || [], d.nombres, { sinCampo: "ALUMNA", vacio: "Esta alumna no tiene pagos especiales." }));
      } else {
        const v = crear("div", "vacio");
        v.appendChild(crear("p", "", `Esta parte de la ficha llega en la Fase ${p.fase}.`));
        contenido.appendChild(v);
      }
    };
    pestanas.forEach((p) => {
      const b = crear("button", "", p.texto);
      b.type = "button";
      b.dataset.id = p.id;
      b.addEventListener("click", () => abrir(p.id));
      pest.appendChild(b);
    });
    cuerpo.appendChild(pest);
    cuerpo.appendChild(contenido);
    abrir(pestanas.some((p) => p.id === params.get("pestana")) ? params.get("pestana") : "pagos");
    vistaActual.recargar = () => (vistaActual.editando ? ($("avisoNuevo").hidden = false) : enrutar());
  }

  function listaPagosAlumna(mP, d) {
    const caja = crear("div");
    if (!d.pagos.length) {
      caja.appendChild(crear("div", "vacio", "Esta alumna no tiene mensualidades registradas."));
      return caja;
    }
    const col = ["MES", "AÑO", "ESTADO", "FORMA DE PAGO", "FECHA DE PAGO", "MENSUALIDAD"].map((n) => mP.campos.find((c) => c.campo === n)).filter(Boolean);
    const tabla = crear("table");
    const trh = crear("tr");
    col.forEach((c) => trh.appendChild(crear("th", "", c.etiqueta)));
    const thead = crear("thead");
    thead.appendChild(trh);
    tabla.appendChild(thead);
    const tbody = crear("tbody");
    const movil = crear("div", "lista-movil");
    d.pagos.forEach((p) => {
      const ir = () => (location.hash = `#m/pagos/${p.id}`);
      const tr = crear("tr");
      col.forEach((c) => {
        const td = crear("td");
        if (c.campo === "ESTADO" && p.campos.ESTADO) td.appendChild(chip(nombreOpcion(p.campos.ESTADO)));
        else td.textContent = formatear(c, p.campos[c.campo], d.nombres, p.calc || {});
        tr.appendChild(td);
      });
      tr.addEventListener("click", ir);
      tbody.appendChild(tr);
      const fm = crear("button", "fila-movil");
      fm.type = "button";
      const arriba = crear("div", "arriba");
      arriba.appendChild(crear("b", "", `${formatear(col[0], p.campos.MES)} ${p.campos["AÑO"] || ""}`));
      if (p.campos.ESTADO) arriba.appendChild(chip(nombreOpcion(p.campos.ESTADO)));
      fm.appendChild(arriba);
      fm.appendChild(crear("small", "", [formatear({ tipo: "opcion" }, p.campos["FORMA DE PAGO"]), formatear({ tipo: "fecha" }, p.campos["FECHA DE PAGO"]), formatear(col[5], p.campos.MENSUALIDAD, {}, p.calc || {})].filter((x) => x !== "—").join(" · ")));
      fm.addEventListener("click", ir);
      movil.appendChild(fm);
    });
    tabla.appendChild(tbody);
    const desliza = crear("div", "tabla-scroll tabla-corta");
    desliza.appendChild(tabla);
    caja.appendChild(desliza);
    caja.appendChild(movil);
    return caja;
  }

  // ---------- Borrar (con papelera) ----------
  // Muestra qué se borra y sus vínculos; una alumna con mensualidades PAGADAS
  // (o una mensualidad PAGADA) pide marcar una casilla más. Clave de Dirección
  // o el permiso «Borrar» de la sección. Todo queda 30 días en la Papelera.
  async function borrarRegistros(m, ids, alTerminar) {
    let previo;
    try {
      previo = await api("mrPrevioBorrar", { modulo: m.id, ids });
    } catch (e) {
      return avisar(e.message);
    }
    const lista = previo.registros || [];
    if (!lista.length) return avisar("Esos registros ya no existen.");
    const cuerpo = crear("div", "previo-borrar");
    cuerpo.appendChild(crear("p", "", lista.length === 1 ? "Se va a borrar:" : `Se van a borrar ${lista.length} registros de ${m.nombre}:`));
    const ul = crear("ul", "lista-borrar");
    lista.slice(0, 10).forEach((r) => {
      const li = crear("li");
      li.appendChild(crear("b", "", r.titulo || "(sin nombre)"));
      if (r.vinculos.length) li.appendChild(crear("small", "", "Vinculado a: " + r.vinculos.map((v) => `${v.cantidad} en ${v.campo}`).join(", ")));
      if (r.pagadas) li.appendChild(crear("small", "alerta-borrar", `⚠️ ${r.pagadas} mensualidad${r.pagadas === 1 ? "" : "es"} PAGADA${r.pagadas === 1 ? "" : "S"}`));
      ul.appendChild(li);
    });
    if (lista.length > 10) ul.appendChild(crear("li", "sub", `y ${lista.length - 10} más…`));
    cuerpo.appendChild(ul);
    if (lista.some((r) => r.vinculos.length)) {
      cuerpo.appendChild(crear("p", "ayuda", m.id === "alumnas"
        ? "Lo vinculado NO se borra: sus mensualidades, asistencias y pagos especiales se quedan, pero sin alumna. Si la restauras desde la Papelera, los vínculos vuelven."
        : "Lo vinculado NO se borra: solo pierde el vínculo con lo que borras. Si lo restauras desde la Papelera, los vínculos vuelven."));
    }
    cuerpo.appendChild(crear("p", "ayuda", "Queda 30 días en «🗑️ Papelera» con todos sus datos, vínculos y archivos; ahí se puede restaurar."));
    let chk = null;
    if (previo.pagadas) {
      const l = crear("label", "casilla confirmar-pagadas");
      chk = crear("input");
      chk.type = "checkbox";
      l.appendChild(chk);
      l.appendChild(document.createTextNode(` Entiendo que ${previo.pagadas === 1 ? "hay 1 mensualidad PAGADA" : `hay ${previo.pagadas} mensualidades PAGADAS`} y quiero borrar igual.`));
      cuerpo.appendChild(l);
    }
    const ok = await ventana({
      titulo: "🗑 Borrar",
      cuerpo,
      aceptar: lista.length === 1 ? "Borrar" : `Borrar ${lista.length}`,
      peligro: true,
      alAceptar: () => {
        if (chk && !chk.checked) {
          avisar("Marca la casilla de las mensualidades PAGADAS para seguir.");
          return false;
        }
        return true;
      },
    });
    if (!ok) return;
    try {
      const r = await conClaveSiHaceFalta("Borrar pide la Clave de Dirección.", !tengoPermiso(`${m.id}.borrar`), (claveDireccion) =>
        api("mrBorrar", { modulo: m.id, ids: lista.map((x) => x.id), claveDireccion, confirmarPagados: Boolean(chk && chk.checked) })
      );
      if (!r) return;
      avisar(`🗑 ${r.borrados === 1 ? "Borrado" : `${r.borrados} borrados`}. Está${r.borrados === 1 ? "" : "n"} en la Papelera 30 días.`);
      if (alTerminar) alTerminar(r);
    } catch (e) {
      avisar(e.message);
      if (e.datos && e.datos.borrados && alTerminar) alTerminar(e.datos);
    }
  }

  // ---------- Papelera ----------
  async function verPapelera(vista) {
    marcarMenu("papelera");
    encabezado(vista, "🗑️ Papelera", "Lo borrado desde el panel en los últimos 30 días. Se vacía sola.");
    const cont = crear("div", "papelera");
    vista.appendChild(cont);
    let clave = null; // la Clave de Dirección, solo mientras esta pantalla está abierta
    const pedir = (accion, datos) =>
      conClaveSiHaceFalta("La Papelera pide la Clave de Dirección (o el permiso «Papelera»).", !tengoPermiso("papelera.ver") && !clave, async (c) => {
        if (c) clave = c;
        return api(accion, { ...datos, claveDireccion: clave || undefined });
      });
    const fecha = (x) => (x ? new Date(x).toLocaleString("es-GT", { timeZone: "America/Guatemala", dateStyle: "medium", timeStyle: "short" }) : "—");
    const pintar = async () => {
      cont.innerHTML = "";
      cont.appendChild(crear("p", "sub", "Cargando…"));
      let r;
      try {
        r = await pedir("mrPapelera", {});
      } catch (e) {
        cont.innerHTML = "";
        return cont.appendChild(crear("div", "vacio", e.message));
      }
      cont.innerHTML = "";
      if (!r) return cont.appendChild(crear("div", "vacio", "Sin la Clave de Dirección no se puede ver la Papelera."));
      if (!r.items.length) return cont.appendChild(crear("div", "vacio", "La Papelera está vacía."));
      r.items.forEach((it) => {
        const f = crear("div", "papelera-fila" + (it.restaurado ? " restaurado" : ""));
        const info = crear("div", "papelera-info");
        info.appendChild(crear("b", "", `${it.tabla} · ${it.registro || "(sin nombre)"}`));
        info.appendChild(crear("small", "", `Borrado por ${it.borradoPor} el ${fecha(it.fecha)}${it.restaurado ? "" : ` · se vacía el ${fecha(it.venceEl)}`}`));
        if (it.vinculos) info.appendChild(crear("small", "", `Vínculos: ${it.vinculos}`));
        if (it.adjuntos) info.appendChild(crear("small", "", `📎 ${it.adjuntos} archivo${it.adjuntos === 1 ? "" : "s"}`));
        if (it.restaurado) info.appendChild(crear("small", "ok-restaurado", `✅ Restaurado por ${it.restauradoPor} el ${fecha(it.fechaRestaurado)}${it.notas ? ` · ${it.notas}` : ""}`));
        f.appendChild(info);
        if (!it.restaurado) {
          const b = crear("button", "btn btn-borde btn-chico", "↩️ Restaurar");
          b.type = "button";
          b.addEventListener("click", async () => {
            const ok = await ventana({ titulo: "↩️ Restaurar", cuerpo: `Se vuelve a crear «${it.registro}» en ${it.tabla} con sus datos, sus vínculos (a lo que todavía existe) y sus archivos. Tendrá un ID nuevo en Airtable.`, aceptar: "Restaurar" });
            if (!ok) return;
            b.disabled = true;
            try {
              const x = await pedir("mrPapeleraRestaurar", { id: it.id });
              if (!x) return;
              avisar(x.notas && x.notas.length ? `✅ Restaurado (revisa: ${x.notas.join(" ")})` : "✅ Restaurado.");
              pintar();
            } catch (e) {
              avisar(e.message);
            } finally {
              b.disabled = false;
            }
          });
          f.appendChild(b);
        } else if (it.modulo) {
          const ir = crear("a", "btn btn-borde btn-chico", "Abrir");
          ir.href = !it.restauradoId ? `#m/${it.modulo}` : it.modulo === "alumnas" ? `#alumna/${it.restauradoId}` : `#m/${it.modulo}/${it.restauradoId}`;
          f.appendChild(ir);
        }
        cont.appendChild(f);
      });
    };
    pintar();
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
    let disponibles = [];
    const pedir = async (datos) => {
      const r = await api("mrUsuarios", { ...admin, ...datos }, { conSesion: false });
      if (r.permisosDisponibles) disponibles = r.permisosDisponibles;
      return r;
    };
    const pintar = (usuarios) => {
      cont.innerHTML = "";
      const lista = crear("div", "orden-lista personas-tabla");
      usuarios.forEach((u) => {
        const f = crear("div", "orden-fila");
        const s = crear("span", "", u.nombre);
        const per = u.permisos || [];
        const textoPer = per.includes("todo") ? " · ⭐ Todos los permisos" : per.length ? ` · ${per.length} permiso${per.length === 1 ? "" : "s"}` : "";
        s.appendChild(crear("small", "", (u.activo ? "Activa" : "Desactivada") + (u.ultimoIngreso ? ` · entró ${FECHA_HORA_GT.format(new Date(u.ultimoIngreso))}` : " · nunca ha entrado") + textoPer));
        f.appendChild(s);
        const bPer = crear("button", "", "🛡️");
        bPer.type = "button";
        bPer.title = "Permisos";
        bPer.setAttribute("aria-label", "Permisos de " + u.nombre);
        bPer.addEventListener("click", () => editarPermisos(u));
        f.appendChild(bPer);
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
      // Dispositivos autorizados (se cargan aparte).
      const secDisp = crear("section", "dispositivos");
      cont.appendChild(secDisp);
      pintarDispositivos(secDisp);
    };
    const pintarDispositivos = async (sec, lista) => {
      sec.innerHTML = "";
      sec.appendChild(crear("h2", "", "💻 Dispositivos autorizados"));
      sec.appendChild(crear("p", "sub", "Entran solo con nombre y PIN, 90 días desde que se autorizaron. Cambiar la Clave de Recepción los quita todos."));
      try {
        if (!lista) lista = (await pedir({ op: "dispositivos" })).dispositivos;
      } catch (e) {
        return sec.appendChild(crear("p", "mensaje error", e.message));
      }
      const tabla = crear("div", "orden-lista personas-tabla");
      if (!lista.length) tabla.appendChild(crear("p", "sub", "No hay dispositivos autorizados."));
      const quitar = async (datos, texto) => {
        const ok = await ventana({ titulo: "💻 Quitar", cuerpo: texto, aceptar: "Sí, quitar", peligro: true });
        if (!ok) return;
        try {
          const r = await pedir(datos);
          avisar("✅ Listo. Esas sesiones se cierran en menos de un minuto.");
          pintarDispositivos(sec, r.dispositivos);
        } catch (e) {
          avisar(e.message);
        }
      };
      lista.forEach((d) => {
        const f = crear("div", "orden-fila");
        const s2 = crear("span", "", d.nombre);
        s2.appendChild(crear("small", "", `autorizado ${FECHA_HORA_GT.format(new Date(d.creado))}` + (d.ultimoUso ? ` · último uso ${FECHA_HORA_GT.format(new Date(d.ultimoUso))}` : "") + (d.vence ? ` · vence ${FECHA_GT.format(new Date(d.vence))}` : "")));
        f.appendChild(s2);
        const b = crear("button", "", "🗑");
        b.type = "button";
        b.title = "Quitar";
        b.setAttribute("aria-label", "Quitar " + d.nombre);
        b.addEventListener("click", () => quitar({ op: "quitarDispositivo", dispositivoId: d.id }, `«${d.nombre}» tendrá que volver a poner la Clave de Recepción.`));
        f.appendChild(b);
        tabla.appendChild(f);
      });
      sec.appendChild(tabla);
      if (lista.length > 1) {
        const todos = crear("button", "btn btn-peligro", "Quitar todos");
        todos.type = "button";
        todos.style.marginTop = "10px";
        todos.addEventListener("click", () => quitar({ op: "quitarDispositivos" }, `Los ${lista.length} dispositivos tendrán que volver a poner la Clave de Recepción.`));
        sec.appendChild(todos);
      }
    };
    // Permisos: lo que pide la Clave de Dirección y esta persona puede hacer
    // con su PIN. Solo aquí (con la Clave de Dirección) se dan o se quitan.
    const editarPermisos = (u) => {
      cont.innerHTML = "";
      const caja = crear("div", "ficha permisos");
      caja.appendChild(crear("h2", "", `🛡️ Permisos de ${u.nombre}`));
      caja.appendChild(crear("p", "sub", "Lo marcado lo hace con su PIN, sin pedir la Clave de Dirección. Queda en el historial con su nombre y el permiso que usó. Sin marcar, se sigue pidiendo la clave."));
      const actuales = new Set(u.permisos || []);
      const lTodo = crear("label", "casilla permiso-todo");
      const todo = crear("input");
      todo.type = "checkbox";
      todo.checked = actuales.has("todo");
      lTodo.appendChild(todo);
      lTodo.appendChild(document.createTextNode(" ⭐ Todo (persona de confianza): todo lo que pide la Clave de Dirección, también lo de las secciones nuevas"));
      caja.appendChild(lTodo);
      const lista = crear("div", "permisos-lista");
      disponibles.forEach((g) => {
        lista.appendChild(crear("p", "etiqueta", g.grupo));
        g.permisos.forEach((p) => {
          const l = crear("label", "casilla");
          const chk = crear("input");
          chk.type = "checkbox";
          chk.value = p.id;
          chk.checked = actuales.has(p.id);
          l.appendChild(chk);
          l.appendChild(document.createTextNode(" " + p.texto));
          lista.appendChild(l);
        });
      });
      caja.appendChild(lista);
      const marcarTodo = () => {
        lista.querySelectorAll("input").forEach((x) => (x.disabled = todo.checked));
        lista.classList.toggle("apagada", todo.checked);
      };
      todo.addEventListener("change", marcarTodo);
      marcarTodo();
      const botones = crear("div", "ficha-botones");
      const g = crear("button", "btn btn-rosa", "Guardar permisos");
      g.type = "button";
      const x = crear("button", "btn btn-borde", "Cancelar");
      x.type = "button";
      x.addEventListener("click", () => pedir({ op: "listar" }).then((r) => pintar(r.usuarios)));
      g.addEventListener("click", async () => {
        const permisos = todo.checked ? ["todo"] : [...lista.querySelectorAll("input:checked")].map((i) => i.value);
        if (todo.checked && !actuales.has("todo")) {
          const ok = await ventana({
            titulo: "⭐ Darle todos los permisos",
            cuerpo: `${u.nombre} podrá hacer con su PIN todo lo que hoy pide la Clave de Dirección: cambiar mensualidades y montos, editar pagos ya PAGADOS, ver claves, borrar registros, y lo de las secciones que vengan. ¿Seguro?`,
            aceptar: "Sí, darle todo",
            peligro: true,
          });
          if (!ok) return;
        }
        g.disabled = true;
        try {
          const r = await pedir({ op: "permisos", id: u.id, permisos });
          avisar("✅ Permisos guardados. Valen en menos de un minuto.");
          pintar(r.usuarios);
        } catch (e) {
          avisar(e.message);
          g.disabled = false;
        }
      });
      botones.appendChild(g);
      botones.appendChild(x);
      caja.appendChild(botones);
      cont.appendChild(caja);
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
        if (cambio.some((k) => (vistaActual.escucha || []).includes(k)) && vistaActual.recargar) {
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
  $("entrarNombreDispositivo").addEventListener("keydown", (e) => e.key === "Enter" && seguirConClave());
  $("entrarOlvidarDispositivo").addEventListener("click", () => {
    guardarDispositivo(null);
    mostrarEntrar("Este dispositivo ya no está recordado.");
  });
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
