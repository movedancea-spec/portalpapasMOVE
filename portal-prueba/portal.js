// ==========================================
// MOVE PORTAL DE ALUMNAS
// MOVE Dance Academy
// ==========================================
// Esta página solo habla con el Worker de Cloudflare por fetch().
// El Worker es el único lugar donde vive la clave de Airtable;
// nunca está en este archivo. Lo que se muestra en el perfil de
// cada alumna se define desde la tabla "CONFIGURACION PORTAL
// ALUMNAS" en Airtable, no está escrito a mano aquí.

// En localhost (prueba local con `wrangler dev`) se habla con el
// Worker local; en cualquier otro dominio, con el de producción. Así
// nunca se sube por olvido una URL local.
const WORKER_URL = ["localhost", "127.0.0.1"].includes(location.hostname)
  ? "http://localhost:8787"
  : "https://portalalumnas.movedancea.workers.dev";

// Llave pública VAPID (no es secreta — se usa del lado del navegador
// para suscribirse a notificaciones push). Con esta MISMA suscripción
// se avisa tanto la asistencia del biométrico (la manda el Worker
// move-checkin-v2) como los mensajes nuevos del Chat de Maestras (los
// manda el Worker portalalumnas, worker.js). Por eso la llave PRIVADA
// tiene que estar guardada, con el mismo valor, como Secret
// VAPID_PRIVATE_KEY en LOS DOS Workers. Si algún día se regenera la
// llave, hay que actualizar este valor Y los dos Secrets al mismo
// tiempo (si no, las suscripciones viejas dejan de servir).
const VAPID_PUBLIC_KEY =
  "BMozI3yiN82kvY6ZUA3iEgrc7fAL1bB7x0wL_RcW2R7a3fvRg2zsW0BNU7Q0qK4_wA_TzbcZ6Gb1G_0n7jt4BEA";

// Nombre EXACTO del campo "autorizo el show" en Airtable (tal como está
// guardado en CONFIGURACION PORTAL ALUMNAS → CAMPO EN ALUMNAS), para
// reconocer de forma confiable esa fila del perfil y mostrarla con su
// propio control editable Sí/No, igual que ya se hace con CUMPLEAÑOS y
// CORREO. Ojo: tiene espacios dobles (después de "ACEPTO", después de
// la coma tras "MISMO," y después de "TRAJES") — debe coincidir letra
// por letra con el nombre real del campo.
const CAMPO_PARTICIPACION_SHOW =
  "AUTORIZO QUE MI HIJA/O PARTICIPE EN EL SHOW DE FIN DE AÑO Y ACEPTO  LOS REQUISITOS PARA PARTICIPAR EN EL MISMO,  ASIMISMO ACEPTO Y ME COMPROMETO A REALIZAR LOS PAGOS CORRESPONDIENTES DE CADA UNO DE SUS TRAJES  EN LAS FECHAS ESTABLECIDAS.";

let alumnas = [];
let alumnaSeleccionada = null;

// COPIA DE PRUEBA: navigator.serviceWorker.ready podría devolver el service
// worker del portal real (su alcance "/" también cubre esta carpeta) y
// «Desactivar» le quitaría las notificaciones al portal real. Aquí solo vale
// el de esta carpeta.
async function registroServiceWorkerCopia() {
  const alcance = new URL("./", location.href).href;
  for (let i = 0; i < 60; i++) {
    const r = await navigator.serviceWorker.getRegistration(alcance);
    if (r && r.scope === alcance && r.active) return r;
    await new Promise((listo) => setTimeout(listo, 500));
  }
  throw new Error("Las notificaciones de la prueba todavía no están listas. Cierra y vuelve a abrir.");
}
let pagoActual = null;
// Mes que no se cobra (CONFIGURACION GENERAL."MESES SIN MENSUALIDAD", el
// Worker lo manda en el perfil): { mes, texto } o null.
let mesSinMensualidadActual = null;
let pagosEspecialesActuales = []; // lista actual de Pagos Especiales, para poder refrescar un solo botón sin recargar todo el perfil
let claveActual = ""; // la clave con la que la alumna entró, se usa para confirmar cambios de clave

// ---------- clave familiar compartida (funciona en CUALQUIER dispositivo) ----------
// A diferencia del bloque de arriba (que solo recuerda cosas en ESTE
// navegador), la clave familiar vive en Airtable (tabla FAMILIAS
// PORTAL): con ella se ve a todas las hermanas juntas sin importar
// desde qué celular o computadora se entre. Aquí solo guardamos, de
// forma opcional, la ÚLTIMA clave familiar usada en este navegador
// para ofrecer un botón de acceso rápido — pero si no está guardada,
// de todos modos se puede escribir la clave desde cualquier lado.
const LLAVE_CLAVE_FAMILIAR = "prueba_moveClaveFamiliarGuardada"; // COPIA DE PRUEBA: separada del portal real

let modoFamilia = false; // true mientras se está viendo el perfil vía clave familiar
let datosHijasFamilia = []; // perfiles completos de las hermanas (ya cargados, sin llamadas extra)
let nombreFamiliaActual = "";
let familiaIdActual = null; // ID del registro en FAMILIAS PORTAL, para poder cambiar su clave
let claveFamiliarActual = ""; // la clave familiar con la que se entró, se usa para confirmar el cambio
let hermanaSeleccionadaUnir = null; // hermana elegida en el buscador de "unir con otra hija"
let hijaSeleccionadaRecuperarFamiliar = null; // hija elegida en el buscador de "olvidé la clave familiar"

function guardarClaveFamiliarLocal(clave, nombreFamilia) {
  try {
    localStorage.setItem(LLAVE_CLAVE_FAMILIAR, JSON.stringify({ clave, nombreFamilia }));
  } catch (e) {
    // Igual que arriba: si no se puede guardar, el portal sigue
    // funcionando, solo no ofrece el atajo la próxima vez.
  }
}

function cargarClaveFamiliarLocal() {
  try {
    return JSON.parse(localStorage.getItem(LLAVE_CLAVE_FAMILIAR) || "null");
  } catch (e) {
    return null;
  }
}

function borrarClaveFamiliarLocal() {
  try {
    localStorage.removeItem(LLAVE_CLAVE_FAMILIAR);
  } catch (e) {}
}

function actualizarBotonFamiliaGuardada() {
  const btn = el("btnEntrarFamiliaGuardada");
  if (!btn) return;
  const guardado = cargarClaveFamiliarLocal();
  if (guardado && guardado.clave) {
    btn.hidden = false;
    btn.textContent = `👨‍👩‍👧‍👦 Entrar como ${guardado.nombreFamilia || "familia"}`;
  } else {
    btn.hidden = true;
  }
}

// Lugar original del botón de historial y del bloque de objetivo
// mensual en el HTML estático, para poder devolverlos ahí antes de
// cada render (ver renderPerfil) — evita el bug de "nodo huérfano" si
// cont.innerHTML se limpia mientras el nodo sigue adentro.
let btnHistorialPagosPadreOriginal = null;
let btnHistorialPagosHermanoOriginal = null;
let bloqueObjetivosMensualesPadreOriginal = null;
let bloqueObjetivosMensualesHermanoOriginal = null;

// Intervalo para revisar mensajes nuevos del chat mientras esa
// pantalla está abierta (se detiene al salir, ver mostrarPantalla).
let chatPollingInterval = null;
let maestraSeleccionadaChat = null;


const ESTADOS_BADGE = {
  PAGADO: "badge-pagado",
  PENDIENTE: "badge-pendiente",
  AUSENTE: "badge-malo",
  ANULADO: "badge-malo",
  "EN REVISION": "badge-neutro",
  PRUEBA: "badge-neutro",
  GENERADO: "badge-neutro",
};

function claseBadge(texto) {
  const clave = (texto || "").toString().trim().toUpperCase();
  return ESTADOS_BADGE[clave] || null;
}

function el(id) {
  return document.getElementById(id);
}

// ---------- decoración de temporada (fechas especiales) ----------

// Las fechas, emojis y letreros viven en temas-fecha.js (compartido con
// el Panel de Clase y el Biométrico). "Hoy" se calcula en hora de
// Guatemala, no la del dispositivo. Para probar un tema sin esperar a
// su fecha: ?temaPrueba=nombreDelTema al final del link.

function obtenerTemaDelDia() {
  return TemasFecha.temaDeHoy();
}

// Compara solo mes y día (ignora el año) contra la fecha "AAAA-MM-DD"
// que manda el campo CUMPLEAÑOS, usando el día de hoy en Guatemala.
function esHoyElCumpleanos(fechaISO) {
  return TemasFecha.esCumpleHoy(fechaISO);
}

function aplicarDecoracion(tema, nombre) {
  TemasFecha.aplicar(tema, {
    contenedor: el("temaDecoracion"),
    banner: el("temaBanner"),
    nombre,
  });
}

function mostrarPantalla(id) {
  const pantallas = [
    "pantallaCargando",
    "pantallaAlumna",
    "pantallaClave",
    "pantallaPerfil",
    "pantallaEvaluaciones",
    "pantallaHistorialPagos",
    "pantallaMensajesAnuncios",
    "pantallaMensajesMaestra",
    "pantallaReconocimientos",
    "pantallaEstadoTrajes",
    "pantallaVideoShow",
    "pantallaActualizaDatos",
    "pantallaFotoShow",
    "pantallaAvisosEntradas",
    "pantallaInfoImportante",
    "pantallaSelectorMaestra",
    "pantallaChat",
    "pantallaEvalMaestras",
    "pantallaEvalForm",
  ];
  // Hasta 10 min tras publicar, un index.html viejo en caché puede cargar este
  // portal.js nuevo (GitHub Pages ignora el ?v=): lo que aún no existe se salta.
  pantallas.filter((p) => el(p)).forEach((p) => {
    el(p).hidden = p !== id;
  });
  // Si nos vamos de la pantalla de chat, dejamos de revisar mensajes
  // nuevos cada pocos segundos (no tiene sentido seguir preguntando
  // si ya no se está viendo).
  if (id !== "pantallaChat") {
    detenerPollingChat();
  }
  mostrarError("");
  // Menú nuevo (portal-menu.js, 2026-12-22): pestañas, barra de abajo y el
  // botón «atrás» del teléfono. Si un index.html viejo no lo cargó, no pasa nada.
  if (window.PortalMenu) window.PortalMenu.alMostrarPantalla(id);
}

function mostrarError(msg) {
  el("mensajeError").textContent = msg || "";
}

// ==========================================
// MODO MANTENIMIENTO
// ==========================================
// Recepción puede cerrar el portal ("Mantenimiento" o "Mejoras"). El
// Worker responde 503 con { mantenimiento: true } a CUALQUIER acción
// del portal, así que basta con revisarlo aquí: tanto al abrir la
// página como en la siguiente acción de quien ya tenía sesión, se
// tapa todo con la pantalla de aviso.
//
// Acceso de prueba: Recepción (ya autenticada, mismo dominio) guarda
// una ficha firmada por el Worker en localStorage; se manda en cada
// llamada y el Worker la verifica. Vence sola a las 12 horas.
const LLAVE_ACCESO_PRUEBA_PORTAL = "move_acceso_prueba_portal";

function leerAccesoPruebaPortal() {
  try {
    const guardado = JSON.parse(localStorage.getItem(LLAVE_ACCESO_PRUEBA_PORTAL) || "null");
    if (!guardado || !guardado.ficha || Date.now() > Number(guardado.expira)) {
      localStorage.removeItem(LLAVE_ACCESO_PRUEBA_PORTAL);
      return "";
    }
    return guardado.ficha;
  } catch (e) {
    return "";
  }
}

const TEXTOS_MANTENIMIENTO = {
  Mantenimiento: {
    icono: "🔧",
    titulo: "Estamos dando mantenimiento al portal 🔧",
    texto: "Vuelve a intentarlo en un ratito 💕",
  },
  Mejoras: {
    icono: "✨",
    titulo: "¡Estamos preparando algo nuevo para ti! ✨",
    texto: "El portal regresa muy pronto 💃",
  },
};

function mostrarAvisoMantenimiento(estado, mensaje) {
  const t = TEXTOS_MANTENIMIENTO[estado] || TEXTOS_MANTENIMIENTO.Mantenimiento;
  let capa = document.getElementById("avisoMantenimientoPortal");
  if (!capa) {
    const estilo = document.createElement("style");
    estilo.textContent = `
      #avisoMantenimientoPortal{position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;
        padding:24px 16px;background:linear-gradient(160deg,#fff0f7 0%,#ffd6ea 55%,#ffc2df 100%);
        font-family:"Poppins",system-ui,sans-serif;text-align:center;overflow-y:auto}
      #avisoMantenimientoPortal .aviso-mant-caja{max-width:420px;width:100%;background:#fff;border-radius:24px;
        padding:32px 24px;box-shadow:0 12px 40px rgba(239,75,155,.25)}
      #avisoMantenimientoPortal img{width:96px;height:auto;margin:0 auto 12px;display:block}
      #avisoMantenimientoPortal .aviso-mant-marca{margin:0 0 18px;font-weight:700;letter-spacing:.08em;color:#ef4b9b;font-size:.8rem}
      #avisoMantenimientoPortal .aviso-mant-icono{font-size:3rem;margin:0 0 8px}
      #avisoMantenimientoPortal h1{font-size:1.3rem;line-height:1.35;margin:0 0 10px;color:#2b2b2b}
      #avisoMantenimientoPortal .aviso-mant-texto{margin:0 0 14px;color:#555;font-size:1rem}
      #avisoMantenimientoPortal .aviso-mant-extra{margin:0 0 18px;padding:10px 14px;border-radius:14px;
        background:#fff0f7;color:#e0245e;font-weight:600}
      #avisoMantenimientoPortal button{border:0;border-radius:999px;padding:14px 28px;font:inherit;font-weight:700;
        color:#fff;background:linear-gradient(90deg,#ff6b9d,#e0245e);cursor:pointer;width:100%}`;
    document.head.appendChild(estilo);
    capa = document.createElement("div");
    capa.id = "avisoMantenimientoPortal";
    capa.setAttribute("role", "alert");
    document.body.appendChild(capa);
  }
  capa.innerHTML = "";
  const caja = document.createElement("div");
  caja.className = "aviso-mant-caja";
  const logo = document.createElement("img");
  logo.src = "../logo.png";
  logo.alt = "Move Dance Academy";
  const marca = document.createElement("p");
  marca.className = "aviso-mant-marca";
  marca.textContent = "MOVE DANCE ACADEMY";
  const icono = document.createElement("p");
  icono.className = "aviso-mant-icono";
  icono.textContent = t.icono;
  const titulo = document.createElement("h1");
  titulo.textContent = t.titulo;
  const texto = document.createElement("p");
  texto.className = "aviso-mant-texto";
  texto.textContent = t.texto;
  caja.append(logo, marca, icono, titulo, texto);
  if (mensaje) {
    const extra = document.createElement("p");
    extra.className = "aviso-mant-extra";
    extra.textContent = mensaje;
    caja.appendChild(extra);
  }
  const boton = document.createElement("button");
  boton.type = "button";
  boton.textContent = "Intentar de nuevo";
  boton.addEventListener("click", () => window.location.reload());
  caja.appendChild(boton);
  capa.appendChild(caja);
}

async function llamarWorker(payload) {
  const accesoPrueba = leerAccesoPruebaPortal();
  const res = await fetch(WORKER_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(accesoPrueba ? { ...payload, accesoPruebaPortal: accesoPrueba } : payload),
  });
  const datos = await res.json();
  if (datos.mantenimiento) {
    mostrarAvisoMantenimiento(datos.estado, datos.mensaje);
    throw new Error(datos.error || "El portal no está disponible en este momento.");
  }
  if (!datos.success) {
    throw new Error(datos.error || "Ocurrió un error inesperado.");
  }
  return datos;
}

async function iniciar() {
  aplicarDecoracion(obtenerTemaDelDia());
  mostrarPantalla("pantallaCargando");
  actualizarBotonFamiliaGuardada();
  try {
    const datos = await llamarWorker({ accion: "alumnas" });
    alumnas = datos.alumnas || [];
    renderAlumnas("");
    mostrarPantalla("pantallaAlumna");
  } catch (e) {
    mostrarPantalla("pantallaAlumna");
    mostrarError("No se pudo conectar: " + e.message);
  }
}

function renderAlumnas(filtro) {
  const cont = el("listaAlumnas");
  cont.innerHTML = "";
  const texto = (filtro || "").trim().toLowerCase();

  // Ya no mostramos el listado completo de alumnas al abrir el portal
  // (por privacidad, para que un papá no vea los nombres de todas las
  // demás). Solo aparece algo aquí cuando escriben un nombre a buscar.
  if (!texto) {
    const aviso = document.createElement("p");
    aviso.className = "lista-alumnas-aviso";
    aviso.textContent = "Escribe el nombre de tu bailarina para buscarla.";
    cont.appendChild(aviso);
    return;
  }

  const filtradas = alumnas.filter((a) => a.nombre.toLowerCase().includes(texto));

  if (filtradas.length === 0) {
    const vacio = document.createElement("p");
    vacio.className = "lista-alumnas-aviso";
    vacio.textContent = "No encontramos ese nombre. Revisa cómo lo escribiste.";
    cont.appendChild(vacio);
    return;
  }

  filtradas.slice(0, 30).forEach((a) => {
    const btn = document.createElement("button");
    btn.textContent = a.nombre;
    btn.addEventListener("click", () => seleccionarAlumna(a));
    cont.appendChild(btn);
  });
}

function seleccionarAlumna(a) {
  alumnaSeleccionada = a;
  el("nombreElegido").textContent = a.nombre;
  el("inputClave").value = "";
  el("mensajeRecuperarClave").hidden = true;
  mostrarPantalla("pantallaClave");
  el("inputClave").focus();
}

async function entrar() {
  const clave = el("inputClave").value.trim();
  if (!clave) {
    mostrarError("Escribe tu clave del portal.");
    return;
  }

  const btn = el("btnEntrar");
  btn.disabled = true;
  const textoOriginal = btn.textContent;
  btn.textContent = "Entrando...";
  mostrarError("");

  try {
    const datos = await llamarWorker({
      accion: "entrar",
      alumnaId: alumnaSeleccionada.id,
      clave,
    });
    claveActual = clave;
    modoFamilia = false;
    datosHijasFamilia = [];
    familiaIdActual = null;
    claveFamiliarActual = "";

    mostrarPerfilDesdeDatos(datos);
  } catch (e) {
    mostrarError(e.message);
    el("inputClave").value = "";
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
}

// ---------- entrar con clave familiar (funciona en cualquier dispositivo) ----------

async function entrarConClaveFamiliar(claveGuardada) {
  const esAtajo = claveGuardada !== undefined;
  const clave = (esAtajo ? claveGuardada : el("inputClaveFamiliar").value).toString().trim();

  if (!clave) {
    mostrarError("Escribe la clave familiar.");
    return;
  }

  const btn = esAtajo ? el("btnEntrarFamiliaGuardada") : el("btnEntrarFamilia");
  btn.disabled = true;
  const textoOriginal = btn.textContent;
  btn.textContent = "Entrando...";
  mostrarError("");

  try {
    const datos = await llamarWorker({ accion: "entrarFamilia", claveFamiliar: clave });
    const hijas = datos.hijas || [];
    if (!hijas.length) {
      throw new Error("Esta familia no tiene hijas para mostrar.");
    }

    modoFamilia = true;
    datosHijasFamilia = hijas;
    nombreFamiliaActual = datos.nombreFamilia || "";
    familiaIdActual = datos.familiaId || null;
    claveFamiliarActual = clave;
    guardarClaveFamiliarLocal(clave, nombreFamiliaActual);
    actualizarBotonFamiliaGuardada();

    el("inputClaveFamiliar").value = "";
    el("bloqueClaveFamiliar").hidden = true;

    mostrarPerfilDesdeDatos(hijas[0]);
  } catch (e) {
    if (esAtajo) {
      // La clave guardada ya no sirve (la cambiaron en Airtable) —
      // la quitamos para no seguir ofreciéndola sola.
      borrarClaveFamiliarLocal();
      actualizarBotonFamiliaGuardada();
    }
    mostrarError(e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
}

// ---------- pinta en pantalla el perfil ya cargado de una alumna ----------
// La usan "entrar" (login individual) y "entrarConClaveFamiliar"
// (varias hermanas de una vez) — así el render queda en un solo
// lugar sin importar de dónde vinieron los datos.
function mostrarPerfilDesdeDatos(datos) {
  alumnaSeleccionada = { id: datos.id, nombre: datos.nombre };

  renderChipsFamilia();
  renderPerfil(datos);
  mesSinMensualidadActual = datos.mesSinMensualidad || null;
  renderPago(datos.pago);
  renderPagosEspeciales(datos.pagosEspeciales);
  el("inputClaveNueva").value = "";
  el("inputClaveConfirmar").value = "";
  el("mensajeClaveOk").hidden = true;
  el("inputClaveFamiliarNueva").value = "";
  el("inputClaveFamiliarConfirmar").value = "";
  el("mensajeClaveFamiliarOk").hidden = true;
  el("bloqueUnirFamilia").hidden = true;
  el("bloqueConfirmarUnir").hidden = true;
  el("buscarHermanaUnir").value = "";
  el("listaHermanaUnir").innerHTML = "";
  hermanaSeleccionadaUnir = null;
  actualizarSeccionCambiarClave();

  // El cumpleaños de HOY es más especial que el tema del mes, así
  // que si es su día, ese decora por encima de Halloween/Navidad.
  const filaCumple = (datos.perfil || []).find((f) => f.campo === "CUMPLEAÑOS");
  const esCumpleHoy = filaCumple && esHoyElCumpleanos(filaCumple.valor);
  const tema = esCumpleHoy ? "cumple" : obtenerTemaDelDia();
  aplicarDecoracion(tema, datos.nombre || alumnaSeleccionada.nombre);

  mostrarPantalla("pantallaPerfil");
  window.scrollTo({ top: 0, behavior: "smooth" });

  // No se espera (sin "await" a propósito): revisa/ofrece activar las
  // notificaciones push en segundo plano, sin retrasar que se vea el
  // perfil. Ver sección "NOTIFICACIONES PUSH" más abajo.
  actualizarBloqueNotificacionesPush();

  // Igual, en segundo plano: el botón de evaluar maestras solo aparece
  // si Recepción tiene la evaluación encendida.
  actualizarBotonEvaluarMaestras();

  // Igual: el botón "👗 Estado de trajes" solo aparece si Recepción lo
  // encendió y la alumna está en algún baile activo.
  actualizarTrajeShow();
  actualizarFotoShow();
  actualizarAvisoEntradas();
  // "🎬 Comprar Video Show" (video-show.js; si un index.html viejo no lo
  // cargó, no existe y no pasa nada).
  if (typeof window.actualizarVideoShow === "function") window.actualizarVideoShow();
  // «📝 Actualiza tus datos» (actualizacion-datos.js; mismo cuidado).
  if (typeof window.actualizarActualizacionDatos === "function") window.actualizarActualizacionDatos();

  // Los Mensajes de Recepción y los Avisos de la maestra ya NO se
  // muestran solos al entrar — quedan detrás de sus propios botones
  // ("📢 Mensajes de Recepción" / "👩‍🏫 Mensajes de tu maestra"), cada
  // uno abre su propia pantalla con TODO el historial de este mes y
  // la fecha/hora exacta de cada uno (ver secciones "MENSAJES DE
  // RECEPCIÓN" y "AVISO DE LA MAESTRA" más abajo) — así queda un
  // registro real al que se puede volver, en vez de un mensaje que
  // aparece un momento y ya.

  // El panel de ingresos del mes se arma plegado (no pide datos al
  // Worker hasta que lo abran) — ver sección más abajo.
  cargarAsistenciaMes();

  // Saludo de bienvenida + racha: igual que las notificaciones push y
  // el botón de evaluar, en segundo plano (sin "await") para no
  // retrasar que se vea el perfil. Los reconocimientos ya NO se piden
  // aquí — viven detrás de su propio botón "💗 Mis reconocimientos"
  // (ver sección más abajo), igual que Mensajes de Recepción/maestra.
  cargarResumenAsistencia();
}

// ==========================================
// SALUDO SEMANAL + RACHA DE ASISTENCIA (estilo Duolingo)
// Piden juntos en una sola llamada al Worker (obtenerResumenAsistencia)
// porque las dos vistas salen del mismo historial de asistencia. La
// racha se calcula en semanas (lunes a sábado, hora Guatemala)
// consecutivas con al menos una clase — ver el comentario de la
// regla completa junto a obtenerResumenAsistencia en el Worker.
//
// El saludo se elige al azar entre varias variantes cada vez que entra
// al portal (una lista si ya vino esta semana, otra si todavía no),
// para que no se sienta repetitivo.
// ==========================================
const SALUDOS_CON_CLASE = [
  (nombre, n, s) => `¡Hola ${nombre}! Esta semana ya llevas ${n} clase${s} 💪 ¡Sigue así!`,
  (nombre, n, s) => `¡${nombre}, qué constancia! Ya son ${n} clase${s} esta semana 🌟`,
  (nombre, n, s) => `Esta semana llevas ${n} clase${s}, ${nombre} — se nota tu esfuerzo 💗`,
  (nombre, n, s) => `¡${n} clase${s} esta semana, ${nombre}! Así se hace 🩰`,
  (nombre, n, s) => `¡Vas increíble, ${nombre}! ${n} clase${s} esta semana y contando 🔥`,
];

const SALUDOS_SIN_CLASE = [
  (nombre) => `¡Hola ${nombre}! Te esperamos esta semana 🩰`,
  (nombre) => `${nombre}, esta semana te extrañamos en clase — ¡nos vemos pronto! 💗`,
  (nombre) => `¡Hola ${nombre}! Todavía hay tiempo esta semana para venir a bailar 💃`,
  (nombre) => `${nombre}, te esperamos con los brazos abiertos esta semana 🌸`,
  (nombre) => `¡Hola ${nombre}! Esta semana es perfecta para venir a movernos juntas ✨`,
];

function elegirSaludoSemanal(primerNombre, clasesSemana) {
  if (clasesSemana > 0) {
    const plantilla = SALUDOS_CON_CLASE[Math.floor(Math.random() * SALUDOS_CON_CLASE.length)];
    return plantilla(primerNombre, clasesSemana, clasesSemana === 1 ? "" : "s");
  }
  const plantilla = SALUDOS_SIN_CLASE[Math.floor(Math.random() * SALUDOS_SIN_CLASE.length)];
  return plantilla(primerNombre);
}

async function cargarResumenAsistencia() {
  const bloque = el("bloqueSaludoSemanal");
  if (!alumnaSeleccionada) {
    bloque.hidden = true;
    return;
  }
  const alumnaDeEstaConsulta = alumnaSeleccionada.id;
  const primerNombre = (alumnaSeleccionada.nombre || "").split(" ")[0] || alumnaSeleccionada.nombre || "";

  try {
    const datos = await llamarWorker({
      accion: "obtenerResumenAsistencia",
      alumnaId: alumnaDeEstaConsulta,
      ...credencialesAlumna(),
    });
    // Si mientras tanto cambió de hermana, esta respuesta ya no aplica.
    if (!alumnaSeleccionada || alumnaSeleccionada.id !== alumnaDeEstaConsulta) return;

    el("textoSaludoSemanal").textContent = elegirSaludoSemanal(primerNombre, datos.clasesSemana);
    document.dispatchEvent(new CustomEvent("portal:resumen", { detail: { alumnaId: alumnaDeEstaConsulta, racha: datos.racha || 0, clasesSemana: datos.clasesSemana || 0 } }));
    bloque.hidden = false;

    const bloqueRacha = el("bloqueRacha");
    if (datos.racha > 0) {
      el("rachaNumero").textContent = datos.racha;
      el("rachaExplicacion").textContent =
        datos.racha === 1
          ? "semana seguida de asistencia, sin faltar ninguna"
          : "semanas seguidas de asistencia, sin faltar ninguna";
      bloqueRacha.hidden = false;
    } else {
      bloqueRacha.hidden = true;
    }
  } catch (e) {
    bloque.hidden = true;
    // El Inicio quita la tarjeta de racha en vez de quedarse «cargando».
    document.dispatchEvent(new CustomEvent("portal:resumen", { detail: { alumnaId: alumnaDeEstaConsulta, racha: null } }));
  }
}

// ==========================================
// RECONOCIMIENTOS DE MAESTRA A ALUMNA
// Viven detrás del botón "💗 Mis reconocimientos" (igual que Mensajes
// de Recepción/maestra) — TODO el historial, agrupado por año (el
// actual arriba) y dentro de cada año por mes (el más reciente
// arriba). El Worker borra solo, cada día, los reconocimientos de un
// año que ya cerró (ver limpiarReconocimientosAnioAnterior en
// worker.js), así que en la práctica aquí casi siempre se ve un solo
// año — pero el agrupado queda listo por si algún borrado se atrasa.
// ==========================================
el("btnMisReconocimientos").addEventListener("click", abrirReconocimientos);
el("btnAtrasReconocimientos").addEventListener("click", () => mostrarPantalla("pantallaPerfil"));

const MESES_RECONOCIMIENTOS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

function formatearFechaReconocimiento(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString("es-GT", {
      timeZone: "America/Guatemala",
      day: "numeric",
      month: "short",
    });
  } catch (e) {
    return "";
  }
}

// Año y mes (1-12) del calendario de Guatemala para una fecha ISO —
// para agrupar, no basta con new Date(iso).getFullYear()/getMonth()
// porque esos usan la hora local del navegador, no la de Guatemala.
function anioMesGuatemala(iso) {
  const partes = new Date(iso).toLocaleDateString("en-CA", {
    timeZone: "America/Guatemala",
    year: "numeric",
    month: "numeric",
  });
  const [anio, mes] = partes.split("-").map(Number);
  return { anio, mes };
}

function crearTarjetaReconocimiento(r) {
  const caja = document.createElement("div");
  caja.className = "tarjeta-reconocimiento";

  const cabecera = document.createElement("div");
  cabecera.className = "tarjeta-reconocimiento-cabecera";

  const maestra = document.createElement("span");
  maestra.className = "tarjeta-reconocimiento-maestra";
  maestra.textContent = "👩‍🏫 " + (r.maestra || "Tu maestra");
  cabecera.appendChild(maestra);

  const fecha = document.createElement("span");
  fecha.className = "tarjeta-reconocimiento-fecha";
  fecha.textContent = formatearFechaReconocimiento(r.fecha);
  cabecera.appendChild(fecha);

  caja.appendChild(cabecera);

  const mensaje = document.createElement("p");
  mensaje.className = "tarjeta-reconocimiento-mensaje";
  mensaje.textContent = r.mensaje;
  caja.appendChild(mensaje);

  if (r.grupo) {
    const grupo = document.createElement("p");
    grupo.className = "tarjeta-reconocimiento-grupo";
    grupo.textContent = r.grupo;
    caja.appendChild(grupo);
  }

  caja.appendChild(filaReaccionesReconocimiento(r));
  return caja;
}

// Reacciones (2026-10-14): opcionales, una por mensaje. Tocar la elegida
// la quita, tocar otra la cambia. Nada se marca solo: la maestra solo se
// entera si reaccionan (no hay "leído"). El Worker revisa que el
// reconocimiento sea de esta alumna.
const REACCIONES_RECONOCIMIENTO = [
  { emoji: "❤️", nombre: "Me encanta" },
  { emoji: "🥰", nombre: "Qué lindo" },
  { emoji: "👏", nombre: "Aplausos" },
  { emoji: "🤩", nombre: "Wow" },
  { emoji: "🙏", nombre: "Gracias" },
];

function filaReaccionesReconocimiento(r) {
  const fila = document.createElement("div");
  fila.className = "reacciones-reconocimiento";
  fila.setAttribute("role", "group");
  fila.setAttribute("aria-label", "Reaccionar a este reconocimiento");
  const pintar = () => {
    fila.querySelectorAll(".reaccion-btn").forEach((b) => {
      const elegida = b.dataset.emoji === r.reaccion;
      b.classList.toggle("elegida", elegida);
      b.setAttribute("aria-pressed", String(elegida));
    });
  };
  REACCIONES_RECONOCIMIENTO.forEach(({ emoji, nombre }) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "reaccion-btn";
    b.dataset.emoji = emoji;
    b.textContent = emoji;
    b.title = nombre;
    b.setAttribute("aria-label", nombre);
    b.addEventListener("click", async () => {
      if (fila.dataset.guardando) return;
      const anterior = r.reaccion || "";
      const nueva = anterior === emoji ? "" : emoji;
      // Se ve al instante; si el Worker falla, se regresa a como estaba.
      r.reaccion = nueva;
      pintar();
      b.classList.remove("rebote");
      void b.offsetWidth;
      b.classList.add("rebote");
      fila.dataset.guardando = "1";
      try {
        await llamarWorker({
          accion: "reaccionarReconocimiento",
          alumnaId: alumnaSeleccionada.id,
          reconocimientoId: r.id,
          reaccion: nueva,
          ...credencialesAlumna(),
        });
      } catch (e) {
        r.reaccion = anterior;
        pintar();
        mostrarError(e.message);
      }
      delete fila.dataset.guardando;
    });
    fila.appendChild(b);
  });
  pintar();
  return fila;
}

function renderReconocimientosAgrupados(reconocimientos) {
  const cont = el("listaReconocimientos");
  cont.innerHTML = "";

  if (!reconocimientos.length) {
    cont.innerHTML = '<p class="lista-alumnas-aviso">Todavía no tienes reconocimientos de tus maestras.</p>';
    return;
  }

  // Ya vienen del Worker más recientes primero; solo hay que partirlos
  // en grupos consecutivos por año y luego por mes, sin volver a ordenar.
  const porAnio = new Map();
  reconocimientos.forEach((r) => {
    const { anio, mes } = anioMesGuatemala(r.fecha);
    if (!porAnio.has(anio)) porAnio.set(anio, new Map());
    const porMes = porAnio.get(anio);
    if (!porMes.has(mes)) porMes.set(mes, []);
    porMes.get(mes).push(r);
  });

  porAnio.forEach((porMes, anio) => {
    const tituloAnio = document.createElement("p");
    tituloAnio.className = "reconocimientos-anio-titulo";
    tituloAnio.textContent = String(anio);
    cont.appendChild(tituloAnio);

    porMes.forEach((delMes, mes) => {
      const tituloMes = document.createElement("p");
      tituloMes.className = "reconocimientos-mes-titulo";
      tituloMes.textContent = MESES_RECONOCIMIENTOS[mes - 1] || "";
      cont.appendChild(tituloMes);

      const lista = document.createElement("div");
      lista.className = "lista-reconocimientos";
      delMes.forEach((r) => lista.appendChild(crearTarjetaReconocimiento(r)));
      cont.appendChild(lista);
    });
  });
}

async function abrirReconocimientos() {
  mostrarPantalla("pantallaReconocimientos");
  const cont = el("listaReconocimientos");
  cont.innerHTML = '<p class="lista-alumnas-aviso">Cargando...</p>';

  if (!alumnaSeleccionada || !alumnaSeleccionada.id) {
    cont.innerHTML = "";
    return;
  }

  try {
    const datos = await llamarWorker({ accion: "reconocimientosDeAlumna", alumnaId: alumnaSeleccionada.id, ...credencialesAlumna() });
    renderReconocimientosAgrupados(datos.reconocimientos || []);
  } catch (e) {
    cont.innerHTML = "";
    mostrarError(e.message);
  }
}

// ==========================================
// MENSAJES DE RECEPCIÓN (anuncios/recordatorios generales que
// Recepción manda a todas las familias — ej. "no hay clases el
// lunes") — viven detrás del botón "📢 Mensajes de Recepción" en el
// perfil, con fecha y hora de cuándo se mandó cada uno, para que quede
// un registro real al que la familia pueda volver. Solo se muestran
// los del MES EN CURSO; el mes que viene, esta pantalla simplemente
// deja de traerlos (el historial completo se queda guardado para
// siempre en Airtable, tabla ANUNCIOS, eso nunca se borra).
// ==========================================

// Fecha y hora en la zona horaria de Guatemala, en un formato corto y
// legible (ej. "15 ago, 3:45 p.m.") — mismo formato que ya se usa para
// los videos de clase, para que el portal se vea consistente.
function formatearFechaHoraMensajePortal(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("es-GT", {
      timeZone: "America/Guatemala",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch (e) {
    return "";
  }
}

el("btnMensajesAnuncios").addEventListener("click", abrirMensajesAnuncios);
el("btnAtrasMensajesAnuncios").addEventListener("click", () => mostrarPantalla("pantallaPerfil"));

async function abrirMensajesAnuncios() {
  mostrarPantalla("pantallaMensajesAnuncios");
  const cont = el("listaMensajesAnuncios");
  cont.innerHTML = '<p class="lista-alumnas-aviso">Cargando...</p>';

  try {
    const datos = await llamarWorker({ accion: "obtenerAnunciosMes", publico: "Familias" });
    renderMensajesAnuncios(datos.anuncios || []);
  } catch (e) {
    cont.innerHTML = "";
    mostrarError(e.message);
  }
}

function renderMensajesAnuncios(anuncios) {
  const cont = el("listaMensajesAnuncios");
  cont.innerHTML = "";

  if (!anuncios.length) {
    cont.innerHTML = '<p class="lista-alumnas-aviso">Todavía no hay mensajes de Recepción este mes.</p>';
    return;
  }

  anuncios.forEach((a) => {
    const caja = document.createElement("div");
    caja.style.cssText =
      "background:#fff0f6;border:1px solid #ffd3e6;border-radius:14px;padding:12px 14px;margin:0 0 10px;";

    const fecha = document.createElement("p");
    fecha.textContent = "🕐 " + formatearFechaHoraMensajePortal(a.fecha);
    fecha.style.cssText = "font-weight:700;font-size:11.5px;color:#a15277;margin:0 0 4px;";
    caja.appendChild(fecha);

    const titulo = document.createElement("p");
    titulo.textContent = "📢 " + a.titulo;
    titulo.style.cssText = "font-weight:700;font-size:14.5px;color:#c2185b;margin:0 0 4px;";
    caja.appendChild(titulo);

    const cuerpo = document.createElement("p");
    cuerpo.textContent = a.mensaje;
    cuerpo.style.cssText = "font-size:13.5px;color:#444;margin:0;white-space:pre-line;overflow-wrap:anywhere;";
    caja.appendChild(cuerpo);

    if (a.adjunto && a.adjunto.url) {
      caja.appendChild(crearAdjuntoAnuncio(a.adjunto));
    }

    cont.appendChild(caja);
  });
}

// La imagen/PDF que Recepción haya adjuntado al anuncio (opcional):
// si es imagen, se ve directo como miniatura clickeable; si es
// cualquier otra cosa (normalmente un PDF), se muestra como un enlace
// "Ver archivo" que lo abre en una pestaña nueva.
function crearAdjuntoAnuncio(adjunto) {
  const esImagen = (adjunto.tipo || "").startsWith("image/");

  if (esImagen) {
    const img = document.createElement("img");
    img.src = adjunto.url;
    img.alt = adjunto.filename || "Adjunto del anuncio";
    img.style.cssText = "display:block;max-width:100%;border-radius:10px;margin-top:10px;cursor:pointer;";
    img.addEventListener("click", () => window.open(adjunto.url, "_blank", "noopener"));
    return img;
  }

  const enlace = document.createElement("a");
  enlace.href = adjunto.url;
  enlace.target = "_blank";
  enlace.rel = "noopener";
  enlace.textContent = "📎 Ver " + (adjunto.filename || "archivo adjunto");
  enlace.style.cssText = "display:inline-block;margin-top:10px;font-size:13px;color:#c2185b;font-weight:600;text-decoration:underline;";
  return enlace;
}

// ==========================================
// MENSAJES DE TU MAESTRA (avisos que la maestra de cada grupo le manda
// SOLO a las alumnas de ESE grupo — a diferencia de los Mensajes de
// Recepción, que van a TODAS las familias) — viven detrás del botón
// "👩‍🏫 Mensajes de tu maestra" en el perfil, con fecha y hora de
// cuándo se mandó cada uno. Igual que los de Recepción, solo se
// muestran los del MES EN CURSO; el mes que viene esta pantalla deja
// de traerlos, pero el historial completo se queda guardado para
// siempre en Airtable, tabla AVISOS MAESTRA. Siempre llega por el
// Portal (nunca por WhatsApp).
// ==========================================

el("btnMensajesMaestra").addEventListener("click", abrirMensajesMaestra);
el("btnAtrasMensajesMaestra").addEventListener("click", () => mostrarPantalla("pantallaPerfil"));

async function abrirMensajesMaestra() {
  mostrarPantalla("pantallaMensajesMaestra");
  const cont = el("listaMensajesMaestra");
  cont.innerHTML = '<p class="lista-alumnas-aviso">Cargando...</p>';

  if (!alumnaSeleccionada || !alumnaSeleccionada.id) {
    cont.innerHTML = "";
    return;
  }

  try {
    const datos = await llamarWorker({ accion: "avisosMaestraDeAlumna", alumnaId: alumnaSeleccionada.id, ...credencialesAlumna() });
    renderMensajesMaestra(datos.avisos || []);
  } catch (e) {
    cont.innerHTML = "";
    mostrarError(e.message);
  }
}

function renderMensajesMaestra(avisos) {
  const cont = el("listaMensajesMaestra");
  cont.innerHTML = "";

  if (!avisos.length) {
    cont.innerHTML = '<p class="lista-alumnas-aviso">Todavía no hay mensajes de tu maestra este mes.</p>';
    return;
  }

  avisos.forEach((a) => {
    const caja = document.createElement("div");
    caja.style.cssText =
      "background:#f4f0ff;border:1px solid #ddd2ff;border-radius:14px;padding:12px 14px;margin:0 0 10px;";

    const firma = document.createElement("p");
    const deQuien = [a.maestra, a.grupo].filter(Boolean).join(" · ");
    firma.textContent = "👩‍🏫 " + (deQuien || "Tu maestra") + " · 🕐 " + formatearFechaHoraMensajePortal(a.fecha);
    firma.style.cssText = "font-weight:700;font-size:11.5px;color:#7a5cd6;margin:0 0 4px;";
    caja.appendChild(firma);

    const titulo = document.createElement("p");
    titulo.textContent = a.titulo;
    titulo.style.cssText = "font-weight:700;font-size:14.5px;color:#4b2ea8;margin:0 0 4px;";
    caja.appendChild(titulo);

    const cuerpo = document.createElement("p");
    cuerpo.textContent = a.mensaje;
    cuerpo.style.cssText = "font-size:13.5px;color:#444;margin:0;white-space:pre-line;overflow-wrap:anywhere;";
    caja.appendChild(cuerpo);

    if (a.adjunto && a.adjunto.url) {
      caja.appendChild(crearAdjuntoAnuncio(a.adjunto));
    }

    cont.appendChild(caja);
  });
}

// ==========================================
// INFORMACIÓN IMPORTANTE (avisos generales de Recepción para TODA la
// academia, no por alumna) — viven detrás del botón "📋 Información
// importante" en el perfil. A diferencia de los Mensajes de
// Recepción (que solo muestran el mes en curso), aquí se ve el
// historial completo del año, más reciente arriba, con todos sus
// adjuntos.
// ==========================================

el("btnInfoImportante").addEventListener("click", abrirInfoImportante);
el("btnAtrasInfoImportante").addEventListener("click", () => mostrarPantalla("pantallaPerfil"));

async function abrirInfoImportante() {
  mostrarPantalla("pantallaInfoImportante");
  const cont = el("listaInfoImportante");
  cont.innerHTML = '<p class="lista-alumnas-aviso">Cargando...</p>';

  try {
    const datos = await llamarWorker({ accion: "obtenerAvisosImportantes" });
    renderInfoImportante(datos.avisos || []);
  } catch (e) {
    cont.innerHTML = "";
    mostrarError(e.message);
  }
}

function renderInfoImportante(avisos) {
  const cont = el("listaInfoImportante");
  cont.innerHTML = "";

  if (!avisos.length) {
    cont.innerHTML = '<p class="lista-alumnas-aviso">Todavía no hay avisos de información importante.</p>';
    return;
  }

  avisos.forEach((a) => {
    const caja = document.createElement("div");
    caja.style.cssText =
      "background:#fff0f6;border:1px solid #ffd3e6;border-radius:14px;padding:12px 14px;margin:0 0 10px;";

    const fecha = document.createElement("p");
    fecha.textContent = "🕐 " + formatearFechaHoraMensajePortal(a.fecha);
    fecha.style.cssText = "font-weight:700;font-size:11.5px;color:#a15277;margin:0 0 4px;";
    caja.appendChild(fecha);

    const cuerpo = document.createElement("p");
    cuerpo.textContent = a.mensaje;
    cuerpo.style.cssText = "font-size:13.5px;color:#444;margin:0;white-space:pre-line;overflow-wrap:anywhere;";
    caja.appendChild(cuerpo);

    (a.adjuntos || []).forEach((adjunto) => {
      if (adjunto && adjunto.url) caja.appendChild(crearAdjuntoAnuncio(adjunto));
    });

    cont.appendChild(caja);
  });
}

// ==========================================
// AVISOS DE ENTRADAS (registro, turno y compra de la venta de
// entradas del show por turnos) — viven detrás del botón "🎟️ Avisos
// de entradas" en el perfil. A diferencia de los Mensajes de
// Recepción/Maestra, estos NUNCA se mandan por WhatsApp: reemplazan
// esos 3 WhatsApp de siempre (registro exitoso, "ya es tu turno" y
// confirmación de compra) — se ven únicamente aquí, y se quedan
// guardados para siempre (no se filtran por mes).
// ==========================================

// Recepción decide si el botón se ve (casilla AVISO ENTRADAS PORTAL,
// pantalla "🎟️ Venta de entradas"; se apaga solo el 1 de enero). Se
// pregunta al entrar al perfil. Arranca visible, como siempre estuvo; si
// el Worker no responde se deja como está (los avisos son importantes y
// un error pasajero no debería esconderlos).
async function actualizarAvisoEntradas() {
  try {
    const datos = await llamarWorker({ accion: "avisoEntradasPortalVisible" });
    el("btnAvisosEntradas").hidden = datos.activo !== true;
  } catch (e) {
    // Sin cambio.
  }
}

el("btnAvisosEntradas").addEventListener("click", abrirAvisosEntradas);
el("btnAtrasAvisosEntradas").addEventListener("click", () => mostrarPantalla("pantallaPerfil"));

async function abrirAvisosEntradas() {
  mostrarPantalla("pantallaAvisosEntradas");
  const cont = el("listaAvisosEntradas");
  cont.innerHTML = '<p class="lista-alumnas-aviso">Cargando...</p>';

  if (!alumnaSeleccionada || !alumnaSeleccionada.id) {
    cont.innerHTML = "";
    return;
  }

  try {
    const datos = await llamarWorker({ accion: "avisosEntradasDeAlumna", alumnaId: alumnaSeleccionada.id, ...credencialesAlumna() });
    // Recepción lo apagó mientras el perfil estaba abierto.
    if (datos.activo === false) {
      el("btnAvisosEntradas").hidden = true;
      mostrarPantalla("pantallaPerfil");
      return;
    }
    renderAvisosEntradas(datos.avisos || []);
  } catch (e) {
    cont.innerHTML = "";
    mostrarError(e.message);
  }
}

const ETIQUETA_POR_TIPO_AVISO_ENTRADAS = {
  Registro: "📝 Registro",
  Turno: "⏰ Tu turno",
  Compra: "🎉 Compra confirmada",
};

function renderAvisosEntradas(avisos) {
  const cont = el("listaAvisosEntradas");
  cont.innerHTML = "";

  if (!avisos.length) {
    cont.innerHTML = '<p class="lista-alumnas-aviso">Todavía no tienes avisos de entradas.</p>';
    return;
  }

  avisos.forEach((a) => {
    const caja = document.createElement("div");
    caja.style.cssText =
      "background:#fff7e6;border:1px solid #ffe1a8;border-radius:14px;padding:12px 14px;margin:0 0 10px;";

    const firma = document.createElement("p");
    firma.textContent =
      (ETIQUETA_POR_TIPO_AVISO_ENTRADAS[a.tipo] || "🎟️ Aviso") + " · 🕐 " + formatearFechaHoraMensajePortal(a.fecha);
    firma.style.cssText = "font-weight:700;font-size:11.5px;color:#a15a00;margin:0 0 4px;";
    caja.appendChild(firma);

    const cuerpo = document.createElement("p");
    cuerpo.textContent = a.mensaje;
    cuerpo.style.cssText = "font-size:13.5px;color:#444;margin:0;white-space:pre-line;overflow-wrap:anywhere;";
    caja.appendChild(cuerpo);

    cont.appendChild(caja);
  });
}

// -------------------------------------
// NOTIFICACIONES PUSH (aviso de asistencia por el Portal, en vez de
// WhatsApp) — cada familia decide desde Portal Recepción si sus avisos
// de asistencia llegan por WhatsApp o por el Portal; esto de aquí es
// SOLO para que, si eligieron "Portal", el navegador de la familia
// quede suscrito y pueda recibir esos avisos aunque no tenga el portal
// abierto (o el celular esté bloqueado).
// -------------------------------------

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

// iOS/iPadOS Safari SOLO entrega notificaciones push si el sitio está
// instalado en la pantalla de inicio (no funciona en una pestaña normal
// del navegador, sin importar el permiso que se conceda) — por eso, en
// iOS que todavía no está instalado como app, mostramos instrucciones
// en vez del botón de activar.
function esIOS() {
  return (
    /iP(hone|od|ad)/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function esInstaladoComoApp() {
  return (
    (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
    window.navigator.standalone === true
  );
}

function soportaNotificacionesPush() {
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

// IDs de todas las alumnas que se están viendo ahora mismo (una sola
// en modo individual, todas las hermanas en modo familia) — la
// suscripción de este navegador/dispositivo se guarda para cada una,
// así el aviso de asistencia de CUALQUIERA de ellas llega aquí.
function idsAlumnasActuales() {
  if (modoFamilia) return datosHijasFamilia.map((d) => d.id);
  return alumnaSeleccionada ? [alumnaSeleccionada.id] : [];
}

// Nombres de la(s) alumna(s) que quedan cubiertas por las
// notificaciones de ESTE navegador en este momento — en modo familia
// (clave familiar / hijas unidas) son TODAS las hermanas a la vez; si
// no, es solo la que está viendo ahorita. Se usa para que el botón de
// activar/desactivar diga con nombre y apellido a quién cubre, en vez
// de dejarlo ambiguo.
function nombresAlumnasActuales() {
  const nombres = modoFamilia ? datosHijasFamilia.map((d) => d.nombre) : alumnaSeleccionada ? [alumnaSeleccionada.nombre] : [];
  const limpios = nombres.filter(Boolean);
  if (!limpios.length) return "";
  if (limpios.length === 1) return limpios[0];
  return limpios.slice(0, -1).join(", ") + " y " + limpios[limpios.length - 1];
}

function asegurarBloqueNotificacionesPush() {
  let bloque = el("bloqueNotificacionesPush");
  if (bloque) return bloque;
  bloque = document.createElement("div");
  bloque.id = "bloqueNotificacionesPush";
  bloque.style.margin = "14px 0";
  // Con el menú nuevo tiene su lugar fijo en «Más».
  const lugar = el("lugarNotificacionesPush");
  if (lugar) {
    lugar.appendChild(bloque);
    return bloque;
  }
  const listaPerfil = el("perfilLista");
  if (listaPerfil && listaPerfil.parentNode) {
    listaPerfil.parentNode.insertBefore(bloque, listaPerfil);
  }
  return bloque;
}

function crearAvisoNotificacionesPush(texto, esOk) {
  const p = document.createElement("p");
  p.textContent = texto;
  p.style.cssText =
    "font-size:13.5px;padding:10px 14px;border-radius:12px;margin:0;" +
    (esOk ? "background:#eafff1;color:#1a7f4e;" : "background:#fff7e6;color:#8a5a00;");
  return p;
}

async function actualizarBloqueNotificacionesPush() {
  const bloque = asegurarBloqueNotificacionesPush();
  if (!bloque) return;
  bloque.innerHTML = "";

  if (!soportaNotificacionesPush()) {
    // Navegador viejo o sin soporte — no molestamos con ningún aviso,
    // esa familia simplemente sigue recibiendo por WhatsApp.
    return;
  }

  if (esIOS() && !esInstaladoComoApp()) {
    bloque.appendChild(
      crearAvisoNotificacionesPush(
        "📲 Para recibir las notificaciones de asistencia en este iPhone/iPad, agrega primero el portal a tu pantalla de inicio (botón Compartir → Agregar a pantalla de inicio) y ábrelo desde ahí.",
        false
      )
    );
    return;
  }

  let suscripcionActual = null;
  try {
    const registro = await registroServiceWorkerCopia();
    suscripcionActual = await registro.pushManager.getSubscription();

    // Si la suscripción que ya tiene este navegador quedó armada con
    // una llave VAPID VIEJA (por ejemplo, porque se tuvo que
    // regenerar), el navegador jamás la deja "reactivar" con la llave
    // nueva sin antes darla de baja — y mostrarle a la familia "ya
    // están activadas" sería mentira, porque esa suscripción vieja ya
    // no le sirve a los Workers. La damos de baja sola, sin pedirle
    // nada, para que abajo aparezca de nuevo el botón de activar y
    // quede al día con un solo toque.
    if (suscripcionActual) {
      const llaveActualBytes = new Uint8Array(suscripcionActual.options.applicationServerKey);
      const llaveEsperadaBytes = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
      const coinciden =
        llaveActualBytes.length === llaveEsperadaBytes.length &&
        llaveActualBytes.every((b, i) => b === llaveEsperadaBytes[i]);
      if (!coinciden) {
        try {
          const alumnaIds = idsAlumnasActuales();
          await llamarWorker({
            accion: "eliminarSuscripcionPush",
            alumnaIds,
            ...credencialesAlumna(),
            endpoint: suscripcionActual.endpoint,
          });
        } catch (e) {
          // No pasa nada si esto falla — igual la damos de baja del
          // navegador, y si quedó un registro viejo en Airtable el
          // Worker ya lo limpia solo la próxima vez que falle un envío.
        }
        await suscripcionActual.unsubscribe();
        suscripcionActual = null;
      }
    }
  } catch (e) {
    // Si algo falla revisando el estado actual, simplemente ofrecemos
    // el botón de activar más abajo.
  }

  if (Notification.permission === "granted" && suscripcionActual) {
    // Refuerzo silencioso: si el navegador YA tenía el permiso
    // concedido y una suscripción válida (por ejemplo, porque mamá ya
    // las había activado antes viendo el perfil de OTRA hija, sin
    // clave familiar), nos aseguramos de que la hija (o hijas) que se
    // están viendo AHORA MISMO también queden conectadas — sin que
    // haga falta tocar ningún botón. guardarSuscripcionPush ya
    // deduplica por endpoint, así que repetir esto no genera nada
    // duplicado, solo confirma que quede bien guardado.
    const idsParaReforzar = idsAlumnasActuales();
    if (idsParaReforzar.length) {
      llamarWorker({
        accion: "guardarSuscripcionPush",
        alumnaIds: idsParaReforzar,
        ...credencialesAlumna(),
        subscription: suscripcionActual.toJSON(),
      }).catch(() => {
        // Si falla, no interrumpimos nada — la próxima vez que se
        // abra el perfil se vuelve a intentar solo.
      });
    }

    const nombres = nombresAlumnasActuales();
    bloque.appendChild(
      crearAvisoNotificacionesPush(
        "🔔 Las notificaciones del portal están activadas en este dispositivo" +
          (nombres ? " para " + nombres + "." : "."),
        true
      )
    );
    const btnDesactivar = document.createElement("button");
    btnDesactivar.type = "button";
    btnDesactivar.className = "btn-enlace";
    btnDesactivar.textContent = "Desactivar notificaciones en este dispositivo";
    btnDesactivar.addEventListener("click", () => desactivarNotificacionesPush(btnDesactivar, suscripcionActual));
    bloque.appendChild(btnDesactivar);

    // Manda una notificación de PRUEBA real y muestra AQUÍ MISMO lo
    // que contestó el servicio de push — sirve para diagnosticar
    // cuando algo no está avisando (ej. falta configurar el Secret
    // VAPID_PRIVATE_KEY en Cloudflare, o la suscripción ya venció) sin
    // tener que revisar los logs del Worker.
    const btnProbar = document.createElement("button");
    btnProbar.type = "button";
    btnProbar.className = "btn-enlace";
    btnProbar.textContent = "🔔 Probar notificación";
    const resultadoProbar = document.createElement("p");
    resultadoProbar.style.cssText = "font-size:12.5px;color:#666;white-space:pre-line;margin:6px 0 0;";
    btnProbar.addEventListener("click", () => probarNotificacionesPush(btnProbar, resultadoProbar));
    bloque.appendChild(btnProbar);
    bloque.appendChild(resultadoProbar);
    return;
  }

  if (Notification.permission === "denied") {
    bloque.appendChild(
      crearAvisoNotificacionesPush(
        "🔕 Bloqueaste las notificaciones de este sitio. Si quieres recibir avisos por el portal, actívalas desde los ajustes de notificaciones de tu navegador.",
        false
      )
    );
    return;
  }

  const nombresParaActivar = nombresAlumnasActuales();
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn-secundario btn-ancho";
  btn.textContent = "🔔 Activar notificaciones" + (nombresParaActivar ? " para " + nombresParaActivar : " del portal");
  btn.addEventListener("click", () => activarNotificacionesPush(btn));
  bloque.appendChild(btn);
}

async function activarNotificacionesPush(btn) {
  const textoOriginal = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Activando...";
  mostrarError("");

  try {
    const permiso = await Notification.requestPermission();
    if (permiso !== "granted") {
      throw new Error("El permiso de notificaciones no quedó concedido.");
    }

    const registro = await registroServiceWorkerCopia();
    let suscripcion = await registro.pushManager.getSubscription();
    if (!suscripcion) {
      suscripcion = await registro.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
      });
    }

    const alumnaIds = idsAlumnasActuales();
    if (!alumnaIds.length) {
      throw new Error("No se pudo identificar a la alumna para guardar la suscripción.");
    }

    await llamarWorker({
      accion: "guardarSuscripcionPush",
      alumnaIds,
      ...credencialesAlumna(),
      subscription: suscripcion.toJSON(),
    });

    await actualizarBloqueNotificacionesPush();
  } catch (e) {
    mostrarError("No se pudieron activar las notificaciones: " + e.message);
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
}

// Quita las notificaciones SOLO de este navegador/dispositivo — si la
// familia tiene otro celular suscrito (ej. el de papá), ese sigue
// recibiendo avisos normal. Primero avisamos al Worker (mientras
// todavía tenemos a mano el "endpoint" de esta suscripción) y luego
// cancelamos la suscripción del lado del navegador.
async function desactivarNotificacionesPush(btn, suscripcion) {
  const textoOriginal = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Desactivando...";
  mostrarError("");

  try {
    const alumnaIds = idsAlumnasActuales();
    await llamarWorker({
      accion: "eliminarSuscripcionPush",
      alumnaIds,
      ...credencialesAlumna(),
      endpoint: suscripcion.endpoint,
    });
    await suscripcion.unsubscribe();
    await actualizarBloqueNotificacionesPush();
  } catch (e) {
    mostrarError("No se pudieron desactivar las notificaciones: " + e.message);
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
}

async function probarNotificacionesPush(btn, resultadoEl) {
  const textoOriginal = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Enviando...";
  resultadoEl.textContent = "";

  try {
    const alumnaIds = idsAlumnasActuales();
    const datos = await llamarWorker({ accion: "probarPushAlumna", alumnaId: alumnaIds[0], ...credencialesAlumna() });
    if (!datos.resultados || !datos.resultados.length) {
      resultadoEl.textContent = datos.resumen || "No hay ninguna suscripción guardada.";
    } else {
      resultadoEl.textContent = datos.resultados
        .map((r) => `Dispositivo ${r.dispositivo}: ${r.enviado ? "✅" : "❌"} ${r.detalle}`)
        .join("\n");
    }
  } catch (e) {
    resultadoEl.textContent = "❌ " + e.message;
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
}

// -------------------------------------
// INGRESOS DEL MES EN CURSO (marcas del biométrico)
// -------------------------------------
// Panel plegable (mismo patrón que "Objetivo mensual de clases" y
// "Videos de mis clases") con la lista de días/horas en que la alumna
// marcó su ingreso este mes. Se pregunta siempre por el mes Y año en
// curso — no se borra nada de Airtable, simplemente el mes siguiente
// esta lista vuelve a arrancar vacía sola, sin que nadie tenga que
// borrar nada a mano.
// -------------------------------------

const NOMBRES_MESES_LARGOS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

function asegurarBloqueAsistenciaMes() {
  let bloque = el("bloqueAsistenciaMes");
  if (bloque) return bloque;
  bloque = document.createElement("div");
  bloque.id = "bloqueAsistenciaMes";
  bloque.style.margin = "14px 0";
  // Con el menú nuevo vive en «Clases».
  const lugar = el("lugarAsistenciaMes");
  if (lugar) {
    lugar.appendChild(bloque);
    return bloque;
  }
  const listaPerfil = el("perfilLista");
  if (listaPerfil && listaPerfil.parentNode) {
    listaPerfil.parentNode.insertBefore(bloque, listaPerfil);
  }
  return bloque;
}

function cargarAsistenciaMes() {
  const bloque = asegurarBloqueAsistenciaMes();
  if (!bloque || !alumnaSeleccionada) return;
  bloque.innerHTML = "";

  const mesActual = NOMBRES_MESES_LARGOS[new Date().getMonth()];
  const textoCerrado = `📅 Ingresos de ${mesActual}`;
  const textoAbierto = `📅 Ocultar ingresos de ${mesActual}`;

  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "btn-secundario btn-ancho";
  btn.textContent = textoCerrado;

  const panel = document.createElement("div");
  panel.hidden = true;
  panel.style.marginTop = "10px";

  btn.addEventListener("click", async () => {
    if (panel.hidden && !panel.dataset.cargado) {
      panel.hidden = false;
      btn.textContent = textoAbierto;
      panel.innerHTML = '<p class="lista-alumnas-aviso">Cargando...</p>';
      try {
        const datos = await llamarWorker({ accion: "obtenerAsistenciaMes", alumnaId: alumnaSeleccionada.id, ...credencialesAlumna() });
        renderAsistenciaMes(panel, datos.registros || [], mesActual);
        panel.dataset.cargado = "1";
      } catch (e) {
        panel.innerHTML = `<p class="lista-alumnas-aviso">${e.message}</p>`;
      }
    } else {
      panel.hidden = !panel.hidden;
      btn.textContent = panel.hidden ? textoCerrado : textoAbierto;
    }
  });

  bloque.appendChild(btn);
  bloque.appendChild(panel);
}

function renderAsistenciaMes(panel, registros, mesActual) {
  panel.innerHTML = "";

  if (!registros.length) {
    const vacio = document.createElement("p");
    vacio.className = "lista-alumnas-aviso";
    vacio.textContent = `Todavía no hay ingresos registrados en ${mesActual}.`;
    panel.appendChild(vacio);
    return;
  }

  const contador = document.createElement("p");
  contador.className = "lista-alumnas-aviso";
  contador.textContent = `${registros.length} ingreso${registros.length === 1 ? "" : "s"} en ${mesActual}:`;
  panel.appendChild(contador);

  registros.forEach((r) => {
    const fila = document.createElement("p");
    fila.style.cssText =
      "font-size:13.5px;padding:9px 14px;margin:0 0 6px;border-radius:12px;background:#fff0f6;color:#8a3b5e;";
    fila.textContent = `🩰 ${r.fechaTexto} — ${r.horaTexto}`;
    panel.appendChild(fila);
  });
}

// Cuando se entró con la clave FAMILIAR (no la individual de esta
// hija), no sabemos su clave personal — así que en vez de dejar
// intentar cambiarla ahí (lo que confundiría con un "clave
// incorrecta" que en realidad es solo que no la tenemos a mano),
// mostramos el bloque para cambiar la CLAVE FAMILIAR en su lugar.
function actualizarSeccionCambiarClave() {
  const bloqueIndividual = el("bloqueCambiarClaveIndividual");
  const bloqueFamiliar = el("bloqueCambiarClaveFamiliar");
  const titulo = el("tituloCambiarClave");
  if (!bloqueIndividual || !bloqueFamiliar) return;
  bloqueIndividual.hidden = modoFamilia;
  bloqueFamiliar.hidden = !modoFamilia;
  if (titulo) {
    titulo.textContent = modoFamilia ? "🔒 Cambiar la clave familiar" : "🔒 Cambiar mi clave";
  }
}

// ---------- chips del perfil familiar ----------
// Solo existen en modo familia (clave familiar compartida): ya
// tenemos el perfil completo de todas las hermanas en memoria, así
// que cambiar de una a otra es instantáneo, sin volver a llamar al
// Worker.
function renderChipsFamilia() {
  const cont = el("chipsFamilia");
  cont.innerHTML = "";

  if (!modoFamilia || datosHijasFamilia.length < 2) return;

  datosHijasFamilia.forEach((d) => {
    const activa = alumnaSeleccionada && d.id === alumnaSeleccionada.id;
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "chip-familia" + (activa ? " activa" : "");
    chip.textContent = d.nombre;
    chip.addEventListener("click", () => {
      if (alumnaSeleccionada && d.id === alumnaSeleccionada.id) return;
      mostrarPerfilDesdeDatos(d);
    });
    cont.appendChild(chip);
  });
}

function renderPerfil(datos) {
  el("perfilNombre").textContent = datos.nombre || alumnaSeleccionada.nombre;

  const foto = el("fotoPerfil");
  const filaFoto = (datos.perfil || []).find((f) => f.tipo === "imagen" && f.valor);
  if (filaFoto) {
    foto.src = filaFoto.valor;
    foto.hidden = false;
  } else {
    foto.hidden = true;
  }

  const cont = el("perfilLista");

  // El botón de historial y el bloque de objetivo mensual viven en el
  // HTML estático, pero los movemos de lugar cada vez que se renderiza
  // el perfil (ver más abajo). Si quedaron metidos adentro de un
  // render anterior, cont.innerHTML = "" los destruiría (no solo los
  // saca, los borra de la página), y la próxima vez que quisiéramos
  // moverlos ya no existirían en ningún lado — eso es justo lo que
  // causaba el error intermitente "Argument 1 ('node') to
  // Node.appendChild must be an instance of Node" al cambiar de una
  // alumna a otra. Por eso, antes de limpiar, los devolvemos siempre a
  // su lugar original en el HTML.
  const btnHistorial = el("btnHistorialPagos");
  if (btnHistorial && btnHistorialPagosPadreOriginal === null) {
    btnHistorialPagosPadreOriginal = btnHistorial.parentNode;
    btnHistorialPagosHermanoOriginal = btnHistorial.nextSibling;
  }
  if (btnHistorial && btnHistorialPagosPadreOriginal) {
    if (btnHistorialPagosHermanoOriginal) {
      btnHistorialPagosPadreOriginal.insertBefore(btnHistorial, btnHistorialPagosHermanoOriginal);
    } else {
      btnHistorialPagosPadreOriginal.appendChild(btnHistorial);
    }
  }

  const bloqueObjetivos = el("bloqueObjetivosMensuales");
  if (bloqueObjetivos && bloqueObjetivosMensualesPadreOriginal === null) {
    bloqueObjetivosMensualesPadreOriginal = bloqueObjetivos.parentNode;
    bloqueObjetivosMensualesHermanoOriginal = bloqueObjetivos.nextSibling;
  }
  if (bloqueObjetivos && bloqueObjetivosMensualesPadreOriginal) {
    if (bloqueObjetivosMensualesHermanoOriginal) {
      bloqueObjetivosMensualesPadreOriginal.insertBefore(bloqueObjetivos, bloqueObjetivosMensualesHermanoOriginal);
    } else {
      bloqueObjetivosMensualesPadreOriginal.appendChild(bloqueObjetivos);
    }
  }

  cont.innerHTML = "";
  (datos.perfil || [])
    .filter((f) => f.tipo !== "imagen")
    .forEach((f) => {
      // El cumpleaños se muestra siempre (aunque esté vacío) con su
      // propio control editable, para que los papás puedan corregirlo
      // si quedó mal escrito.
      if (f.campo === "CUMPLEAÑOS") {
        cont.appendChild(construirFilaCumpleanos(f));
        return;
      }

      // El correo también se muestra siempre (aunque esté vacío), con
      // su propio control editable, para que las familias que todavía
      // no lo tienen registrado lo puedan agregar ellas mismas — así
      // luego pueden usar la recuperación de clave por correo.
      if (f.campo === "CORREO") {
        cont.appendChild(construirFilaCorreo(f));
        return;
      }

      // La participación en el show también se muestra siempre (aunque
      // todavía no hayan respondido), con botones de Sí/No para que la
      // familia pueda contestar o cambiar su respuesta ella misma.
      if (f.campo === CAMPO_PARTICIPACION_SHOW) {
        cont.appendChild(construirFilaParticipacionShow(f));
        return;
      }

      if (!f.valor) return;
      const fila = document.createElement("div");
      fila.className = "perfil-fila";

      const etiqueta = document.createElement("p");
      etiqueta.className = "perfil-etiqueta";
      etiqueta.textContent = f.etiqueta;

      const valor = document.createElement("p");
      valor.className = "perfil-valor";

      const clase = claseBadge(f.valor);
      if (clase) {
        const badge = document.createElement("span");
        badge.className = "badge-estado " + clase;
        badge.textContent = f.valor;
        valor.appendChild(badge);
      } else {
        valor.textContent = f.valor;
      }

      fila.appendChild(etiqueta);
      fila.appendChild(valor);
      cont.appendChild(fila);

      // El botón "🎯 Objetivo mensual de clases" va justo debajo de
      // "Tu clase" (appendChild reubica el nodo, no lo duplica, así
      // que su evento de click sigue funcionando igual).
      if (f.campo === "CLASE" && bloqueObjetivos && !el("lugarAsistenciaMes")) {
        cont.appendChild(bloqueObjetivos);
      }
    });

  // El botón de historial va justo arriba de "💳 Mensualidad de este
  // mes" — no es parte de la lista de campos del perfil, así que se
  // ubica aparte, después del forEach.
  const seccionPago = el("seccionPago");
  // Con el menú nuevo ya está en su lugar dentro de «Pagos».
  if (btnHistorial && seccionPago && seccionPago.parentNode && !el("lugarAsistenciaMes")) {
    seccionPago.parentNode.insertBefore(btnHistorial, seccionPago);
  }

  renderBotonObjetivosMensuales(datos.objetivosMensuales || []);
  renderBotonVideosClase(datos.videos || []);
  renderBotonAudiosClase(datos.audios || []);
  renderBotonCodigoRecogida(datos);
}

// Código temporal para autorizar que una persona distinta a mamá/papá
// retire a esta alumna. La autorización se verifica de nuevo en el
// Worker: esta interfaz jamás tiene acceso directo a Airtable.
// El botón principal ("🔐 Código de recogida") es siempre visible en el
// perfil, y solo abre/cierra este panel — mismo patrón que "Objetivo
// mensual" / "Videos" / "Audios" — para que la pantalla principal no se
// llene de botones sueltos.
let fotoRecogidaSeleccionada = null;

function renderBotonCodigoRecogida(datos) {
  const panel = el("panelCodigoRecogida");
  fotoRecogidaSeleccionada = null;
  panel.innerHTML = "";
  panel.hidden = true;
  el("btnCodigoRecogida").textContent = "🔐 Código de recogida";

  const ayuda = document.createElement("p");
  ayuda.textContent = "Úsalo solo si una persona autorizada y distinta a mamá/papá recogerá a " + (datos.nombre || alumnaSeleccionada.nombre) + ". Vence en 4 horas y se desactiva al validarse una vez en el biométrico.";
  panel.appendChild(ayuda);

  const filaFoto = document.createElement("div");
  filaFoto.className = "foto-recogida-fila";

  const labelFoto = document.createElement("label");
  labelFoto.className = "btn-secundario btn-subir-archivo";
  labelFoto.style.display = "block";
  labelFoto.textContent = "📷 Foto de quien recogerá (opcional)";

  const inputFoto = document.createElement("input");
  inputFoto.type = "file";
  inputFoto.accept = "image/*";
  inputFoto.hidden = true;

  const nombreFoto = document.createElement("span");
  nombreFoto.className = "foto-recogida-nombre-archivo";
  nombreFoto.hidden = true;

  inputFoto.addEventListener("change", (e) => {
    const archivo = e.target.files && e.target.files[0];
    if (!archivo) return;
    const error = errorArchivoParaAirtable(archivo, { soloFotos: true });
    if (error) {
      nombreFoto.textContent = error;
      nombreFoto.hidden = false;
      inputFoto.value = "";
      fotoRecogidaSeleccionada = null;
      return;
    }
    fotoRecogidaSeleccionada = archivo;
    nombreFoto.textContent = "Foto elegida: " + archivo.name;
    nombreFoto.hidden = false;
  });

  labelFoto.appendChild(inputFoto);
  filaFoto.appendChild(labelFoto);
  filaFoto.appendChild(nombreFoto);
  panel.appendChild(filaFoto);

  const boton = document.createElement("button");
  boton.type = "button";
  boton.className = "btn-codigo-recogida";
  boton.textContent = "Generar código de recogida";

  const resultado = document.createElement("p");
  resultado.className = "resultado-codigo-recogida";
  resultado.hidden = true;

  boton.addEventListener("click", async () => {
    const original = boton.textContent;
    boton.disabled = true;
    boton.textContent = "Generando...";
    resultado.classList.remove("error");
    resultado.hidden = true;
    try {
      const payload = {
        accion: "generarCodigoRecogida",
        alumnaId: alumnaSeleccionada.id,
      };
      Object.assign(payload, credencialesAlumna());

      if (fotoRecogidaSeleccionada) {
        const preparado = await prepararArchivoParaAirtable(fotoRecogidaSeleccionada, { soloFotos: true });
        payload.fotoBase64 = preparado.base64;
        payload.fotoNombreArchivo = preparado.nombre;
        payload.fotoTipoArchivo = preparado.tipo;
      }

      const respuesta = await llamarWorker(payload);
      resultado.textContent = `Código: ${respuesta.codigo} — vence ${respuesta.venceTexto}.`;
      resultado.hidden = false;
      boton.textContent = "Generar otro código";
      fotoRecogidaSeleccionada = null;
      inputFoto.value = "";
      nombreFoto.hidden = true;
    } catch (e) {
      resultado.textContent = e.message;
      resultado.classList.add("error");
      resultado.hidden = false;
      boton.textContent = original;
    } finally {
      boton.disabled = false;
    }
  });

  panel.appendChild(boton);
  panel.appendChild(resultado);

  // Historial de recogidas YA VALIDADAS (USADO=1), solo del mes en
  // curso — el Worker borra de verdad los meses anteriores cada día
  // (limpiarCodigosRecogidaMesAnterior), así que este historial siempre
  // arranca vacío al empezar un mes nuevo.
  const tituloHistorial = document.createElement("p");
  tituloHistorial.className = "historial-recogida-titulo";
  tituloHistorial.textContent = "Historial de este mes";
  panel.appendChild(tituloHistorial);

  const historial = datos.historialRecogidas || [];
  if (!historial.length) {
    const vacio = document.createElement("p");
    vacio.className = "historial-recogida-vacio";
    vacio.textContent = "Todavía no hay recogidas registradas este mes.";
    panel.appendChild(vacio);
  } else {
    const lista = document.createElement("div");
    lista.className = "historial-recogida-lista";
    historial.forEach((h) => {
      const fila = document.createElement("div");
      fila.className = "historial-recogida-fila";
      fila.textContent = "✅ Recogida el " + formatearFechaHoraVideoPortal(h.fecha);
      lista.appendChild(fila);
    });
    panel.appendChild(lista);
  }
}

// Debajo de las clases de la alumna va un botón "🎯 Objetivo mensual de
// clases" — pero SOLO si hay al menos un objetivo cargado para el mes en
// curso (si ningún grupo tiene objetivo este mes, el botón ni aparece).
// Al tocarlo se abre/cierra el detalle con el objetivo de cada clase.
function renderBotonObjetivosMensuales(objetivosMensuales) {
  const btn = el("btnObjetivosMensuales");
  const panel = el("panelObjetivosMensuales");

  const conObjetivo = (objetivosMensuales || []).filter((o) => o && o.objetivo);

  panel.innerHTML = "";
  panel.hidden = true;
  btn.textContent = "🎯 Objetivo mensual de clases";

  if (!conObjetivo.length) {
    btn.hidden = true;
    return;
  }

  btn.hidden = false;

  conObjetivo.forEach((obj) => {
    const tarjeta = document.createElement("div");
    tarjeta.className = "tarjeta-objetivo-mensual-portal";

    const tituloObjetivo = document.createElement("p");
    tituloObjetivo.className = "objetivo-mensual-portal-titulo";
    tituloObjetivo.textContent = obj.clase ? `📅 Objetivo del mes — ${obj.clase}` : "📅 Objetivo del mes";
    tarjeta.appendChild(tituloObjetivo);

    const textoObjetivo = document.createElement("p");
    textoObjetivo.className = "objetivo-mensual-portal-texto";
    textoObjetivo.textContent = obj.objetivo;
    tarjeta.appendChild(textoObjetivo);

    panel.appendChild(tarjeta);
  });
}

// Debajo del botón de objetivo mensual va otro, "🎥 Videos de mis
// clases" — SOLO si al menos una de sus clases tiene algún video
// subido desde el Panel de Clase. Agrupa los videos por clase, igual
// que el objetivo mensual.
// Audios del año agrupados por mes, el más nuevo primero. El Worker
// manda "mes" ('YYYY-MM', hora de Guatemala) en cada audio; si no
// viniera, se calcula aquí con la misma zona horaria. Queda abierto el
// mes actual (o, si no tiene audios, el más reciente que sí tenga) y
// los demás colapsados (<details>: se abren con un toque, sin JS extra).
const NOMBRES_MES_AUDIOS = [
  "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
  "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
];

function mesClaveGuatemala(fecha) {
  const partes = {};
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Guatemala", year: "numeric", month: "2-digit" })
    .formatToParts(new Date(fecha))
    .forEach((p) => {
      partes[p.type] = p.value;
    });
  return `${partes.year}-${partes.month}`;
}

function agruparAudiosPorMes(audios) {
  const porMes = new Map();
  (audios || []).forEach((a) => {
    const mes = a.mes || mesClaveGuatemala(a.fecha);
    if (!porMes.has(mes)) porMes.set(mes, []);
    porMes.get(mes).push(a);
  });
  const meses = [...porMes.entries()]
    .sort((x, y) => y[0].localeCompare(x[0]))
    .map(([mes, lista]) => ({
      mes,
      audios: lista.sort((x, y) => new Date(y.fecha) - new Date(x.fecha)),
      abierto: false,
    }));
  // Se abre el mes actual; si este mes todavía no tiene audios, el más
  // reciente que sí tenga (el primero, porque van del más nuevo al más viejo).
  const actual = meses.find((m) => m.mes === mesClaveGuatemala(new Date()));
  if (actual) actual.abierto = true;
  else if (meses.length) meses[0].abierto = true;
  return meses;
}

function crearBloqueMesAudios(mes, cantidad, abierto) {
  const bloque = document.createElement("details");
  bloque.className = "audios-mes";
  bloque.open = !!abierto;
  const resumen = document.createElement("summary");
  resumen.className = "audios-mes-titulo";
  const nombreMes = NOMBRES_MES_AUDIOS[Number(mes.split("-")[1]) - 1] || mes;
  resumen.textContent = `📅 ${nombreMes} · ${cantidad} ${cantidad === 1 ? "audio" : "audios"}`;
  const lista = document.createElement("div");
  lista.className = "videos-clase-grupo-lista";
  bloque.append(resumen, lista);
  return { bloque, lista };
}

function formatearFechaHoraVideoPortal(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString("es-GT", {
      timeZone: "America/Guatemala",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch (e) {
    return "";
  }
}

// ---------- links de video/audio de clase ----------
// El Worker solo sirve videos/audios con un link firmado que vence en
// unas horas (son de alumnas menores de edad). Por eso "Ver" y
// "Descargar" ya no traen un link fijo: al tocarlos se pide uno nuevo
// (accion linkArchivoClase). Para "Ver", la pestaña se abre en el mismo
// toque y el link se carga al llegar, porque Safari (iPhone/iPad)
// bloquea las pestañas que se abren después de esperar una respuesta.
function enlazarArchivoClase(enlace, clave, descargar) {
  enlace.href = "#";
  enlace.removeAttribute("target");
  enlace.addEventListener("click", (e) => {
    e.preventDefault();
    abrirArchivoClase(clave, descargar);
  });
}

async function abrirArchivoClase(clave, descargar) {
  let pestana = null;
  if (!descargar) {
    pestana = window.open("", "_blank");
    if (pestana) pestana.opener = null;
  }
  try {
    const datos = await llamarWorker({
      accion: "linkArchivoClase",
      archivo: clave,
      descargar,
      alumnaId: alumnaSeleccionada.id,
      ...credencialesAlumna(),
    });
    // Descargar (o si el navegador bloqueó la pestaña): en esta misma
    // página; con "attachment" el navegador descarga sin salir de aquí.
    if (pestana) pestana.location.href = datos.url;
    else window.location.href = datos.url;
  } catch (e) {
    if (pestana) pestana.close();
    mostrarError(e.message);
  }
}

function renderBotonVideosClase(videosPorClase) {
  const btn = el("btnVideosClase");
  const panel = el("panelVideosClase");

  const conVideos = (videosPorClase || []).filter((g) => g && g.videos && g.videos.length);

  panel.innerHTML = "";
  panel.hidden = true;
  btn.textContent = "🎥 Videos de mis clases";

  if (!conVideos.length) {
    btn.hidden = true;
    return;
  }

  btn.hidden = false;

  conVideos.forEach((grupo) => {
    const bloqueGrupo = document.createElement("div");

    const titulo = document.createElement("p");
    titulo.className = "videos-clase-grupo-titulo";
    titulo.textContent = grupo.clase ? `🎥 ${grupo.clase}` : "🎥 Videos";
    bloqueGrupo.appendChild(titulo);

    const lista = document.createElement("div");
    lista.className = "videos-clase-grupo-lista";

    grupo.videos.forEach((v) => {
      const fila = document.createElement("div");
      fila.className = "video-portal-fila";

      const info = document.createElement("span");
      info.className = "video-portal-fila-info";
      info.textContent = `📼 ${formatearFechaHoraVideoPortal(v.fecha)} · ${v.tamanoMB} MB`;
      fila.appendChild(info);

      const botones = document.createElement("div");
      botones.className = "video-portal-fila-botones";

      const verLink = document.createElement("a");
      verLink.className = "video-portal-boton-ver";
      enlazarArchivoClase(verLink, v.clave, false);
      verLink.textContent = "▶ Ver";
      botones.appendChild(verLink);

      const descargarLink = document.createElement("a");
      descargarLink.className = "video-portal-boton-descargar";
      enlazarArchivoClase(descargarLink, v.clave, true);
      descargarLink.textContent = "⬇ Descargar";
      botones.appendChild(descargarLink);

      fila.appendChild(botones);
      lista.appendChild(fila);
    });

    bloqueGrupo.appendChild(lista);
    panel.appendChild(bloqueGrupo);
  });
}

// Igual que "🎥 Videos de mis clases" pero para audios que la maestra suba
// desde la pestaña "🎵 Audio" del Panel de Clase — es una sección aparte
// (no comparte lista con los videos) para no arriesgar el código de video
// que ya funciona. Reusa las mismas clases CSS de video-portal-* para que
// se vea igual. Espera que "datos.audios" venga agrupado por clase con la
// misma forma que "datos.videos": [{ clase, audios: [{ clave, fecha,
// tamanoMB }] }] (el link se pide al tocar, ver abrirArchivoClase).
function renderBotonAudiosClase(audiosPorClase) {
  const btn = el("btnAudiosClase");
  const panel = el("panelAudiosClase");

  const conAudios = (audiosPorClase || []).filter((g) => g && g.audios && g.audios.length);

  panel.innerHTML = "";
  panel.hidden = true;
  btn.textContent = "🎵 Audios de mis clases";

  if (!conAudios.length) {
    btn.hidden = true;
    return;
  }

  btn.hidden = false;

  conAudios.forEach((grupo) => {
    const bloqueGrupo = document.createElement("div");

    const titulo = document.createElement("p");
    titulo.className = "videos-clase-grupo-titulo";
    titulo.textContent = grupo.clase ? `🎵 ${grupo.clase}` : "🎵 Audios";
    bloqueGrupo.appendChild(titulo);

    agruparAudiosPorMes(grupo.audios).forEach(({ mes, audios, abierto }) => {
      const { bloque, lista } = crearBloqueMesAudios(mes, audios.length, abierto);
      audios.forEach((a) => {
        const fila = document.createElement("div");
        fila.className = "video-portal-fila";

        const info = document.createElement("span");
        info.className = "video-portal-fila-info";
        info.textContent = `🎵 ${formatearFechaHoraVideoPortal(a.fecha)} · ${a.tamanoMB} MB`;
        fila.appendChild(info);

        const botones = document.createElement("div");
        botones.className = "video-portal-fila-botones";

        const escucharLink = document.createElement("a");
        escucharLink.className = "video-portal-boton-ver";
        enlazarArchivoClase(escucharLink, a.clave, false);
        escucharLink.textContent = "▶ Escuchar";
        botones.appendChild(escucharLink);

        const descargarLink = document.createElement("a");
        descargarLink.className = "video-portal-boton-descargar";
        enlazarArchivoClase(descargarLink, a.clave, true);
        descargarLink.textContent = "⬇ Descargar";
        botones.appendChild(descargarLink);

        fila.appendChild(botones);
        lista.appendChild(fila);
      });
      bloqueGrupo.appendChild(bloque);
    });

    panel.appendChild(bloqueGrupo);
  });
}

// ---------- cumpleaños editable ----------

function construirFilaCumpleanos(f) {
  const fila = document.createElement("div");
  fila.className = "perfil-fila";

  const etiqueta = document.createElement("p");
  etiqueta.className = "perfil-etiqueta";
  etiqueta.textContent = f.etiqueta || "🎂 Cumpleaños";
  fila.appendChild(etiqueta);

  const filaValor = document.createElement("div");
  filaValor.className = "cumple-fila-valor";

  const valorTexto = document.createElement("p");
  valorTexto.className = "perfil-valor";
  valorTexto.textContent = f.valor ? formatearFechaCorta(f.valor) : "Sin registrar";
  filaValor.appendChild(valorTexto);

  const btnEditar = document.createElement("button");
  btnEditar.className = "btn-editar-cumple";
  btnEditar.type = "button";
  btnEditar.textContent = "✏️ Editar";
  filaValor.appendChild(btnEditar);

  fila.appendChild(filaValor);

  const bloqueEdicion = document.createElement("div");
  bloqueEdicion.className = "cumple-edicion";
  bloqueEdicion.hidden = true;

  const input = document.createElement("input");
  input.type = "date";
  input.className = "input-cumple";
  if (f.valor) input.value = f.valor;

  const filaBotones = document.createElement("div");
  filaBotones.className = "cumple-botones";

  const btnGuardar = document.createElement("button");
  btnGuardar.className = "btn-secundario";
  btnGuardar.type = "button";
  btnGuardar.textContent = "Guardar";

  const btnCancelar = document.createElement("button");
  btnCancelar.className = "btn-cancelar-cumple";
  btnCancelar.type = "button";
  btnCancelar.textContent = "Cancelar";

  filaBotones.appendChild(btnGuardar);
  filaBotones.appendChild(btnCancelar);

  const mensajeOk = document.createElement("p");
  mensajeOk.className = "mensaje-clave-ok";
  mensajeOk.hidden = true;
  mensajeOk.textContent = "✅ Fecha actualizada.";

  bloqueEdicion.appendChild(input);
  bloqueEdicion.appendChild(filaBotones);
  bloqueEdicion.appendChild(mensajeOk);
  fila.appendChild(bloqueEdicion);

  btnEditar.addEventListener("click", () => {
    mensajeOk.hidden = true;
    bloqueEdicion.hidden = !bloqueEdicion.hidden;
  });

  btnCancelar.addEventListener("click", () => {
    input.value = f.valor || "";
    mensajeOk.hidden = true;
    bloqueEdicion.hidden = true;
  });

  btnGuardar.addEventListener("click", async () => {
    const nuevaFecha = input.value;
    if (!nuevaFecha) {
      mostrarError("Elige una fecha.");
      return;
    }

    btnGuardar.disabled = true;
    const textoOriginal = btnGuardar.textContent;
    btnGuardar.textContent = "Guardando...";
    mostrarError("");

    try {
      await llamarWorker({
        accion: "actualizarCumpleanos",
        alumnaId: alumnaSeleccionada.id,
        ...credencialesAlumna(),
        nuevaFecha,
      });
      f.valor = nuevaFecha;
      valorTexto.textContent = formatearFechaCorta(nuevaFecha);
      mensajeOk.hidden = false;
      bloqueEdicion.hidden = true;
    } catch (e) {
      mostrarError(e.message);
    } finally {
      btnGuardar.disabled = false;
      btnGuardar.textContent = textoOriginal;
    }
  });

  return fila;
}

// ---------- correo editable ----------

function construirFilaCorreo(f) {
  const fila = document.createElement("div");
  fila.className = "perfil-fila";

  const etiqueta = document.createElement("p");
  etiqueta.className = "perfil-etiqueta";
  etiqueta.textContent = f.etiqueta || "✉️ Correo";
  fila.appendChild(etiqueta);

  const filaValor = document.createElement("div");
  filaValor.className = "cumple-fila-valor";

  const valorTexto = document.createElement("p");
  valorTexto.className = "perfil-valor";
  valorTexto.textContent = f.valor || "Sin registrar";
  filaValor.appendChild(valorTexto);

  const btnEditar = document.createElement("button");
  btnEditar.className = "btn-editar-cumple";
  btnEditar.type = "button";
  btnEditar.textContent = "✏️ Editar";
  filaValor.appendChild(btnEditar);

  fila.appendChild(filaValor);

  const bloqueEdicion = document.createElement("div");
  bloqueEdicion.className = "cumple-edicion";
  bloqueEdicion.hidden = true;

  const input = document.createElement("input");
  input.type = "email";
  input.className = "input-cumple";
  input.placeholder = "tucorreo@ejemplo.com";
  if (f.valor) input.value = f.valor;

  const filaBotones = document.createElement("div");
  filaBotones.className = "cumple-botones";

  const btnGuardar = document.createElement("button");
  btnGuardar.className = "btn-secundario";
  btnGuardar.type = "button";
  btnGuardar.textContent = "Guardar";

  const btnCancelar = document.createElement("button");
  btnCancelar.className = "btn-cancelar-cumple";
  btnCancelar.type = "button";
  btnCancelar.textContent = "Cancelar";

  filaBotones.appendChild(btnGuardar);
  filaBotones.appendChild(btnCancelar);

  const mensajeOk = document.createElement("p");
  mensajeOk.className = "mensaje-clave-ok";
  mensajeOk.hidden = true;
  mensajeOk.textContent = "✅ Correo actualizado.";

  bloqueEdicion.appendChild(input);
  bloqueEdicion.appendChild(filaBotones);
  bloqueEdicion.appendChild(mensajeOk);
  fila.appendChild(bloqueEdicion);

  btnEditar.addEventListener("click", () => {
    mensajeOk.hidden = true;
    bloqueEdicion.hidden = !bloqueEdicion.hidden;
  });

  btnCancelar.addEventListener("click", () => {
    input.value = f.valor || "";
    mensajeOk.hidden = true;
    bloqueEdicion.hidden = true;
  });

  btnGuardar.addEventListener("click", async () => {
    const nuevoCorreo = input.value.trim();
    if (!nuevoCorreo || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nuevoCorreo)) {
      mostrarError("Escribe un correo válido.");
      return;
    }

    btnGuardar.disabled = true;
    const textoOriginal = btnGuardar.textContent;
    btnGuardar.textContent = "Guardando...";
    mostrarError("");

    try {
      await llamarWorker({
        accion: "actualizarCorreo",
        alumnaId: alumnaSeleccionada.id,
        ...credencialesAlumna(),
        nuevoCorreo,
      });
      f.valor = nuevoCorreo;
      valorTexto.textContent = nuevoCorreo;
      mensajeOk.hidden = false;
      bloqueEdicion.hidden = true;
    } catch (e) {
      mostrarError(e.message);
    } finally {
      btnGuardar.disabled = false;
      btnGuardar.textContent = textoOriginal;
    }
  });

  return fila;
}

// ---------- participación en el show editable ----------

function construirFilaParticipacionShow(f) {
  const fila = document.createElement("div");
  fila.className = "perfil-fila";

  const etiqueta = document.createElement("p");
  etiqueta.className = "perfil-etiqueta";
  etiqueta.textContent = f.etiqueta || "🪩 Participación show";
  fila.appendChild(etiqueta);

  const filaValor = document.createElement("div");
  filaValor.className = "cumple-fila-valor";

  const valorTexto = document.createElement("p");
  valorTexto.className = "perfil-valor";
  valorTexto.textContent = f.valor || "Sin responder";
  filaValor.appendChild(valorTexto);

  const btnEditar = document.createElement("button");
  btnEditar.className = "btn-editar-cumple";
  btnEditar.type = "button";
  btnEditar.textContent = "✏️ Editar";
  filaValor.appendChild(btnEditar);

  fila.appendChild(filaValor);

  const bloqueEdicion = document.createElement("div");
  bloqueEdicion.className = "cumple-edicion";
  bloqueEdicion.hidden = true;

  const filaOpciones = document.createElement("div");
  filaOpciones.className = "cumple-botones";

  const btnSi = document.createElement("button");
  btnSi.className = "btn-secundario";
  btnSi.type = "button";
  btnSi.textContent = "Sí participa";

  const btnNo = document.createElement("button");
  btnNo.className = "btn-secundario";
  btnNo.type = "button";
  btnNo.textContent = "No participa";

  filaOpciones.appendChild(btnSi);
  filaOpciones.appendChild(btnNo);

  const btnCancelar = document.createElement("button");
  btnCancelar.className = "btn-cancelar-cumple";
  btnCancelar.type = "button";
  btnCancelar.textContent = "Cancelar";

  const mensajeOk = document.createElement("p");
  mensajeOk.className = "mensaje-clave-ok";
  mensajeOk.hidden = true;
  mensajeOk.textContent = "✅ Respuesta guardada.";

  bloqueEdicion.appendChild(filaOpciones);
  bloqueEdicion.appendChild(btnCancelar);
  bloqueEdicion.appendChild(mensajeOk);
  fila.appendChild(bloqueEdicion);

  btnEditar.addEventListener("click", () => {
    mensajeOk.hidden = true;
    bloqueEdicion.hidden = !bloqueEdicion.hidden;
  });

  btnCancelar.addEventListener("click", () => {
    mensajeOk.hidden = true;
    bloqueEdicion.hidden = true;
  });

  async function guardarRespuesta(valor, boton) {
    const botones = [btnSi, btnNo];
    botones.forEach((b) => (b.disabled = true));
    const textoOriginal = boton.textContent;
    boton.textContent = "Guardando...";
    mostrarError("");

    try {
      await llamarWorker({
        accion: "actualizarParticipacionShow",
        alumnaId: alumnaSeleccionada.id,
        ...credencialesAlumna(),
        valor,
      });
      f.valor = valor;
      valorTexto.textContent = valor === "SI" ? "SI" : "NO";
      mensajeOk.hidden = false;
      bloqueEdicion.hidden = true;
    } catch (e) {
      mostrarError(e.message);
    } finally {
      botones.forEach((b) => (b.disabled = false));
      boton.textContent = textoOriginal;
    }
  }

  btnSi.addEventListener("click", () => guardarRespuesta("SI", btnSi));
  btnNo.addEventListener("click", () => guardarRespuesta("NO", btnNo));

  return fila;
}

// ---------- sección de pago (link de pago + comprobante) ----------

function renderPago(pago) {
  pagoActual = pago || null;
  document.dispatchEvent(new CustomEvent("portal:pago", { detail: pagoActual }));
  const seccion = el("seccionPago");

  // Mes que no se cobra: se dice en vez de esconder la sección (decisión de
  // Ana: «En diciembre no hay mensualidad. El Winter Camp se cobra aparte»).
  // Si aun así hay un registro de ese mes, no se muestra aquí (Recepción lo revisa).
  let avisoSinMensualidad = el("pagoSinMensualidad");
  if (mesSinMensualidadActual) {
    seccion.hidden = false;
    if (!avisoSinMensualidad) {
      avisoSinMensualidad = document.createElement("p");
      avisoSinMensualidad.id = "pagoSinMensualidad";
      avisoSinMensualidad.className = "pago-monto";
      seccion.insertBefore(avisoSinMensualidad, seccion.children[1] || null);
    }
    avisoSinMensualidad.textContent = mesSinMensualidadActual.texto;
    avisoSinMensualidad.hidden = false;
    ["pagoEstadoBadge", "pagoMonto", "btnGenerarLink", "linkPagar", "bloqueComprobante"].forEach((id) => {
      const nodo = el(id);
      if (nodo) (id === "pagoEstadoBadge" ? nodo.parentNode : nodo).hidden = true;
    });
    return;
  }
  if (avisoSinMensualidad) avisoSinMensualidad.hidden = true;
  if (el("pagoEstadoBadge")) el("pagoEstadoBadge").parentNode.hidden = false;
  if (!pagoActual) {
    seccion.hidden = true;
    return;
  }
  seccion.hidden = false;

  const badgeCont = el("pagoEstadoBadge");
  badgeCont.innerHTML = "";
  const clase = claseBadge(pagoActual.estado);
  const badge = document.createElement("span");
  badge.className = "badge-estado " + (clase || "badge-neutro");
  badge.textContent = pagoActual.estado || "-";
  badgeCont.appendChild(badge);

  const montoEl = el("pagoMonto");
  if (pagoActual.monto) {
    montoEl.textContent =
      "Monto: Q" + pagoActual.monto + (pagoActual.notaMonto ? " — " + pagoActual.notaMonto : "");
    montoEl.hidden = false;
  } else {
    montoEl.hidden = true;
  }

  const btnGenerar = el("btnGenerarLink");
  const linkPagar = el("linkPagar");
  const yaPagado = (pagoActual.estado || "").toUpperCase() === "PAGADO";

  if (yaPagado) {
    btnGenerar.hidden = true;
    linkPagar.hidden = true;
  } else if (pagoActual.linkPago) {
    btnGenerar.hidden = true;
    linkPagar.hidden = false;
    linkPagar.href = pagoActual.linkPago;
  } else {
    btnGenerar.hidden = false;
    linkPagar.hidden = true;
  }

  // Bloque de comprobante
  const bloqueComprobante = el("bloqueComprobante");
  const comprobanteOk = el("comprobanteOk");
  const labelSubir = el("labelSubirArchivo");
  if (pagoActual.tieneComprobante) {
    comprobanteOk.hidden = false;
    labelSubir.hidden = true;
  } else {
    comprobanteOk.hidden = true;
    labelSubir.hidden = false;
  }
  bloqueComprobante.hidden = false;
}

// ---------- pagos especiales (trajes / competencias) ----------

function formatearFechaCorta(fechaISO) {
  // Airtable manda la fecha como "AAAA-MM-DD"; la mostramos como
  // "DD/MM/AAAA" sin usar Date() para no depender de zona horaria.
  const partes = (fechaISO || "").split("-");
  if (partes.length !== 3) return fechaISO || "";
  const [anio, mes, dia] = partes;
  return `${dia}/${mes}/${anio}`;
}

function renderPagosEspeciales(lista) {
  pagosEspecialesActuales = lista || [];
  // Para el Inicio (portal-menu.js): la misma lista, sin pedirla otra vez.
  // `null` = el Worker no la mandó (no se sabe si debe algo).
  document.dispatchEvent(new CustomEvent("portal:pagosEspeciales", { detail: Array.isArray(lista) ? lista : null }));

  const seccion = el("seccionPagosEspeciales");
  const cont = el("listaPagosEspeciales");
  cont.innerHTML = "";

  if (!lista || !lista.length) {
    seccion.hidden = true;
    return;
  }
  seccion.hidden = false;

  lista.forEach((p) => {
    const card = document.createElement("div");
    card.className = "pago-especial-card";

    const titulo = document.createElement("div");
    titulo.className = "pago-especial-titulo";

    const tipo = document.createElement("span");
    tipo.className = "pago-especial-tipo";
    tipo.textContent = p.tipo || "Pago especial";
    titulo.appendChild(tipo);

    const clase = claseBadge(p.estado);
    const badge = document.createElement("span");
    badge.className = "badge-estado " + (clase || "badge-neutro");
    badge.textContent = p.estado || "-";
    titulo.appendChild(badge);

    card.appendChild(titulo);

    const filas = [
      ["Total", p.montoTotal],
      ["Pagado", p.montoPagado],
      ["Saldo pendiente", p.saldo],
    ];
    filas.forEach(([etiqueta, monto]) => {
      if (monto === null || monto === undefined) return;
      const fila = document.createElement("div");
      fila.className = "pago-especial-fila";
      const izq = document.createElement("span");
      izq.textContent = etiqueta;
      const der = document.createElement("span");
      der.textContent = "Q" + monto;
      fila.appendChild(izq);
      fila.appendChild(der);
      card.appendChild(fila);
    });

    if (p.fechaLimite && (p.estado || "").toUpperCase() !== "PAGADO") {
      const limite = document.createElement("p");
      limite.className = "pago-especial-limite";
      limite.textContent = "⏰ Límite: " + formatearFechaCorta(p.fechaLimite);
      card.appendChild(limite);
    }

    // Pagar el saldo pendiente de este pago especial (cuenta nueva de
    // Paggo) — dejamos elegir el monto para poder hacer abonos
    // parciales, no solo el saldo completo de una vez.
    const yaPagado = (p.estado || "").toUpperCase() === "PAGADO";
    if (!yaPagado) {
      const saldoNum = Number(p.saldo) || 0;

      // Si ya hay un link generado y pendiente, mostramos su botón de
      // pago (con el monto exacto de ESE link, que puede ser un abono
      // parcial distinto al saldo total).
      if (p.linkPago) {
        const link = document.createElement("a");
        link.className = "btn-secundario btn-link-pago-chico";
        link.href = p.linkPago;
        link.target = "_blank";
        link.rel = "noopener";
        link.textContent =
          "💳 Pagar" + (p.montoLink != null ? " Q" + Number(p.montoLink).toFixed(2) : "") + " ahora";
        card.appendChild(link);
      }

      // Y siempre dejamos abierta la opción de generar un link nuevo
      // (por el saldo completo, o por el monto que quieran abonar).
      const bloqueAbono = document.createElement("div");
      bloqueAbono.className = "pago-especial-abono";

      const labelMonto = document.createElement("label");
      labelMonto.className = "pago-especial-label-monto";
      labelMonto.textContent = "¿Cuánto quieres abonar?";

      const inputMonto = document.createElement("input");
      inputMonto.type = "number";
      inputMonto.className = "pago-especial-input-monto";
      inputMonto.min = "2";
      inputMonto.max = String(saldoNum);
      inputMonto.step = "0.01";
      inputMonto.inputMode = "decimal";
      inputMonto.value = saldoNum > 0 ? saldoNum.toFixed(2) : "";

      const btnGenerar = document.createElement("button");
      btnGenerar.className = "btn-secundario btn-generar-chico";
      btnGenerar.textContent = p.linkPago ? "Generar link por otro monto" : "Generar link de pago";
      btnGenerar.addEventListener("click", () => {
        const monto = Number(inputMonto.value);
        if (!monto || monto < 2) {
          mostrarError("Ingresa un monto válido para abonar (mínimo Q2.00).");
          return;
        }
        if (monto > saldoNum + 0.01) {
          mostrarError(`El monto no puede ser mayor al saldo pendiente (Q${saldoNum.toFixed(2)}).`);
          return;
        }
        generarLinkPagoEspecial(p.id, monto, btnGenerar);
      });

      bloqueAbono.appendChild(labelMonto);
      bloqueAbono.appendChild(inputMonto);
      bloqueAbono.appendChild(btnGenerar);
      card.appendChild(bloqueAbono);
    }

    // Subir comprobante de pago de este pago especial, para cuando
    // pagan por OTRO medio (transferencia, depósito, etc.), no con el
    // link de Paggo. A propósito esto SOLO adjunta el archivo para que
    // la academia lo revise — no crea ningún abono ni cambia el saldo
    // solo, así no hay riesgo de duplicar un pago que ya se confirmó
    // automáticamente por link.
    if (p.tieneComprobante) {
      const ok = document.createElement("p");
      ok.className = "comprobante-ok";
      ok.textContent = "✅ Ya subiste tu comprobante de pago.";
      card.appendChild(ok);
    } else {
      const label = document.createElement("label");
      label.className = "btn-secundario btn-subir-archivo-historial";

      const span = document.createElement("span");
      span.textContent = "📎 Subir comprobante de pago";

      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/*,.pdf";
      input.hidden = true;
      input.addEventListener("change", (e) => {
        const archivo = e.target.files && e.target.files[0];
        if (archivo) subirComprobantePagoEspecial(p.id, archivo, span);
      });

      label.appendChild(span);
      label.appendChild(input);
      card.appendChild(label);
    }

    cont.appendChild(card);
  });
}

async function subirComprobantePagoEspecial(pagoEspecialId, archivo, spanTexto) {
  const error = errorArchivoParaAirtable(archivo);
  if (error) {
    mostrarError(error);
    return;
  }

  const textoOriginal = spanTexto.textContent;
  spanTexto.textContent = "Subiendo...";
  mostrarError("");

  try {
    const preparado = await prepararArchivoParaAirtable(archivo);
    await llamarWorker({
      accion: "subirComprobantePagoEspecial",
      pagoEspecialId,
      alumnaId: alumnaSeleccionada.id,
      ...credencialesAlumna(),
      archivoBase64: preparado.base64,
      nombreArchivo: preparado.nombre,
      tipoArchivo: preparado.tipo,
    });
    const idx = pagosEspecialesActuales.findIndex((p) => p.id === pagoEspecialId);
    if (idx !== -1) pagosEspecialesActuales[idx].tieneComprobante = true;
    renderPagosEspeciales(pagosEspecialesActuales);
  } catch (e) {
    mostrarError(e.message);
    spanTexto.textContent = textoOriginal;
  }
}

async function generarLinkPagoEspecial(pagoEspecialId, monto, boton) {
  boton.disabled = true;
  const textoOriginal = boton.textContent;
  boton.textContent = "Generando... espera un momento";
  mostrarError("");

  try {
    const datos = await llamarWorker({ accion: "generarLinkEspecial", pagoEspecialId, monto });
    const idx = pagosEspecialesActuales.findIndex((p) => p.id === pagoEspecialId);
    if (idx !== -1) pagosEspecialesActuales[idx] = datos.pagoEspecial;
    renderPagosEspeciales(pagosEspecialesActuales);
  } catch (e) {
    mostrarError(e.message);
    boton.disabled = false;
    boton.textContent = textoOriginal;
  }
}

// NOTA: se quitó a propósito la vieja enviarComprobantePagoEspecial() —
// esa subía el comprobante Y ADEMÁS creaba un ABONO nuevo "Pendiente de
// revisión", con riesgo de duplicar un pago ya confirmado por link. En
// su lugar, renderPagosEspeciales() usa subirComprobantePagoEspecial()
// (más abajo), que solo adjunta el archivo al pago especial para que la
// academia lo revise, sin crear ningún abono ni tocar el saldo.

// ---------- evaluaciones ----------

function estrellas(valor) {
  const n = Math.round(Number(valor) || 0);
  const llenas = Math.max(0, Math.min(5, n));
  return "★".repeat(llenas) + "☆".repeat(5 - llenas);
}

// Texto y clase CSS para la flechita de progreso vs. la evaluación
// anterior de la misma clase. delta === null significa que no hay
// una evaluación previa con la que comparar (primera vez, o cambió
// de clase) — en ese caso no mostramos nada.
function progresoTexto(delta) {
  if (delta === null || delta === undefined || Number.isNaN(delta)) return null;
  if (delta > 0) return { texto: `▲ +${delta}`, clase: "progreso-sube" };
  if (delta < 0) return { texto: `▼ ${delta}`, clase: "progreso-baja" };
  return { texto: "— igual", clase: "progreso-igual" };
}

async function verEvaluaciones() {
  const btn = el("btnVerEvaluaciones");
  btn.disabled = true;
  const textoOriginal = btn.textContent;
  btn.textContent = "Cargando...";
  mostrarError("");

  try {
    const datos = await llamarWorker({
      accion: "evaluaciones",
      alumnaId: alumnaSeleccionada.id,
      ...credencialesAlumna(),
    });
    renderEvaluaciones(datos.evaluaciones || []);
    mostrarPantalla("pantallaEvaluaciones");
  } catch (e) {
    mostrarError(e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
}

function renderEvaluaciones(lista) {
  const cont = el("listaEvaluaciones");
  cont.innerHTML = "";

  if (!lista.length) {
    const vacio = document.createElement("p");
    vacio.className = "mensaje-vacio";
    vacio.textContent = "Todavía no tienes evaluaciones registradas.";
    cont.appendChild(vacio);
    return;
  }

  lista.forEach((ev) => {
    const card = document.createElement("div");
    card.className = "evaluacion-card";

    const header = document.createElement("div");
    header.className = "evaluacion-header";

    const titulo = document.createElement("p");
    titulo.className = "evaluacion-titulo";
    titulo.textContent = ev.titulo;
    header.appendChild(titulo);

    // Nota final oculta a propósito: los papás no deben ver la nota en
    // porcentaje, solo las estrellitas por área (ver más abajo).
    card.appendChild(header);

    const subtitulo = [ev.tipo, ev.anio].filter(Boolean).join(" • ");
    if (subtitulo) {
      const sub = document.createElement("p");
      sub.className = "evaluacion-subtitulo";
      sub.textContent = subtitulo;
      card.appendChild(sub);
    }

    (ev.grupos || []).forEach((g) => {
      const grupo = document.createElement("div");
      grupo.className = "grupo-evaluacion";

      const tituloGrupo = document.createElement("p");
      tituloGrupo.className = "grupo-evaluacion-titulo";
      tituloGrupo.textContent = g.titulo;
      grupo.appendChild(tituloGrupo);

      g.items.forEach((it) => {
        const fila = document.createElement("div");
        fila.className = "rating-fila";

        const label = document.createElement("span");
        label.className = "rating-label";
        label.textContent = it.label;

        const valorGrupo = document.createElement("span");
        valorGrupo.className = "rating-valor-grupo";

        const valor = document.createElement("span");
        valor.className = "rating-estrellas";
        valor.textContent = estrellas(it.valor);
        valorGrupo.appendChild(valor);

        const prog = progresoTexto(it.delta);
        if (prog) {
          const badge = document.createElement("span");
          badge.className = "rating-progreso " + prog.clase;
          badge.textContent = prog.texto;
          valorGrupo.appendChild(badge);
        }

        fila.appendChild(label);
        fila.appendChild(valorGrupo);
        grupo.appendChild(fila);
      });

      card.appendChild(grupo);
    });

    (ev.comentarios || []).forEach((c) => {
      const bloque = document.createElement("div");
      bloque.className = "evaluacion-comentario";

      const tituloC = document.createElement("p");
      tituloC.className = "evaluacion-comentario-titulo";
      tituloC.textContent = c.label;

      const texto = document.createElement("p");
      texto.className = "evaluacion-comentario-texto";
      texto.textContent = c.valor;

      bloque.appendChild(tituloC);
      bloque.appendChild(texto);
      card.appendChild(bloque);
    });

    const btnDescargar = document.createElement("button");
    btnDescargar.className = "btn-secundario btn-descargar-evaluacion";
    btnDescargar.textContent = "📥 Descargar PDF";
    btnDescargar.addEventListener("click", () => descargarEvaluacionPDF(ev));
    card.appendChild(btnDescargar);

    cont.appendChild(card);
  });
}

// -------------------------------------
// Arma un PDF con las mismas estrellitas y comentarios que ya se ven
// en la tarjeta de la evaluación, para que los papás puedan
// guardarlo o imprimirlo. Las calificaciones se dibujan como
// circulitos (rellenos = calificado) en vez de estrellas de texto,
// para no depender de que la fuente del PDF tenga ese símbolo.
// -------------------------------------
// La fuente que usa el PDF (helvetica) no sabe dibujar emojis — sin
// esto, títulos como "💪 Técnica Corporal" salían como símbolos
// rotos ("Ø=Üª..."). Quitamos emojis y símbolos raros, pero dejamos
// intactas las tildes/ñ (esas sí las dibuja bien).
function limpiarTextoPDF(texto) {
  return (texto || "")
    .toString()
    .replace(/[\u{1F000}-\u{1FFFF}\u{2190}-\u{2BFF}\u{2600}-\u{27BF}️]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

function descargarEvaluacionPDF(ev) {
  if (!window.jspdf || !window.jspdf.jsPDF) {
    mostrarError("No se pudo generar el PDF. Intenta de nuevo en unos segundos.");
    return;
  }

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const margenIzq = 50;
  const anchoPagina = doc.internal.pageSize.getWidth();
  const altoPagina = doc.internal.pageSize.getHeight();
  let y = 60;

  function saltoDePaginaSiHaceFalta(alturaNecesaria) {
    if (y + alturaNecesaria > altoPagina - 40) {
      doc.addPage();
      y = 50;
    }
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  doc.setTextColor(239, 75, 155);
  doc.text("MOVE Dance Academy", margenIzq, y);
  y += 24;

  doc.setFontSize(13);
  doc.setTextColor(90, 90, 90);
  doc.text(
    "Evaluación de " + limpiarTextoPDF((alumnaSeleccionada && alumnaSeleccionada.nombre) || ""),
    margenIzq,
    y
  );
  y += 20;

  const subt = [ev.titulo, ev.tipo, ev.anio].filter(Boolean).map(limpiarTextoPDF).join("  •  ");
  if (subt) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(11);
    doc.setTextColor(120, 120, 120);
    doc.text(subt, margenIzq, y);
    y += 26;
  } else {
    y += 10;
  }

  (ev.grupos || []).forEach((g) => {
    saltoDePaginaSiHaceFalta(30);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(239, 75, 155);
    doc.text(limpiarTextoPDF(g.titulo), margenIzq, y);
    y += 18;

    g.items.forEach((it) => {
      saltoDePaginaSiHaceFalta(18);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10.5);
      doc.setTextColor(70, 70, 70);
      doc.text(limpiarTextoPDF(it.label), margenIzq + 10, y);

      const n = Math.max(0, Math.min(5, Math.round(Number(it.valor) || 0)));
      const xCirculos = anchoPagina - margenIzq - 5 * 14;
      for (let i = 0; i < 5; i++) {
        const cx = xCirculos + i * 14;
        if (i < n) {
          doc.setFillColor(239, 75, 155);
          doc.circle(cx, y - 3, 4, "F");
        } else {
          doc.setDrawColor(230, 200, 215);
          doc.circle(cx, y - 3, 4, "S");
        }
      }
      y += 16;
    });
    y += 10;
  });

  (ev.comentarios || []).forEach((c) => {
    saltoDePaginaSiHaceFalta(30);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(239, 75, 155);
    doc.text(limpiarTextoPDF(c.label), margenIzq, y);
    y += 16;

    doc.setFont("helvetica", "normal");
    doc.setFontSize(10.5);
    doc.setTextColor(70, 70, 70);
    const lineas = doc.splitTextToSize(limpiarTextoPDF(c.valor || ""), anchoPagina - margenIzq * 2);
    lineas.forEach((linea) => {
      saltoDePaginaSiHaceFalta(14);
      doc.text(linea, margenIzq, y);
      y += 14;
    });
    y += 10;
  });

  const nombreArchivo =
    "Evaluacion_" +
    ((alumnaSeleccionada && alumnaSeleccionada.nombre) || "alumna")
      .toString()
      .trim()
      .replace(/[^a-zA-Z0-9]+/g, "_") +
    (ev.anio ? "_" + ev.anio : "") +
    ".pdf";
  doc.save(nombreArchivo);
}

async function generarLinkPago() {
  if (!pagoActual) return;
  const btn = el("btnGenerarLink");
  btn.disabled = true;
  const textoOriginal = btn.textContent;
  btn.textContent = "Generando... espera un momento";
  mostrarError("");

  try {
    const datos = await llamarWorker({
      accion: "generarLink",
      pagoId: pagoActual.pagoId,
      alumnaId: alumnaSeleccionada.id,
      ...credencialesAlumna(),
    });
    renderPago(datos.pago);
  } catch (e) {
    mostrarError(e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
}

function leerArchivoBase64(archivo) {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = () => {
      const resultado = lector.result || "";
      const partes = resultado.split(",");
      resolve(partes[1] || "");
    };
    lector.onerror = () => reject(new Error("No se pudo leer el archivo."));
    lector.readAsDataURL(archivo);
  });
}

// ---------- archivos para Airtable (límite de 5 MB) ----------
// Todo archivo que se sube desde aquí termina en un campo de adjuntos de
// Airtable, y su API acepta como máximo 5 MB por archivo. Antes el portal
// dejaba pasar hasta 8 MB en los comprobantes, así que un archivo de 5 a 8 MB
// pasaba la revisión y luego fallaba en Airtable. Ahora:
// - Fotos: se achican y se vuelven JPG en el navegador (de paso
//   convierte HEIC del iPhone/iPad). Una foto de 2000 px en JPG casi
//   nunca pasa de 1 MB. Si el navegador no puede abrir la foto (p. ej.
//   HEIC en Chrome de computadora) y ya pesa 5 MB o menos, se manda tal
//   cual, como antes.
// - PDFs: no se pueden achicar aquí; si pasan de 5 MB se avisa con un
//   mensaje claro al escogerlos.
// Misma lógica que en Recepción. Si se cambia aquí, revisar las otras copias (recepcion.js, aviso.js).
const MAX_BYTES_AIRTABLE = 5 * 1024 * 1024;
const LADO_MAX_FOTO = 2000;

function esPdfArchivo(archivo) {
  return archivo.type === "application/pdf" || /\.pdf$/i.test(archivo.name);
}

function esFotoArchivo(archivo) {
  return archivo.type.startsWith("image/") || /\.(heic|heif)$/i.test(archivo.name);
}

// Revisión al ESCOGER el archivo: devuelve el mensaje de error, o "" si
// se puede subir. soloFotos: para campos de foto (perfil, recogida...).
function errorArchivoParaAirtable(archivo, { soloFotos = false } = {}) {
  if (esFotoArchivo(archivo)) return "";
  if (soloFotos) return "El archivo tiene que ser una foto.";
  if (!esPdfArchivo(archivo)) return "El archivo tiene que ser una foto o un PDF.";
  if (archivo.size > MAX_BYTES_AIRTABLE) {
    const mb = (archivo.size / 1024 / 1024).toFixed(1);
    return `El PDF pesa ${mb} MB y el máximo es 5 MB. Guárdalo más liviano o mándalo como foto.`;
  }
  return "";
}

// Al ENVIAR: { base64, nombre, tipo } listo para el Worker (nombre y tipo
// son los del archivo que de verdad se manda, p. ej. ".jpg" tras achicar).
async function prepararArchivoParaAirtable(archivo, opciones) {
  const error = errorArchivoParaAirtable(archivo, opciones);
  if (error) throw new Error(error);
  if (esPdfArchivo(archivo)) {
    return { base64: await leerArchivoBase64(archivo), nombre: archivo.name, tipo: "application/pdf" };
  }
  for (const [lado, calidad] of [[LADO_MAX_FOTO, 0.85], [1600, 0.7], [1200, 0.6]]) {
    let blob;
    try {
      blob = await comprimirFoto(archivo, lado, calidad);
    } catch (e) {
      break; // el navegador no pudo abrir la foto
    }
    if (blob.size <= MAX_BYTES_AIRTABLE) {
      return {
        base64: await leerArchivoBase64(blob),
        nombre: archivo.name.replace(/\.[^.]+$/, "") + ".jpg",
        tipo: "image/jpeg",
      };
    }
  }
  if (archivo.size <= MAX_BYTES_AIRTABLE) {
    return { base64: await leerArchivoBase64(archivo), nombre: archivo.name, tipo: archivo.type || "application/octet-stream" };
  }
  throw new Error("No se pudo preparar la foto (pesa más de 5 MB). Toma la foto otra vez o mándala en JPG.");
}

function comprimirFoto(archivo, ladoMax, calidad) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    img.onload = () => {
      const escala = Math.min(1, ladoMax / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(img.naturalWidth * escala));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * escala));
      const ctx = canvas.getContext("2d");
      // JPG no tiene transparencia: sin fondo blanco, lo transparente de
      // un PNG (capturas, logos) saldría negro.
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("No se pudo preparar la foto."))),
        "image/jpeg",
        calidad
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("No se pudo abrir la foto."));
    };
    img.src = url;
  });
}

async function subirComprobante(archivo) {
  if (!pagoActual || !archivo) return;

  const error = errorArchivoParaAirtable(archivo);
  if (error) {
    mostrarError(error);
    return;
  }

  const textoLabel = el("textoSubirArchivo");
  const textoOriginal = textoLabel.textContent;
  textoLabel.textContent = "Subiendo...";
  mostrarError("");

  try {
    const preparado = await prepararArchivoParaAirtable(archivo);
    await llamarWorker({
      accion: "subirComprobante",
      pagoId: pagoActual.pagoId,
      archivoBase64: preparado.base64,
      nombreArchivo: preparado.nombre,
      tipoArchivo: preparado.tipo,
    });
    pagoActual.tieneComprobante = true;
    renderPago(pagoActual);
  } catch (e) {
    mostrarError(e.message);
    textoLabel.textContent = textoOriginal;
  }
}

// ---------- foto de perfil editable ----------
// Deja que la propia familia cambie la foto de su hija desde el
// Portal, sin tener que pedírselo a Recepción. Se sube apenas eligen
// el archivo (no hay que tocar "Guardar" aparte), igual que el
// comprobante de pago especial. El worker responde con el perfil
// completo y actualizado (misma forma que "entrar"), así que
// reusamos mostrarPerfilDesdeDatos() para repintar todo con la foto
// nueva de una sola vez.
async function subirFotoPerfil(archivo) {
  if (!alumnaSeleccionada) return;

  const error = errorArchivoParaAirtable(archivo, { soloFotos: true });
  if (error) {
    mostrarError(error);
    return;
  }

  const textoSpan = el("textoFotoPerfil");
  const textoOriginal = textoSpan.textContent;
  textoSpan.textContent = "Subiendo...";
  el("mensajeFotoPerfilOk").hidden = true;
  mostrarError("");

  try {
    const preparado = await prepararArchivoParaAirtable(archivo, { soloFotos: true });
    const datos = await llamarWorker({
      accion: "subirFotoAlumnaFamilia",
      alumnaId: alumnaSeleccionada.id,
      ...credencialesAlumna(),
      archivoBase64: preparado.base64,
      nombreArchivo: preparado.nombre,
      tipoArchivo: preparado.tipo,
    });
    mostrarPerfilDesdeDatos(datos);
    el("mensajeFotoPerfilOk").hidden = false;
  } catch (e) {
    mostrarError(e.message);
  } finally {
    textoSpan.textContent = textoOriginal;
  }
}

// ---------- recuperar clave (pantalla de clave) ----------

async function recuperarClave() {
  const btn = el("btnRecuperarWhatsapp");
  const msg = el("mensajeRecuperarClave");
  btn.disabled = true;
  const textoOriginal = btn.textContent;
  btn.textContent = "Enviando...";
  msg.hidden = true;
  mostrarError("");

  try {
    const datos = await llamarWorker({
      accion: "recuperarClave",
      alumnaId: alumnaSeleccionada.id,
    });
    msg.textContent =
      "✅ Te enviamos tu clave por WhatsApp al número terminado en " +
      (datos.ultimosDigitos || "****") +
      ".";
    msg.hidden = false;
  } catch (e) {
    mostrarError(e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
}

async function recuperarClavePorCorreo() {
  const btn = el("btnEnviarRecuperarCorreo");
  const msg = el("mensajeRecuperarClave");
  const correo = el("inputRecuperarCorreo").value.trim();
  msg.hidden = true;
  mostrarError("");

  if (!correo) {
    mostrarError("Escribe tu correo.");
    return;
  }

  btn.disabled = true;
  const textoOriginal = btn.textContent;
  btn.textContent = "Enviando...";

  try {
    await llamarWorker({
      accion: "recuperarClavePorCorreo",
      alumnaId: alumnaSeleccionada.id,
      correo,
    });
    msg.textContent = "✅ Te enviamos tu clave a tu correo. Revisa tu bandeja de entrada (y la carpeta de spam).";
    msg.hidden = false;
  } catch (e) {
    mostrarError(e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
}

// ---------- recuperar clave FAMILIAR (pantalla inicial) ----------
// Como la "familia" no tiene su propio WhatsApp/correo en Airtable,
// piden buscar a UNA de sus hijas y le reenviamos la clave familiar
// al contacto que ya tenemos registrado para ella.

function renderListaHijaRecuperarFamiliar(filtro) {
  const cont = el("listaHijaRecuperarFamiliar");
  cont.innerHTML = "";
  const texto = (filtro || "").trim().toLowerCase();

  if (!texto) {
    const aviso = document.createElement("p");
    aviso.className = "lista-alumnas-aviso";
    aviso.textContent = "Escribe el nombre de tu hija para buscarla.";
    cont.appendChild(aviso);
    return;
  }

  const filtradas = alumnas.filter((a) => a.nombre.toLowerCase().includes(texto));

  if (filtradas.length === 0) {
    const vacio = document.createElement("p");
    vacio.className = "lista-alumnas-aviso";
    vacio.textContent = "No encontramos ese nombre. Revisa cómo lo escribiste.";
    cont.appendChild(vacio);
    return;
  }

  filtradas.slice(0, 30).forEach((a) => {
    const btn = document.createElement("button");
    btn.textContent = a.nombre;
    btn.addEventListener("click", () => seleccionarHijaRecuperarFamiliar(a));
    cont.appendChild(btn);
  });
}

function seleccionarHijaRecuperarFamiliar(a) {
  hijaSeleccionadaRecuperarFamiliar = a;
  el("nombreHijaRecuperarFamiliar").textContent = a.nombre;
  el("buscarHijaRecuperarFamiliar").value = "";
  el("listaHijaRecuperarFamiliar").innerHTML = "";
  el("bloqueOpcionesRecuperarFamiliar").hidden = false;
  el("bloqueRecuperarFamiliarCorreo").hidden = true;
  el("inputRecuperarFamiliarCorreo").value = "";
  el("mensajeRecuperarFamiliar").hidden = true;
}

async function recuperarClaveFamiliarPorWhatsapp() {
  if (!hijaSeleccionadaRecuperarFamiliar) return;
  const btn = el("btnRecuperarFamiliarWhatsapp");
  const msg = el("mensajeRecuperarFamiliar");
  btn.disabled = true;
  const textoOriginal = btn.textContent;
  btn.textContent = "Enviando...";
  msg.hidden = true;
  mostrarError("");

  try {
    const datos = await llamarWorker({
      accion: "recuperarClaveFamiliar",
      alumnaId: hijaSeleccionadaRecuperarFamiliar.id,
    });
    msg.textContent =
      "✅ Te enviamos la clave familiar por WhatsApp al número terminado en " +
      (datos.ultimosDigitos || "****") +
      ".";
    msg.hidden = false;
  } catch (e) {
    mostrarError(e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
}

async function recuperarClaveFamiliarPorCorreo() {
  if (!hijaSeleccionadaRecuperarFamiliar) return;
  const btn = el("btnEnviarRecuperarFamiliarCorreo");
  const msg = el("mensajeRecuperarFamiliar");
  const correo = el("inputRecuperarFamiliarCorreo").value.trim();
  msg.hidden = true;
  mostrarError("");

  if (!correo) {
    mostrarError("Escribe tu correo.");
    return;
  }

  btn.disabled = true;
  const textoOriginal = btn.textContent;
  btn.textContent = "Enviando...";

  try {
    await llamarWorker({
      accion: "recuperarClaveFamiliarPorCorreo",
      alumnaId: hijaSeleccionadaRecuperarFamiliar.id,
      correo,
    });
    msg.textContent = "✅ Te enviamos la clave familiar a tu correo. Revisa tu bandeja de entrada (y la carpeta de spam).";
    msg.hidden = false;
  } catch (e) {
    mostrarError(e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
}

// ---------- cambiar clave (dentro del perfil) ----------

async function guardarNuevaClave() {
  const nueva = el("inputClaveNueva").value.trim();
  const confirmar = el("inputClaveConfirmar").value.trim();
  mostrarError("");
  el("mensajeClaveOk").hidden = true;

  if (!nueva || !confirmar) {
    mostrarError("Escribe tu nueva clave y confírmala.");
    return;
  }
  if (nueva.length < 6) {
    mostrarError("Tu nueva clave debe tener al menos 6 caracteres.");
    return;
  }
  if (nueva !== confirmar) {
    mostrarError("Las dos claves no coinciden.");
    return;
  }

  const btn = el("btnGuardarClave");
  btn.disabled = true;
  const textoOriginal = btn.textContent;
  btn.textContent = "Guardando...";

  try {
    await llamarWorker({
      accion: "cambiarClave",
      alumnaId: alumnaSeleccionada.id,
      claveActual,
      claveNueva: nueva,
    });
    claveActual = nueva;
    el("inputClaveNueva").value = "";
    el("inputClaveConfirmar").value = "";
    el("mensajeClaveOk").hidden = false;
  } catch (e) {
    mostrarError(e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
}

// ---------- cambiar clave familiar (dentro del perfil, en modo familia) ----------

async function guardarNuevaClaveFamiliar() {
  const nueva = el("inputClaveFamiliarNueva").value.trim();
  const confirmar = el("inputClaveFamiliarConfirmar").value.trim();
  mostrarError("");
  el("mensajeClaveFamiliarOk").hidden = true;

  if (!nueva || !confirmar) {
    mostrarError("Escribe la nueva clave familiar y confírmala.");
    return;
  }
  if (nueva.length < 6) {
    mostrarError("La nueva clave familiar debe tener al menos 6 caracteres.");
    return;
  }
  if (nueva !== confirmar) {
    mostrarError("Las dos claves familiares no coinciden.");
    return;
  }

  const btn = el("btnGuardarClaveFamiliar");
  btn.disabled = true;
  const textoOriginal = btn.textContent;
  btn.textContent = "Guardando...";

  try {
    await llamarWorker({
      accion: "cambiarClaveFamiliar",
      familiaId: familiaIdActual,
      claveActual: claveFamiliarActual,
      claveNueva: nueva,
    });
    claveFamiliarActual = nueva;
    // Actualizamos también el atajo guardado en este dispositivo, para
    // que "Entrar como [familia]" siga funcionando con la clave nueva.
    guardarClaveFamiliarLocal(nueva, nombreFamiliaActual);
    actualizarBotonFamiliaGuardada();
    el("inputClaveFamiliarNueva").value = "";
    el("inputClaveFamiliarConfirmar").value = "";
    el("mensajeClaveFamiliarOk").hidden = false;
  } catch (e) {
    mostrarError(e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
}

// ---------- unir con otra hija (grupo familiar permanente) ----------
// A diferencia de "Agregar a otra hija" (que solo recuerda cosas en
// ESTE dispositivo), esto crea/actualiza de verdad la relación en la
// tabla FAMILIAS PORTAL de Airtable, para que quede igual desde
// cualquier celular o computadora. No depende de la academia: basta
// con que quien lo haga sepa las claves individuales de las dos hijas
// que quiere unir (o la clave familiar, si ya está en modo familia).

// IDs que ya se están mostrando en el perfil actual, para no
// ofrecerlos de nuevo en el buscador.
function idsYaEnPerfilActual() {
  if (modoFamilia) return datosHijasFamilia.map((d) => d.id);
  return alumnaSeleccionada ? [alumnaSeleccionada.id] : [];
}

function renderListaHermanaUnir(filtro) {
  const cont = el("listaHermanaUnir");
  cont.innerHTML = "";
  const texto = (filtro || "").trim().toLowerCase();

  if (!texto) {
    const aviso = document.createElement("p");
    aviso.className = "lista-alumnas-aviso";
    aviso.textContent = "Escribe el nombre de tu otra hija para buscarla.";
    cont.appendChild(aviso);
    return;
  }

  const yaIncluidas = idsYaEnPerfilActual();
  const filtradas = alumnas.filter(
    (a) => a.nombre.toLowerCase().includes(texto) && !yaIncluidas.includes(a.id)
  );

  if (filtradas.length === 0) {
    const vacio = document.createElement("p");
    vacio.className = "lista-alumnas-aviso";
    vacio.textContent = "No encontramos ese nombre. Revisa cómo lo escribiste.";
    cont.appendChild(vacio);
    return;
  }

  filtradas.slice(0, 30).forEach((a) => {
    const btn = document.createElement("button");
    btn.textContent = a.nombre;
    btn.addEventListener("click", () => seleccionarHermanaUnir(a));
    cont.appendChild(btn);
  });
}

function seleccionarHermanaUnir(a) {
  hermanaSeleccionadaUnir = a;
  el("nombreHermanaUnirElegida").textContent = a.nombre;
  el("inputClaveHermanaUnir").value = "";
  el("inputClaveFamiliarNuevaUnir").value = "";
  el("inputClaveFamiliarNuevaUnirConfirmar").value = "";
  el("buscarHermanaUnir").value = "";
  el("listaHermanaUnir").innerHTML = "";
  el("bloqueConfirmarUnir").hidden = false;
  el("inputClaveHermanaUnir").focus();
}

async function confirmarUnirFamilia() {
  if (!hermanaSeleccionadaUnir) return;

  const claveHermana = el("inputClaveHermanaUnir").value.trim();
  const nuevaClave = el("inputClaveFamiliarNuevaUnir").value.trim();
  const nuevaClaveConfirmar = el("inputClaveFamiliarNuevaUnirConfirmar").value.trim();

  mostrarError("");
  el("mensajeUnirFamiliaOk").hidden = true;

  if (!claveHermana) {
    mostrarError("Escribe la clave de tu otra hija.");
    return;
  }
  if (nuevaClave || nuevaClaveConfirmar) {
    if (nuevaClave.length < 6) {
      mostrarError("La nueva clave familiar debe tener al menos 6 caracteres.");
      return;
    }
    if (nuevaClave !== nuevaClaveConfirmar) {
      mostrarError("Las dos claves familiares no coinciden.");
      return;
    }
  }

  const btn = el("btnConfirmarUnirFamilia");
  btn.disabled = true;
  const textoOriginal = btn.textContent;
  btn.textContent = "Uniendo...";

  const nombreHermanaUnida = hermanaSeleccionadaUnir.nombre;

  try {
    const payload = {
      accion: "agregarHermanaAFamilia",
      hermanaId: hermanaSeleccionadaUnir.id,
      claveHermana,
    };
    if (nuevaClave) payload.claveFamiliarNueva = nuevaClave;

    if (modoFamilia) {
      payload.familiaId = familiaIdActual;
      payload.claveFamiliar = claveFamiliarActual;
    } else {
      payload.alumnaId = alumnaSeleccionada.id;
      payload.claveAlumna = claveActual;
    }

    const resp = await llamarWorker(payload);

    hermanaSeleccionadaUnir = null;
    el("bloqueUnirFamilia").hidden = true;
    el("bloqueConfirmarUnir").hidden = true;
    el("buscarHermanaUnir").value = "";
    el("listaHermanaUnir").innerHTML = "";
    el("inputClaveHermanaUnir").value = "";
    el("inputClaveFamiliarNuevaUnir").value = "";
    el("inputClaveFamiliarNuevaUnirConfirmar").value = "";

    // Recargamos el grupo familiar completo (todas las hermanas juntas)
    // usando la clave familiar que se acaba de confirmar o crear —
    // así el perfil que se ve ya queda en modo familia, actualizado.
    await entrarConClaveFamiliar(resp.claveFamiliar);

    if (resp.claveFamiliar) {
      const mensajeClave = resp.esNueva
        ? `✅ ¡Listo! Unieron a ${nombreHermanaUnida}. Guarda esta clave familiar — la van a necesitar para entrar juntas desde cualquier celular o computadora:\n\n${resp.claveFamiliar}`
        : `✅ ¡Listo! Unieron a ${nombreHermanaUnida} a su grupo familiar.\n\nLa clave familiar es: ${resp.claveFamiliar}`;
      window.alert(mensajeClave);
    }
  } catch (e) {
    mostrarError(e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
}

// ---------- historial de mensualidades ----------

async function verHistorialPagos() {
  const btn = el("btnHistorialPagos");
  btn.disabled = true;
  const textoOriginal = btn.textContent;
  btn.textContent = "Cargando...";
  mostrarError("");

  try {
    const datos = await llamarWorker({
      accion: "historialPagos",
      alumnaId: alumnaSeleccionada.id,
      ...credencialesAlumna(),
    });
    renderHistorialPagos(datos.historial || [], datos.anio);
    mostrarPantalla("pantallaHistorialPagos");
  } catch (e) {
    mostrarError(e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
}

async function actualizarHistorialPagos() {
  try {
    const datos = await llamarWorker({
      accion: "historialPagos",
      alumnaId: alumnaSeleccionada.id,
      ...credencialesAlumna(),
    });
    renderHistorialPagos(datos.historial || [], datos.anio);
  } catch (e) {
    mostrarError(e.message);
  }
}

function renderHistorialPagos(lista, anio) {
  el("historialTitulo").textContent = "📅 Mensualidades " + (anio || "");

  const cont = el("listaHistorialPagos");
  cont.innerHTML = "";

  if (!lista || !lista.length) {
    const vacio = document.createElement("p");
    vacio.className = "mensaje-vacio";
    vacio.textContent = "Todavía no hay mensualidades registradas este año.";
    cont.appendChild(vacio);
    return;
  }

  lista.forEach((p) => {
    const card = document.createElement("div");
    card.className = "historial-card";

    const filaSuperior = document.createElement("div");
    filaSuperior.className = "historial-fila-superior";

    const mes = document.createElement("span");
    mes.className = "historial-mes";
    mes.textContent = p.mes || "-";
    filaSuperior.appendChild(mes);

    const clase = claseBadge(p.estado);
    const badge = document.createElement("span");
    badge.className = "badge-estado " + (clase || "badge-neutro");
    badge.textContent = p.estado || "-";
    filaSuperior.appendChild(badge);

    card.appendChild(filaSuperior);

    // Todo lo demás (monto, botón de pago, botón de comprobante) va
    // dentro de un solo contenedor con espaciado parejo (gap), para
    // que nunca queden encimados sin importar cuáles de estos
    // elementos aparezcan o no en cada mensualidad.
    const cuerpo = document.createElement("div");
    cuerpo.className = "historial-cuerpo";

    if (p.monto) {
      const monto = document.createElement("p");
      monto.className = "historial-monto";
      monto.textContent = "Monto: Q" + p.monto;
      cuerpo.appendChild(monto);
    }

    const yaPagado = (p.estado || "").toUpperCase() === "PAGADO";
    if (!yaPagado) {
      if (p.linkPago) {
        const link = document.createElement("a");
        link.className = "btn-secundario btn-link-pago-chico";
        link.href = p.linkPago;
        link.target = "_blank";
        link.rel = "noopener";
        link.textContent = "💳 Pagar ahora";
        cuerpo.appendChild(link);
      } else {
        const btnGenerar = document.createElement("button");
        btnGenerar.className = "btn-secundario btn-generar-chico";
        btnGenerar.textContent = "Generar link de pago";
        btnGenerar.addEventListener("click", () => generarLinkHistorial(p.pagoId, btnGenerar));
        cuerpo.appendChild(btnGenerar);
      }
    }

    // Subir comprobante de pago de ESTA mensualidad (dispara la misma
    // automatización que ya tienen: al subirlo, el estado pasa a "EN
    // REVISION"). Se ofrece en cualquier mensualidad, no solo la del
    // mes actual, por si pagan por otro medio y necesitan mandar el
    // comprobante.
    if (p.tieneComprobante) {
      const ok = document.createElement("p");
      ok.className = "comprobante-ok";
      ok.textContent = "✅ Ya subiste tu comprobante de pago.";
      cuerpo.appendChild(ok);
    } else {
      const label = document.createElement("label");
      label.className = "btn-secundario btn-subir-archivo-historial";

      const span = document.createElement("span");
      span.textContent = "📎 Subir comprobante de pago";

      const input = document.createElement("input");
      input.type = "file";
      input.accept = "image/*,.pdf";
      input.hidden = true;
      input.addEventListener("change", (e) => {
        const archivo = e.target.files && e.target.files[0];
        if (archivo) subirComprobanteHistorial(p.pagoId, archivo, span);
      });

      label.appendChild(span);
      label.appendChild(input);
      cuerpo.appendChild(label);
    }

    card.appendChild(cuerpo);
    cont.appendChild(card);
  });
}

async function generarLinkHistorial(pagoId, boton) {
  boton.disabled = true;
  const textoOriginal = boton.textContent;
  boton.textContent = "Generando...";
  mostrarError("");

  try {
    await llamarWorker({ accion: "generarLink", pagoId, alumnaId: alumnaSeleccionada.id, ...credencialesAlumna() });
    await actualizarHistorialPagos();
  } catch (e) {
    mostrarError(e.message);
    boton.disabled = false;
    boton.textContent = textoOriginal;
  }
}

async function subirComprobanteHistorial(pagoId, archivo, spanTexto) {
  const error = errorArchivoParaAirtable(archivo);
  if (error) {
    mostrarError(error);
    return;
  }

  const textoOriginal = spanTexto.textContent;
  spanTexto.textContent = "Subiendo...";
  mostrarError("");

  try {
    const preparado = await prepararArchivoParaAirtable(archivo);
    await llamarWorker({
      accion: "subirComprobante",
      pagoId,
      archivoBase64: preparado.base64,
      nombreArchivo: preparado.nombre,
      tipoArchivo: preparado.tipo,
    });
    await actualizarHistorialPagos();
  } catch (e) {
    mostrarError(e.message);
    spanTexto.textContent = textoOriginal;
  }
}

// ---------- chat con las maestras ----------

function formatearHoraChat(fechaIso) {
  const f = new Date(fechaIso);
  return f.toLocaleTimeString("es-GT", { hour: "2-digit", minute: "2-digit" });
}

function renderChat(mensajes) {
  const cont = el("chatMensajes");
  const estabaAbajo =
    cont.scrollHeight - cont.scrollTop - cont.clientHeight < 40;

  cont.innerHTML = "";

  if (!mensajes || !mensajes.length) {
    const vacio = document.createElement("p");
    vacio.className = "chat-vacio";
    vacio.textContent = "Todavía no hay mensajes. Escribe el primero 👇";
    cont.appendChild(vacio);
    return;
  }

  mensajes.forEach((m) => {
    const fila = document.createElement("div");
    fila.className = "chat-fila " + (m.rol === "FAMILIA" ? "chat-fila-familia" : "chat-fila-maestra");

    const burbuja = document.createElement("div");
    burbuja.className = "chat-burbuja " + (m.rol === "FAMILIA" ? "chat-burbuja-familia" : "chat-burbuja-maestra");

    const autor = document.createElement("p");
    autor.className = "chat-autor";
    autor.textContent = m.rol === "FAMILIA" ? "Tú" : m.autor || "Maestras";
    burbuja.appendChild(autor);

    const texto = document.createElement("p");
    texto.className = "chat-texto";
    texto.textContent = m.texto;
    burbuja.appendChild(texto);

    const hora = document.createElement("p");
    hora.className = "chat-hora";
    hora.textContent = formatearHoraChat(m.fecha);
    burbuja.appendChild(hora);

    fila.appendChild(burbuja);
    cont.appendChild(fila);
  });

  // Si ya estaba viendo el final de la conversación, lo dejamos ahí
  // (auto-scroll); si había subido a leer mensajes viejos, no lo
  // interrumpimos brincándolo hasta abajo en cada revisión.
  if (estabaAbajo) {
    cont.scrollTop = cont.scrollHeight;
  }
}

async function cargarChat(mostrarCargando) {
  if (mostrarCargando) {
    el("chatMensajes").innerHTML = '<p class="chat-vacio">Cargando mensajes...</p>';
  }
  try {
    const datos = await llamarWorker({
      accion: "chatObtener",
      alumnaId: alumnaSeleccionada.id,
      maestraId: maestraSeleccionadaChat.id,
      // El Worker confirma con la clave que es la familia de la alumna.
      ...credencialesAlumna(),
    });
    renderChat(datos.mensajes || []);
  } catch (e) {
    mostrarError(e.message);
  }
}

function detenerPollingChat() {
  if (chatPollingInterval) {
    clearInterval(chatPollingInterval);
    chatPollingInterval = null;
  }
}

// ---------- selector de maestra ----------
// Cada conversación es privada por alumna Y por maestra (para
// privacidad de todos), así que antes de abrir el chat el papá elige
// con cuál de las maestras de su alumna quiere hablar.

function renderListaMaestrasChat(maestras) {
  const cont = el("listaMaestrasChat");
  cont.innerHTML = "";

  if (!maestras || !maestras.length) {
    const aviso = document.createElement("p");
    aviso.className = "lista-alumnas-aviso";
    aviso.textContent = "Todavía no hay maestras asignadas a tu alumna. Contacta a la academia.";
    cont.appendChild(aviso);
    return;
  }

  maestras.forEach((m) => {
    const btn = document.createElement("button");
    btn.textContent = m.nombre;
    btn.addEventListener("click", () => abrirChat(m));
    cont.appendChild(btn);
  });
}

// Clave con la que se entró (de la alumna o la familiar), para las
// acciones del Worker que confirman que quien pregunta es su familia
// (código de recogida, maestras de la alumna, evaluación de maestras,
// chat, asistencia, avisos, reconocimientos, participación en el show
// y la prueba de notificaciones).
function credencialesAlumna() {
  return modoFamilia ? { claveFamiliar: claveFamiliarActual } : { clave: claveActual };
}

async function abrirSelectorMaestra() {
  mostrarPantalla("pantallaSelectorMaestra");
  el("listaMaestrasChat").innerHTML = '<p class="lista-alumnas-aviso">Cargando maestras...</p>';
  try {
    const datos = await llamarWorker({
      accion: "maestrasDeAlumna",
      alumnaId: alumnaSeleccionada.id,
      ...credencialesAlumna(),
    });
    renderListaMaestrasChat(datos.maestras || []);
  } catch (e) {
    mostrarError(e.message);
  }
}

async function abrirChat(maestra) {
  maestraSeleccionadaChat = maestra;
  el("chatTitulo").textContent = "💬 " + maestra.nombre;
  el("chatInput").value = "";
  mostrarPantalla("pantallaChat");
  await cargarChat(true);

  detenerPollingChat();
  chatPollingInterval = setInterval(() => cargarChat(false), 12000);
}

async function enviarMensajeChat() {
  const input = el("chatInput");
  const texto = input.value.trim();
  if (!texto) return;

  const btn = el("btnChatEnviar");
  btn.disabled = true;
  input.value = "";

  try {
    await llamarWorker({
      accion: "chatEnviar",
      alumnaId: alumnaSeleccionada.id,
      maestraId: maestraSeleccionadaChat.id,
      ...credencialesAlumna(),
      texto,
    });
    await cargarChat(false);
  } catch (e) {
    input.value = texto;
    mostrarError(e.message);
  } finally {
    btn.disabled = false;
    input.focus();
  }
}

// ---------- eventos ----------
el("buscarAlumna").addEventListener("input", (e) => renderAlumnas(e.target.value));

el("btnAtrasClave").addEventListener("click", () => {
  alumnaSeleccionada = null;
  mostrarPantalla("pantallaAlumna");
});

el("btnEntrar").addEventListener("click", entrar);

el("inputClave").addEventListener("keydown", (e) => {
  if (e.key === "Enter") entrar();
});

el("btnSalir").addEventListener("click", () => {
  alumnaSeleccionada = null;
  pagoActual = null;
  claveActual = "";
  modoFamilia = false;
  datosHijasFamilia = [];
  familiaIdActual = null;
  claveFamiliarActual = "";
  el("buscarAlumna").value = "";
  renderAlumnas("");
  // Quitamos la decoración de cumpleaños (era de esa alumna en
  // particular); si es octubre o diciembre, vuelve el tema del mes.
  aplicarDecoracion(obtenerTemaDelDia());
  mostrarPantalla("pantallaAlumna");
});

// ---------- objetivo mensual de clases (botón que abre/cierra el panel) ----------

el("btnObjetivosMensuales").addEventListener("click", () => {
  const panel = el("panelObjetivosMensuales");
  panel.hidden = !panel.hidden;
  el("btnObjetivosMensuales").textContent = panel.hidden
    ? "🎯 Objetivo mensual de clases"
    : "🎯 Ocultar objetivo mensual de clases";
});

// ---------- videos de clase (botón que abre/cierra el panel) ----------

el("btnVideosClase").addEventListener("click", () => {
  const panel = el("panelVideosClase");
  panel.hidden = !panel.hidden;
  el("btnVideosClase").textContent = panel.hidden
    ? "🎥 Videos de mis clases"
    : "🎥 Ocultar videos de mis clases";
});

// ---------- audios de clase (botón que abre/cierra el panel) ----------

el("btnAudiosClase").addEventListener("click", () => {
  const panel = el("panelAudiosClase");
  panel.hidden = !panel.hidden;
  el("btnAudiosClase").textContent = panel.hidden
    ? "🎵 Audios de mis clases"
    : "🎵 Ocultar audios de mis clases";
});

// ---------- código de recogida (botón que abre/cierra el panel) ----------

el("btnCodigoRecogida").addEventListener("click", () => {
  const panel = el("panelCodigoRecogida");
  panel.hidden = !panel.hidden;
  el("btnCodigoRecogida").textContent = panel.hidden
    ? "🔐 Código de recogida"
    : "🔐 Ocultar código de recogida";
});

// ---------- perfil familiar: unir / cambiar / olvidar ----------

el("btnUnirFamilia").addEventListener("click", () => {
  const bloque = el("bloqueUnirFamilia");
  bloque.hidden = !bloque.hidden;
  if (!bloque.hidden) {
    el("buscarHermanaUnir").value = "";
    el("listaHermanaUnir").innerHTML = "";
    el("bloqueConfirmarUnir").hidden = true;
    hermanaSeleccionadaUnir = null;
    el("mensajeUnirFamiliaOk").hidden = true;
    el("buscarHermanaUnir").focus();
  }
});

el("buscarHermanaUnir").addEventListener("input", (e) => renderListaHermanaUnir(e.target.value));

el("btnCancelarUnirFamilia").addEventListener("click", () => {
  hermanaSeleccionadaUnir = null;
  el("bloqueConfirmarUnir").hidden = true;
  el("buscarHermanaUnir").value = "";
  el("listaHermanaUnir").innerHTML = "";
  el("buscarHermanaUnir").focus();
});

el("btnConfirmarUnirFamilia").addEventListener("click", confirmarUnirFamilia);

el("btnOlvidarDispositivo").addEventListener("click", () => {
  const conFirmar = window.confirm(
    "¿Olvidar la clave familiar guardada en este dispositivo? La próxima vez van a necesitar escribirla otra vez."
  );
  if (!conFirmar) return;
  borrarClaveFamiliarLocal();
  actualizarBotonFamiliaGuardada();
});

// ---------- entrar con clave familiar ----------

el("btnMostrarClaveFamiliar").addEventListener("click", () => {
  const bloque = el("bloqueClaveFamiliar");
  bloque.hidden = !bloque.hidden;
  if (!bloque.hidden) el("inputClaveFamiliar").focus();
});

el("btnEntrarFamilia").addEventListener("click", () => entrarConClaveFamiliar());

el("btnMostrarRecuperarFamiliar").addEventListener("click", () => {
  const bloque = el("bloqueRecuperarFamiliar");
  bloque.hidden = !bloque.hidden;
  if (!bloque.hidden) {
    hijaSeleccionadaRecuperarFamiliar = null;
    el("buscarHijaRecuperarFamiliar").value = "";
    el("listaHijaRecuperarFamiliar").innerHTML = "";
    el("bloqueOpcionesRecuperarFamiliar").hidden = true;
    el("mensajeRecuperarFamiliar").hidden = true;
    el("buscarHijaRecuperarFamiliar").focus();
  }
});

el("buscarHijaRecuperarFamiliar").addEventListener("input", (e) =>
  renderListaHijaRecuperarFamiliar(e.target.value)
);

el("btnRecuperarFamiliarWhatsapp").addEventListener("click", recuperarClaveFamiliarPorWhatsapp);

el("btnMostrarRecuperarFamiliarCorreo").addEventListener("click", () => {
  el("bloqueRecuperarFamiliarCorreo").hidden = !el("bloqueRecuperarFamiliarCorreo").hidden;
});

el("btnEnviarRecuperarFamiliarCorreo").addEventListener("click", recuperarClaveFamiliarPorCorreo);

el("inputRecuperarFamiliarCorreo").addEventListener("keydown", (e) => {
  if (e.key === "Enter") recuperarClaveFamiliarPorCorreo();
});

el("inputClaveFamiliar").addEventListener("keydown", (e) => {
  if (e.key === "Enter") entrarConClaveFamiliar();
});

el("btnEntrarFamiliaGuardada").addEventListener("click", () => {
  const guardado = cargarClaveFamiliarLocal();
  if (guardado && guardado.clave) entrarConClaveFamiliar(guardado.clave);
});

el("btnGenerarLink").addEventListener("click", generarLinkPago);

el("inputComprobante").addEventListener("change", (e) => {
  const archivo = e.target.files && e.target.files[0];
  if (archivo) subirComprobante(archivo);
});

el("inputFotoPerfil").addEventListener("change", (e) => {
  const archivo = e.target.files && e.target.files[0];
  if (archivo) subirFotoPerfil(archivo);
  el("inputFotoPerfil").value = "";
});

el("btnVerEvaluaciones").addEventListener("click", verEvaluaciones);

el("btnAtrasEvaluaciones").addEventListener("click", () => {
  mostrarPantalla("pantallaPerfil");
});

el("btnMostrarRecuperar").addEventListener("click", () => {
  const bloque = el("bloqueRecuperar");
  bloque.hidden = !bloque.hidden;
});

el("btnRecuperarWhatsapp").addEventListener("click", recuperarClave);

el("btnMostrarRecuperarCorreo").addEventListener("click", () => {
  el("bloqueRecuperarCorreo").hidden = !el("bloqueRecuperarCorreo").hidden;
});

el("btnEnviarRecuperarCorreo").addEventListener("click", recuperarClavePorCorreo);

el("inputRecuperarCorreo").addEventListener("keydown", (e) => {
  if (e.key === "Enter") recuperarClavePorCorreo();
});

el("btnGuardarClave").addEventListener("click", guardarNuevaClave);
el("btnGuardarClaveFamiliar").addEventListener("click", guardarNuevaClaveFamiliar);

el("btnHistorialPagos").addEventListener("click", verHistorialPagos);

el("btnAtrasHistorial").addEventListener("click", () => {
  mostrarPantalla("pantallaPerfil");
});

el("btnChat").addEventListener("click", abrirSelectorMaestra);

el("btnAtrasSelectorMaestra").addEventListener("click", () => {
  mostrarPantalla("pantallaPerfil");
});

el("btnAtrasChat").addEventListener("click", () => {
  maestraSeleccionadaChat = null;
  abrirSelectorMaestra();
});

el("btnChatEnviar").addEventListener("click", enviarMensajeChat);

el("chatInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    enviarMensajeChat();
  }
});

// ==========================================
// EVALUAR A MIS MAESTRAS (las alumnas evalúan a sus maestras)
// ==========================================
// Recepción enciende/apaga esto con un interruptor global; cada vez que
// lo enciende se abre una RONDA nueva. El Worker decide qué maestras le
// faltan a esta alumna en la ronda en curso (una evaluación por maestra
// por ronda), y también valida todo otra vez al guardar — esta pantalla
// solo es la cara bonita.

const CRITERIOS_EVAL_MAESTRAS = [
  { clave: "puntualidad", titulo: "Puntualidad", ayuda: "¿Llega a tiempo a la clase?" },
  { clave: "explicaClaro", titulo: "Explica claro", ayuda: "¿Se entienden los pasos y las correcciones?" },
  { clave: "paciencia", titulo: "Paciencia", ayuda: "¿Cómo trata a las alumnas cuando algo no sale?" },
  { clave: "motiva", titulo: "Motiva", ayuda: "¿Hace que quieras seguir intentando?" },
  { clave: "ambiente", titulo: "Ambiente de la clase", ayuda: "¿Se siente divertida, segura y cómoda?" },
  { clave: "atencionIndividual", titulo: "Atención individual", ayuda: "¿Se nota que te pone cuidado a ti?" },
  { clave: "organizacionTiempo", titulo: "Organización del tiempo", ayuda: "¿La clase se siente bien aprovechada?" },
  { clave: "disciplina", titulo: "Disciplina y control del grupo", ayuda: "¿Mantiene el orden sin ser dura de más?" },
];

// Caritas → 1/3/5, para que se puedan comparar en Airtable con la
// calificación general de 1 a 5 estrellas.
const CARITAS_EVAL = [
  { valor: 1, emoji: "😞", texto: "Mal" },
  { valor: 3, emoji: "😐", texto: "Regular" },
  { valor: 5, emoji: "😊", texto: "Bien" },
];

let maestraEnEvaluacion = null;
let respuestasEval = {};

async function actualizarBotonEvaluarMaestras() {
  const btn = el("btnEvaluarMaestras");
  btn.hidden = true;
  if (!alumnaSeleccionada) return;
  const alumnaDeEstaConsulta = alumnaSeleccionada.id;
  try {
    const datos = await llamarWorker({
      accion: "evaluacionMaestrasEstado",
      alumnaId: alumnaDeEstaConsulta,
      ...credencialesAlumna(),
    });
    // Si mientras tanto cambió de hermana, esta respuesta ya no aplica.
    if (alumnaSeleccionada && alumnaSeleccionada.id === alumnaDeEstaConsulta) {
      btn.hidden = !datos.activa;
    }
  } catch (e) {
    btn.hidden = true;
  }
}

async function abrirEvalMaestras() {
  mostrarPantalla("pantallaEvalMaestras");
  const cont = el("listaEvalMaestras");
  cont.innerHTML = '<p class="lista-alumnas-aviso">Cargando maestras...</p>';
  try {
    const datos = await llamarWorker({
      accion: "evaluacionMaestrasEstado",
      alumnaId: alumnaSeleccionada.id,
      ...credencialesAlumna(),
    });
    cont.innerHTML = "";
    if (!datos.activa) {
      cont.innerHTML = '<p class="lista-alumnas-aviso">La evaluación ya no está disponible.</p>';
      el("btnEvaluarMaestras").hidden = true;
      return;
    }
    if (!datos.maestras.length) {
      cont.innerHTML = '<p class="lista-alumnas-aviso">¡Listo! Ya evaluaste a todas tus maestras 💗 ¡Gracias!</p>';
      return;
    }
    datos.maestras.forEach((m) => {
      const btn = document.createElement("button");
      btn.textContent = m.nombre;
      btn.addEventListener("click", () => abrirFormEval(m));
      cont.appendChild(btn);
    });
  } catch (e) {
    cont.innerHTML = "";
    mostrarError(e.message);
  }
}

function abrirFormEval(maestra) {
  maestraEnEvaluacion = maestra;
  respuestasEval = {};
  el("evalFormTitulo").textContent = "⭐ " + maestra.nombre;
  el("evalComentario").value = "";

  const cont = el("evalCriterios");
  cont.innerHTML = "";
  CRITERIOS_EVAL_MAESTRAS.forEach((c) => {
    const bloque = document.createElement("div");
    bloque.className = "eval-pregunta";
    const titulo = document.createElement("p");
    titulo.className = "eval-titulo";
    titulo.textContent = c.titulo;
    const ayuda = document.createElement("p");
    ayuda.className = "eval-ayuda";
    ayuda.textContent = c.ayuda;
    const fila = document.createElement("div");
    fila.className = "eval-caritas";
    CARITAS_EVAL.forEach((car) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "eval-carita";
      b.innerHTML = `<span class="eval-carita-emoji">${car.emoji}</span><span>${car.texto}</span>`;
      b.addEventListener("click", () => {
        respuestasEval[c.clave] = car.valor;
        fila.querySelectorAll(".eval-carita").forEach((x) => x.classList.remove("activo"));
        b.classList.add("activo");
      });
      fila.appendChild(b);
    });
    bloque.append(titulo, ayuda, fila);
    cont.appendChild(bloque);
  });

  const estrellas = el("evalGeneral");
  estrellas.innerHTML = "";
  for (let n = 1; n <= 5; n++) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "eval-estrella";
    b.textContent = "★";
    b.setAttribute("aria-label", n + " de 5 estrellas");
    b.addEventListener("click", () => {
      respuestasEval.general = n;
      estrellas.querySelectorAll(".eval-estrella").forEach((x, i) => {
        x.classList.toggle("activo", i < n);
      });
    });
    estrellas.appendChild(b);
  }

  mostrarPantalla("pantallaEvalForm");
  window.scrollTo({ top: 0 });
}

async function enviarEvaluacionMaestra() {
  const faltan = CRITERIOS_EVAL_MAESTRAS.some((c) => !respuestasEval[c.clave]) || !respuestasEval.general;
  if (faltan) {
    mostrarError("Falta contestar todas las preguntas y elegir la calificación general ⭐");
    return;
  }
  const btn = el("btnEnviarEvaluacion");
  btn.disabled = true;
  btn.textContent = "Enviando...";
  try {
    const criterios = {};
    CRITERIOS_EVAL_MAESTRAS.forEach((c) => {
      criterios[c.clave] = respuestasEval[c.clave];
    });
    await llamarWorker({
      accion: "guardarEvaluacionMaestra",
      alumnaId: alumnaSeleccionada.id,
      maestraId: maestraEnEvaluacion.id,
      ...credencialesAlumna(),
      criterios,
      general: respuestasEval.general,
      comentario: el("evalComentario").value.trim(),
    });
    maestraEnEvaluacion = null;
    abrirEvalMaestras();
  } catch (e) {
    mostrarError(e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "Enviar evaluación";
  }
}

el("btnEvaluarMaestras").addEventListener("click", abrirEvalMaestras);
el("btnAtrasEvalMaestras").addEventListener("click", () => mostrarPantalla("pantallaPerfil"));
el("btnAtrasEvalForm").addEventListener("click", abrirEvalMaestras);
el("btnEnviarEvaluacion").addEventListener("click", enviarEvaluacionMaestra);

// ==========================================
// ESTADO DEL TRAJE ("👗 Mi traje para el show")
// Seguimiento tipo rastreo de paquete que marca Recepción (Alumnas Show
// → "👗 Estado trajes"). En el perfil, el botón "👗 Estado de trajes"
// abre una pantalla con una tarjeta por cada baile ACTIVO de la alumna;
// si Recepción tiene el interruptor apagado, o la alumna no sale en
// ningún baile, ni el botón se ve. El Worker (trajeShowDeAlumna) decide todo
// eso y solo manda nombre del baile + fechas.
// No se exige orden: si Recepción marcó una etapa más adelante, las de
// antes que no se marcaron se ven en gris claro sin fecha (decisión de
// Ana). "Devuelto" solo aparece si ya se marcó.
// ==========================================

const ETAPAS_TRAJE_PORTAL = [
  { id: "medidas", hecho: "Medidas tomadas", pendiente: "Toma de medidas" },
  { id: "confeccion", hecho: "En confección", pendiente: "En confección" },
  { id: "tallaje", hecho: "Tallaje del traje", pendiente: "Tallaje del traje" },
  { id: "listo", hecho: "Listo para entrega", pendiente: "Listo para entrega" },
  { id: "entregado", hecho: "Entregado", pendiente: "Entrega" },
  { id: "devuelto", hecho: "Devuelto", pendiente: "Devuelto", soloSiMarcado: true },
];
const MESES_CORTOS_TRAJE = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const FORMATO_HORA_GUATEMALA_TRAJE = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Guatemala",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hourCycle: "h23",
});

// "14 oct, 4:30 p.m.", siempre en hora de Guatemala aunque el teléfono
// tenga otra zona horaria. Misma función en recepcion.js.
function fechaHoraTraje(iso) {
  const fecha = new Date(iso);
  if (isNaN(fecha.getTime())) return "";
  const p = {};
  FORMATO_HORA_GUATEMALA_TRAJE.formatToParts(fecha).forEach((x) => (p[x.type] = x.value));
  const hora = Number(p.hour) % 24;
  return `${Number(p.day)} ${MESES_CORTOS_TRAJE[Number(p.month) - 1]}, ${hora % 12 || 12}:${p.minute} ${hora < 12 ? "a.m." : "p.m."}`;
}

// En el perfil solo va el botón "👗 Estado de trajes" (con el número de
// bailes si son varios); las tarjetas se ven en su propia pantalla
// (pedido de Ana, 2026-10-12). Se usan los trajes que se leyeron al
// entrar al perfil de esta alumna.
let trajesShowAlumna = [];

// enVivo: la vuelve a pedir "Trajes en tiempo real" (abajo): no esconde el
// botón mientras pregunta, para que no parpadee.
async function actualizarTrajeShow({ enVivo = false } = {}) {
  const boton = el("btnEstadoTrajes");
  if (!enVivo) {
    boton.hidden = true;
    trajesShowAlumna = [];
    trajesCanal = "";
    trajesVersion = null;
  }
  if (!alumnaSeleccionada) return;
  const alumnaDeEstaConsulta = alumnaSeleccionada.id;
  // Otra hermana: sus fotos no sirven.
  if (fotosTrajeDeAlumna !== alumnaDeEstaConsulta) {
    fotosTrajeCache.forEach((p) => p.then((u) => URL.revokeObjectURL(u), () => {}));
    fotosTrajeCache.clear();
    fotosTrajeDeAlumna = alumnaDeEstaConsulta;
  }
  try {
    const datos = await llamarWorker({
      accion: "trajeShowDeAlumna",
      alumnaId: alumnaDeEstaConsulta,
      ...credencialesAlumna(),
    });
    // Si mientras tanto cambió de hermana, esta respuesta ya no aplica.
    if (!alumnaSeleccionada || alumnaSeleccionada.id !== alumnaDeEstaConsulta) return;
    trajesShowAlumna = datos.activo ? datos.trajes || [] : [];
    trajesCanal = datos.canal || "";
    trajesVersion = datos.versionTrajes === undefined ? null : datos.versionTrajes;
    boton.textContent = "👗 Estado de trajes" + (trajesShowAlumna.length > 1 ? ` (${trajesShowAlumna.length})` : "");
    boton.hidden = !trajesShowAlumna.length;
  } catch (e) {
    // Es un extra del perfil: si falla, simplemente no se muestra (en vivo,
    // se queda como estaba y se reintenta en 10 s).
    if (!enVivo) boton.hidden = true;
  }
}

function pintarEstadoTrajes() {
  const cont = el("listaEstadoTrajes");
  cont.innerHTML = "";
  trajesShowAlumna.forEach((t, i) => cont.appendChild(tarjetaTrajeShow(t, i)));
}

function abrirEstadoTrajes() {
  pintarEstadoTrajes();
  mostrarPantalla("pantallaEstadoTrajes");
  window.scrollTo({ top: 0 });
  revisarTrajesPortal();
}

// ---------- Trajes en tiempo real (2026-11-17) ----------
// Mientras el perfil o "Estado de trajes" están abiertos y la pestaña a la
// vista, cada 10 s se pregunta al Worker por el número de trajes de ESTA
// alumna (/trajes-version con el canal firmado que dio trajeShowDeAlumna; no
// lee Airtable ni manda la clave). Si cambió (una etapa, la entrega, una
// foto, el interruptor del portal…), se vuelven a pedir sus trajes y se
// repintan, sin recargar la página. Con una foto ampliada abierta, espera a
// que la cierren. Solo trajes: lo demás del portal no cambia.
const SEGUNDOS_REVISAR_TRAJES = 10;
let trajesCanal = "";
let trajesVersion = null;
let revisandoTrajesPortal = false;
let trajesRepintarPendiente = false;

const pantallaAbierta = (id) => Boolean(el(id)) && !el(id).hidden;
const visorTrajeAbierto = () => pantallaAbierta("visorFotoTraje");

function repintarEstadoTrajesEnVivo() {
  if (!pantallaAbierta("pantallaEstadoTrajes")) return;
  if (visorTrajeAbierto()) {
    trajesRepintarPendiente = true;
    return;
  }
  trajesRepintarPendiente = false;
  // Ya no tiene trajes (p. ej. apagaron el interruptor): de vuelta al perfil.
  if (!trajesShowAlumna.length) return mostrarPantalla("pantallaPerfil");
  const y = window.scrollY;
  pintarEstadoTrajes();
  window.scrollTo(0, y);
}

async function revisarTrajesPortal() {
  if (document.visibilityState !== "visible" || !trajesCanal || revisandoTrajesPortal) return;
  if (!pantallaAbierta("pantallaPerfil") && !pantallaAbierta("pantallaEstadoTrajes")) return;
  revisandoTrajesPortal = true;
  const canal = trajesCanal;
  try {
    const resp = await fetch(`${WORKER_URL}/trajes-version?c=${encodeURIComponent(canal)}`, { cache: "no-store" });
    if (!resp.ok) return;
    const { v } = await resp.json();
    if (v === undefined || v === trajesVersion) return;
    // Un momento al azar, para que muchas familias no pidan todo a la vez.
    await new Promise((listo) => setTimeout(listo, Math.random() * 3000));
    if (canal !== trajesCanal) return; // cambió de hermana mientras tanto
    await actualizarTrajeShow({ enVivo: true });
    if (canal === trajesCanal) repintarEstadoTrajesEnVivo();
  } catch (e) {
    // Sin señal: se vuelve a intentar en 10 s.
  } finally {
    revisandoTrajesPortal = false;
  }
}

setInterval(revisarTrajesPortal, SEGUNDOS_REVISAR_TRAJES * 1000);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") revisarTrajesPortal();
});

el("btnEstadoTrajes").addEventListener("click", abrirEstadoTrajes);

// ==========================================
// FOTO DEL SHOW ("📸 Foto del show")
// Cada familia ve y descarga la foto de su hija y la grupal de sus bailes; el
// Worker revisa la clave en cada pedido y la JPG no tiene dirección pública.
// ==========================================
let fotoShowDatos = null;
let fotoShowUrls = [];

async function actualizarFotoShow() {
  const boton = el("btnFotoShow");
  fotoShowDatos = null;
  if (!boton) return;
  boton.hidden = true;
  if (!alumnaSeleccionada) return;
  const alumnaDeEstaConsulta = alumnaSeleccionada.id;
  try {
    const datos = await llamarWorker({ accion: "fotosShowDeAlumna", alumnaId: alumnaDeEstaConsulta, ...credencialesAlumna() });
    if (!alumnaSeleccionada || alumnaSeleccionada.id !== alumnaDeEstaConsulta) return;
    fotoShowDatos = datos.activo && datos.enShow ? datos : null;
    boton.hidden = !fotoShowDatos;
  } catch (e) {
    // Es un extra del perfil: si falla, simplemente no se muestra.
    boton.hidden = true;
  }
}

async function pedirFotoShow(que, baile) {
  const resp = await fetch(WORKER_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accion: "fotoShowFamilia", alumnaId: alumnaSeleccionada.id, ...credencialesAlumna(), que, baile }),
  });
  if (!resp.ok) throw new Error("No se pudo cargar la foto. Intenta de nuevo.");
  return resp.blob();
}

function nombreArchivoShow(texto) {
  const limpio = String(texto).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `dance-rollercoaster-${limpio || "foto"}.jpg`;
}

function bajarArchivoShow(blob, nombre) {
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombre;
  enlace.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// En iPhone y iPad descargar deja la foto en Archivos, no en Fotos. El iPad
// nuevo dice ser una Mac: se reconoce porque tiene pantalla táctil.
const ES_IOS_SHOW = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

// Último recurso en iPhone: la foto grande, para mantenerla presionada.
function mostrarFotoParaGuardar(blob) {
  const url = URL.createObjectURL(blob);
  const capa = document.createElement("div");
  Object.assign(capa.style, { position: "fixed", inset: "0", zIndex: "400", background: "#1a0f24", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "14px", padding: "20px" });
  const img = document.createElement("img");
  img.src = url;
  img.alt = "Foto del show";
  Object.assign(img.style, { maxWidth: "100%", maxHeight: "72vh", borderRadius: "12px", webkitTouchCallout: "default" });
  const texto = document.createElement("p");
  texto.textContent = "Mantén presionada la foto y toca “Agregar a Fotos”";
  Object.assign(texto.style, { margin: "0", color: "#fff", fontWeight: "600", textAlign: "center" });
  const cerrar = document.createElement("button");
  cerrar.type = "button";
  cerrar.className = "btn-secundario-foto";
  cerrar.textContent = "Cerrar";
  cerrar.style.maxWidth = "220px";
  cerrar.addEventListener("click", () => {
    capa.remove();
    URL.revokeObjectURL(url);
  });
  capa.append(img, texto, cerrar);
  document.body.appendChild(capa);
}

// En iPhone y Android el menú de compartir tiene "Guardar imagen". El permiso
// de abrirlo dura poco tras el toque y bajar la foto puede gastarlo: en ese caso
// la foto ya está lista y basta otro toque.
async function guardarImagenShow(blob, nombre, boton, textoBoton) {
  const archivo = new File([blob], nombre, { type: "image/jpeg" });
  if (navigator.canShare && navigator.canShare({ files: [archivo] })) {
    try {
      await navigator.share({ files: [archivo], title: "The Dance Rollercoaster" });
      return;
    } catch (e) {
      if (e.name === "AbortError") return;
      if (e.name === "NotAllowedError") {
        boton.textContent = "📲 Toca para guardar";
        boton.alTocarOtraVez = () => {
          boton.textContent = textoBoton;
          return guardarImagenShow(blob, nombre, boton, textoBoton);
        };
        return;
      }
    }
  }
  if (ES_IOS_SHOW) mostrarFotoParaGuardar(blob);
  else bajarArchivoShow(blob, nombre);
}

// Para que Recepción sepa quién ya tiene su foto. Sin esperar respuesta y sin
// mostrar errores: si no se registra, la descarga sale igual. keepalive para
// que llegue aunque el menú de compartir mande la página a segundo plano.
function avisarDescargaFotoShow(baile, conMarco) {
  try {
    fetch(WORKER_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accion: "fotoShowDescargaRegistrar", alumnaId: alumnaSeleccionada.id, ...credencialesAlumna(), baile, conMarco }),
      keepalive: true,
    }).catch(() => {});
  } catch (e) {
    // nada: es solo un conteo
  }
}

// "Con marco": los mismos diseños y el mismo editor que "Foto con marco" del
// mapa (show/marcos.js), así los dos quedan siempre iguales. Se carga solo al
// tocar el botón: el resto del portal no lo necesita.
const VERSION_MARCOS_SHOW = "marcos-compartidos-v1";
let marcosShowCargando = null;
function cargarMarcosShow() {
  if (window.MarcoShow) return Promise.resolve(window.MarcoShow);
  if (!marcosShowCargando) {
    marcosShowCargando = new Promise((listo, falla) => {
      const script = document.createElement("script");
      script.src = `../show/marcos.js?v=${VERSION_MARCOS_SHOW}`;
      script.onload = () => (window.MarcoShow ? listo(window.MarcoShow) : falla(new Error("sin marcos")));
      script.onerror = () => {
        script.remove();
        marcosShowCargando = null;
        falla(new Error("No se pudo cargar el marco. Revisa tu internet e intenta de nuevo."));
      };
      document.head.appendChild(script);
    });
  }
  return marcosShowCargando;
}

let editorMarcoShow = null;
function armarEditorMarcoShow(MarcoShow) {
  if (editorMarcoShow) return editorMarcoShow;
  const capa = document.createElement("div");
  capa.className = "marco-show-capa";
  capa.hidden = true;
  capa.setAttribute("role", "dialog");
  capa.setAttribute("aria-modal", "true");
  capa.setAttribute("aria-label", "Foto con el marco del show");
  capa.innerHTML = `
    <div class="marco-show-caja">
      <h2>🎢 Foto con marco</h2>
      <div class="marco-show-formatos" role="group" aria-label="Formato">
        <button type="button" class="activo" data-formato="historia">📱 Historia</button>
        <button type="button" data-formato="publicacion">🖼️ Publicación</button>
      </div>
      <div class="marco-show-visor">
        <button type="button" class="marco-show-flecha anterior" aria-label="Diseño anterior">‹</button>
        <canvas class="marco-show-lienzo" aria-label="La foto con el marco: arrástrala para acomodarla"></canvas>
        <button type="button" class="marco-show-flecha siguiente" aria-label="Diseño siguiente">›</button>
      </div>
      <p class="marco-show-nombre"></p>
      <div class="marco-show-miniaturas"></div>
      <label class="marco-show-zoom"><span aria-hidden="true">🔍</span><input type="range" min="1" max="4" step="0.01" value="1" aria-label="Acercar o alejar la foto"></label>
      <p class="marco-show-ayuda">Arrastra la foto para acomodarla. Pellizca o usa la barra para acercarla o alejarla.</p>
      <p class="marco-show-ayuda marco-show-ios" hidden>En el menú que se abre, toca “Guardar imagen” y queda en Fotos.</p>
      <div class="marco-show-acciones">
        <button type="button" class="btn-grande btn-siguiente marco-show-guardar"></button>
        <button type="button" class="btn-secundario-foto marco-show-cerrar">Cerrar</button>
      </div>
    </div>`;
  document.body.appendChild(capa);
  const q = (sel) => capa.querySelector(sel);
  const editor = MarcoShow.crearEditor({
    lienzo: q(".marco-show-lienzo"),
    miniaturas: q(".marco-show-miniaturas"),
    nombre: q(".marco-show-nombre"),
    zoom: q(".marco-show-zoom input"),
    anterior: q(".marco-show-flecha.anterior"),
    siguiente: q(".marco-show-flecha.siguiente"),
    formatos: capa.querySelectorAll("[data-formato]"),
  });
  const textoGuardar = ES_IOS_SHOW ? "🖼️ Guardar en Fotos" : "⬇️ Descargar";
  const guardar = q(".marco-show-guardar");
  guardar.textContent = textoGuardar;
  q(".marco-show-ios").hidden = !ES_IOS_SHOW;
  const cerrar = () => {
    capa.hidden = true;
    document.body.classList.remove("marco-show-abierto");
  };
  q(".marco-show-cerrar").addEventListener("click", cerrar);
  guardar.addEventListener("click", async () => {
    if (guardar.alTocarOtraVez) {
      const accion = guardar.alTocarOtraVez;
      guardar.alTocarOtraVez = null;
      return accion();
    }
    guardar.disabled = true;
    try {
      const blob = await editor.blob();
      avisarDescargaFotoShow(capa.baile, true);
      await guardarImagenShow(blob, capa.nombreArchivo, guardar, textoGuardar);
    } finally {
      guardar.disabled = false;
    }
  });
  editorMarcoShow = {
    async abrir(blob, nombreArchivo, baile) {
      const completa = baile !== undefined;
      const url = URL.createObjectURL(blob);
      try {
        await editor.abrir(await imagenDesdeRuta(url), { completa });
      } finally {
        URL.revokeObjectURL(url);
      }
      capa.baile = baile;
      capa.nombreArchivo = nombreArchivo.replace(/\.jpg$/, "-marco.jpg");
      guardar.textContent = textoGuardar;
      guardar.alTocarOtraVez = null;
      capa.hidden = false;
      document.body.classList.add("marco-show-abierto");
      capa.scrollTop = 0;
    },
  };
  return editorMarcoShow;
}

function imagenDesdeRuta(ruta) {
  return new Promise((listo, falla) => {
    const img = new Image();
    img.onload = () => listo(img);
    img.onerror = falla;
    img.src = ruta;
  });
}

function botonDescargaShow(texto, baile, nombre, conMarco) {
  const boton = document.createElement("button");
  boton.type = "button";
  boton.className = "btn-secundario-foto";
  boton.textContent = texto;
  boton.addEventListener("click", async () => {
    if (boton.alTocarOtraVez) {
      const accion = boton.alTocarOtraVez;
      boton.alTocarOtraVez = null;
      return accion();
    }
    el("mensajeFotoShow").textContent = "";
    boton.disabled = true;
    boton.textContent = "Preparando...";
    try {
      if (conMarco) {
        // La JPG grande, no la mini: el marco sale a 1080 de ancho.
        const [MarcoShow, blob] = await Promise.all([cargarMarcosShow(), pedirFotoShow("descarga", baile)]);
        boton.textContent = texto;
        // Las grupales arrancan enteras, para que no quede nadie afuera.
        await armarEditorMarcoShow(MarcoShow).abrir(blob, nombre, baile);
        return;
      }
      const blob = await pedirFotoShow("descarga", baile);
      boton.textContent = texto;
      avisarDescargaFotoShow(baile, false);
      await guardarImagenShow(blob, nombre, boton, texto);
    } catch (e) {
      boton.textContent = texto;
      el("mensajeFotoShow").textContent = e.message;
    } finally {
      boton.disabled = false;
    }
  });
  return boton;
}

function tarjetaFotoShow(titulo, baile, nombreArchivo) {
  const tarjeta = document.createElement("div");
  tarjeta.className = "tarjeta-foto-show";
  if (titulo) {
    const t = document.createElement("p");
    t.className = "tarjeta-foto-titulo";
    t.textContent = titulo;
    tarjeta.appendChild(t);
  }
  const img = document.createElement("img");
  img.alt = titulo || "Foto del show";
  tarjeta.appendChild(img);
  pedirFotoShow("mini", baile)
    .then((blob) => {
      const url = URL.createObjectURL(blob);
      fotoShowUrls.push(url);
      img.src = url;
    })
    .catch(() => img.remove());
  const acciones = document.createElement("div");
  acciones.className = "acciones-foto-show";
  acciones.append(
    botonDescargaShow(ES_IOS_SHOW ? "🖼️ Guardar en Fotos" : "⬇️ Descargar", baile, nombreArchivo, false),
    botonDescargaShow(ES_IOS_SHOW ? "🎢 Guardar en Fotos con marco" : "🎢 Descargar con marco del show", baile, nombreArchivo, true)
  );
  tarjeta.appendChild(acciones);
  return tarjeta;
}

function abrirFotoShow() {
  const cont = el("contenidoFotoShow");
  const d = fotoShowDatos;
  if (!d) return;
  fotoShowUrls.forEach((u) => URL.revokeObjectURL(u));
  fotoShowUrls = [];
  cont.innerHTML = "";
  el("mensajeFotoShow").textContent = "";
  const nombre = alumnaSeleccionada.nombre;
  if (d.tieneFoto) {
    cont.appendChild(tarjetaFotoShow("", undefined, nombreArchivoShow(nombre)));
  } else {
    const aviso = document.createElement("p");
    aviso.className = "lista-alumnas-aviso";
    aviso.textContent = "Todavía no tenemos la foto para el show.";
    cont.appendChild(aviso);
  }
  d.bailes.forEach((b, i) => {
    if (b.tieneFoto) cont.appendChild(tarjetaFotoShow(b.nombre, i, nombreArchivoShow(b.nombre)));
  });
  mostrarPantalla("pantallaFotoShow");
  window.scrollTo({ top: 0 });
}

el("btnFotoShow")?.addEventListener("click", abrirFotoShow);
el("btnAtrasFotoShow")?.addEventListener("click", () => mostrarPantalla("pantallaPerfil"));
el("btnAtrasEstadoTrajes").addEventListener("click", () => mostrarPantalla("pantallaPerfil"));

// ---------- Fotos del traje y de la entrega (2026-11-16) ----------
// Las sube Recepción (del traje) o el biométrico al entregar (de la entrega).
// Solo salen aquí, con la clave de la familia: se piden por posición
// (traje N, foto M), nunca por un link público. Tocar una la amplía.
// Se guardan por baile + huella de sus fotos (la manda el Worker): al
// repintar en vivo no se vuelven a bajar, y si una foto del traje cambia, la
// huella cambia y se piden de nuevo (las posiciones pueden haberse movido).
const fotosTrajeCache = new Map(); // llave → Promise<objectURL>
let fotosTrajeDeAlumna = "";

function pedirFotoTraje(traje, tipo, foto, llave) {
  if (fotosTrajeCache.has(llave)) return fotosTrajeCache.get(llave);
  const promesa = fetch(WORKER_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ accion: "fotoTrajeFamilia", alumnaId: alumnaSeleccionada.id, ...credencialesAlumna(), traje, tipo, foto }),
  }).then(async (resp) => {
    if (!resp.ok) throw new Error("No se pudo cargar la foto.");
    return URL.createObjectURL(await resp.blob());
  });
  fotosTrajeCache.set(llave, promesa);
  // Si falla, se vuelve a intentar la próxima vez.
  promesa.catch(() => fotosTrajeCache.delete(llave));
  return promesa;
}

function visorFotoTraje() {
  let visor = el("visorFotoTraje");
  if (visor) return visor;
  visor = document.createElement("div");
  visor.id = "visorFotoTraje";
  visor.className = "visor-foto-traje";
  visor.hidden = true;
  visor.setAttribute("role", "dialog");
  visor.setAttribute("aria-label", "Foto ampliada");
  const cerrar = document.createElement("button");
  cerrar.type = "button";
  cerrar.className = "visor-foto-traje-cerrar";
  cerrar.setAttribute("aria-label", "Cerrar");
  cerrar.textContent = "✕";
  const img = document.createElement("img");
  visor.append(cerrar, img);
  const ocultar = () => {
    if (visor.hidden) return;
    visor.hidden = true;
    // Llegaron cambios mientras estaba abierta: ahora sí se repinta.
    if (trajesRepintarPendiente) repintarEstadoTrajesEnVivo();
  };
  cerrar.addEventListener("click", ocultar);
  visor.addEventListener("click", (e) => e.target === visor && ocultar());
  document.addEventListener("keydown", (e) => e.key === "Escape" && ocultar());
  document.body.appendChild(visor);
  return visor;
}

function galeriaFotosTraje(titulo, cantidad, indiceTraje, tipo, baile, huella = "") {
  const caja = document.createElement("div");
  caja.className = "traje-fotos";
  const t = document.createElement("p");
  t.className = "traje-fotos-titulo";
  t.textContent = titulo;
  const rejilla = document.createElement("div");
  rejilla.className = "traje-fotos-rejilla";
  for (let i = 0; i < cantidad; i++) {
    const boton = document.createElement("button");
    boton.type = "button";
    boton.className = "traje-foto";
    const alt = `${titulo.replace(/^\S+\s/, "")} de ${baile}, foto ${i + 1}`;
    boton.setAttribute("aria-label", "Ampliar: " + alt);
    const img = document.createElement("img");
    img.alt = alt;
    img.loading = "lazy";
    boton.appendChild(img);
    pedirFotoTraje(indiceTraje, tipo, i, `${baile}|${huella}|${tipo}|${i}`)
      .then((url) => {
        img.src = url;
        boton.addEventListener("click", () => {
          const visor = visorFotoTraje();
          visor.querySelector("img").src = url;
          visor.querySelector("img").alt = alt;
          visor.hidden = false;
        });
      })
      .catch(() => boton.classList.add("traje-foto-error"));
    rejilla.appendChild(boton);
  }
  caja.append(t, rejilla);
  return caja;
}

function tarjetaTrajeShow(traje, indice) {
  const etapas = traje.etapas || {};
  const visibles = ETAPAS_TRAJE_PORTAL.filter((et) => !et.soloSiMarcado || etapas[et.id]);
  let ultimaMarcada = -1;
  visibles.forEach((et, i) => {
    if (etapas[et.id]) ultimaMarcada = i;
  });

  const tarjeta = document.createElement("section");
  tarjeta.className = "traje-show";
  const titulo = document.createElement("p");
  titulo.className = "traje-show-titulo";
  titulo.textContent = "👗 Mi traje para el show";
  const baile = document.createElement("p");
  baile.className = "traje-show-baile";
  baile.textContent = traje.baile;
  tarjeta.append(titulo, baile);

  const linea = document.createElement("ol");
  linea.className = "traje-linea";
  let yaHayActual = false;
  visibles.forEach((et, i) => {
    const fecha = etapas[et.id];
    let estado;
    if (fecha) estado = "hecho";
    else if (i < ultimaMarcada) estado = "saltado";
    else if (!yaHayActual) {
      estado = "actual";
      yaHayActual = true;
    } else estado = "pendiente";

    const paso = document.createElement("li");
    paso.className = "traje-paso traje-paso-" + estado;
    if (estado === "actual") paso.setAttribute("aria-current", "step");
    const punto = document.createElement("span");
    punto.className = "traje-punto";
    punto.setAttribute("aria-hidden", "true");
    punto.textContent = estado === "hecho" ? "✓" : "";
    const texto = document.createElement("div");
    texto.className = "traje-paso-texto";
    const nombre = document.createElement("span");
    nombre.className = "traje-paso-nombre";
    nombre.textContent = fecha ? et.hecho : et.pendiente;
    texto.appendChild(nombre);
    if (estado === "hecho" || estado === "actual") {
      const detalle = document.createElement("span");
      detalle.className = "traje-paso-fecha";
      detalle.textContent = estado === "hecho" ? fechaHoraTraje(fecha) : "Siguiente paso";
      texto.appendChild(detalle);
    }
    paso.append(punto, texto);
    linea.appendChild(paso);
  });
  tarjeta.appendChild(linea);
  if (etapas.entregado) {
    const listo = document.createElement("p");
    listo.className = "traje-entregado";
    listo.textContent = `✅ Entregado · ${fechaHoraTraje(etapas.entregado)}`;
    tarjeta.appendChild(listo);
  }
  if (traje.fotosEntrega) tarjeta.appendChild(galeriaFotosTraje("📸 Fotos de la entrega", traje.fotosEntrega, indice, "entrega", traje.baile, traje.huellaFotos));
  if (traje.fotosTraje) tarjeta.appendChild(galeriaFotosTraje("👗 Fotos del traje", traje.fotosTraje, indice, "traje", traje.baile, traje.huellaFotos));
  return tarjeta;
}

// ---------- arranque ----------
iniciar();
