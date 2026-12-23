// ==========================================
// MOVE — RECEPCIÓN: MENSUALIDADES DEL MES (2026-12-22)
// ==========================================
// El Worker arma la lista de un mes (activas con monto y sin registro de ese
// mes) y las crea SOLO cuando Dirección confirma aquí (decisión de Ana: nada
// se crea solo). Usa las funciones de recepcion.js (el, llamarWorker,
// mostrarPantalla, PANTALLAS, claveRecepcion, claveDireccion,
// guardarClaveDireccion), por eso se carga después. Todo se pinta con
// textContent; sin alert/confirm (la confirmación va en la misma pantalla).
(function () {
  "use strict";
  const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
  const $ = (id) => document.getElementById(id);
  if (!$("pantallaMensualidades")) return;
  PANTALLAS.push("pantallaMensualidades");

  let datos = null; // respuesta de recepcionMensualidadesPrevia
  let confirmando = false;
  let ocupado = false;

  const n = (tag, clase, texto) => {
    const x = document.createElement(tag);
    if (clase) x.className = clase;
    if (texto !== undefined && texto !== null && texto !== "") x.textContent = texto;
    return x;
  };
  const boton = (texto, clase, alTocar) => {
    const b = n("button", clase || "btn-secundario btn-chico", texto);
    b.type = "button";
    b.addEventListener("click", alTocar);
    return b;
  };
  const FECHA = new Intl.DateTimeFormat("es-GT", { timeZone: "America/Guatemala", weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "numeric", minute: "2-digit" });
  const fecha = (iso) => {
    try {
      return FECHA.format(new Date(iso));
    } catch (e) {
      return iso || "";
    }
  };
  const quetzales = (v) => "Q" + Number(v || 0).toLocaleString("es-GT");

  function mensaje(texto, tipo) {
    const m = $("mensajeMensualidades");
    m.textContent = texto || "";
    m.className = "mensaje-form" + (tipo ? ` mensaje-form-${tipo}` : "");
  }

  // Mes y año: por defecto, el mes siguiente de Guatemala.
  const sel = $("mensMes");
  MESES.forEach((nombre, i) => {
    const o = n("option", "", nombre);
    o.value = String(i + 1);
    sel.appendChild(o);
  });
  function ponerMesSiguiente() {
    const partes = new Intl.DateTimeFormat("en-US", { timeZone: "America/Guatemala", year: "numeric", month: "numeric" }).formatToParts(new Date());
    let mes = Number(partes.find((p) => p.type === "month").value) + 1;
    let anio = Number(partes.find((p) => p.type === "year").value);
    if (mes === 13) {
      mes = 1;
      anio++;
    }
    sel.value = String(mes);
    $("mensAnio").value = String(anio);
  }

  async function cargar() {
    confirmando = false;
    mensaje("Cargando la lista...");
    $("mensContenido").replaceChildren(n("p", "lista-vacia", "Cargando..."));
    try {
      datos = await llamarWorker({ accion: "recepcionMensualidadesPrevia", clave: claveRecepcion, mes: Number(sel.value), anio: Number($("mensAnio").value) });
      mensaje("");
      pintar();
    } catch (e) {
      mensaje(e.message, "error");
      $("mensContenido").replaceChildren();
    }
  }

  function grupo(titulo, items, pintarItem, abierto) {
    const d = n("details", "mens-grupo");
    if (abierto) d.open = true;
    d.appendChild(n("summary", "", `${titulo} (${items.length})`));
    if (!items.length) d.appendChild(n("p", "lista-vacia", "Ninguna."));
    const ul = n("ul", "mens-lista");
    items.forEach((x) => ul.appendChild(pintarItem(x)));
    d.appendChild(ul);
    return d;
  }

  function pintar() {
    const cont = $("mensContenido");
    cont.replaceChildren();
    if (!datos) return;
    const titulo = `${datos.mesNombre} ${datos.anio}`;
    if (datos.sinCobro) {
      cont.appendChild(n("p", "ad-estado ad-estado-no", `🚫 ${titulo}: ${datos.textoSinCobro} No se crean mensualidades de este mes.`));
    } else {
      const resumen = n("div", "ad-caja");
      resumen.appendChild(n("p", "subtitulo", `📋 ${titulo}`));
      resumen.appendChild(n("p", "", `✅ Por crear: ${datos.crear.length} · ⏭️ Ya tienen registro: ${datos.yaTienen.length} · ⚠️ Sin monto: ${datos.sinMonto.length} · 🚫 Inactivas: ${datos.inactivas}`));
      resumen.appendChild(
        n(
          "p",
          datos.moraDesdeSiSeCreaAhora ? "ad-estado ad-estado-no" : "pista-campo",
          datos.moraDesdeSiSeCreaAhora
            ? `⏰ Se estaría cargando tarde: la mora de estas mensualidades empezaría el ${fecha(datos.moraDesdeSiSeCreaAhora)} (15 días después de hoy), no el día 16.`
            : "La mora de estas mensualidades empieza el día 16 a las 6:00 a.m., como siempre."
        )
      );
      if (datos.crear.length) resumen.appendChild(cajaCrear(titulo));
      cont.appendChild(resumen);
      cont.appendChild(grupo("✅ Se van a crear", datos.crear, (x) => n("li", "", `${x.nombre} — ${quetzales(x.mensualidad)}`), true));
      cont.appendChild(grupo("⚠️ Activas sin monto de mensualidad (no se crean: revísalas en su ficha)", datos.sinMonto, (x) => n("li", "", x.nombre), datos.sinMonto.length > 0));
      cont.appendChild(grupo("⏭️ Ya tienen registro de este mes (no se tocan)", datos.yaTienen, (x) => n("li", "", `${x.nombre} — ${x.estado}${x.activa ? "" : " (inactiva)"}`), false));
      if (datos.sinAlumna && datos.sinAlumna.length) {
        cont.appendChild(grupo("❓ Registros de este mes sin alumna (revisar en Airtable)", datos.sinAlumna, (x) => n("li", "", `${x.pagoId} — ${x.estado}`), false));
      }
    }
    cont.appendChild(cajaMesesSin());
    cont.appendChild(cajaCargas());
  }

  function cajaCrear(titulo) {
    const caja = n("div", "mens-crear");
    if (!confirmando) {
      caja.appendChild(boton(`Crear ${datos.crear.length} mensualidades de ${titulo}`, "btn-grande btn-siguiente", () => {
        confirmando = true;
        pintar();
      }));
      return caja;
    }
    caja.appendChild(n("p", "ad-estado ad-estado-no", `¿Crear ${datos.crear.length} mensualidades PENDIENTES de ${titulo} en Airtable? Las que ya tienen registro no se tocan.`));
    caja.appendChild(n("p", "etiqueta-campo", "Clave de Dirección"));
    const clave = n("input", "input-texto");
    clave.type = "password";
    clave.autocomplete = "off";
    clave.value = typeof claveDireccion === "string" ? claveDireccion : "";
    caja.appendChild(clave);
    caja.appendChild(n("p", "etiqueta-campo", "Tu nombre (queda en el historial de la carga)"));
    const quien = n("input", "input-texto");
    quien.maxLength = 60;
    try {
      quien.value = sessionStorage.getItem("mensQuien") || "";
    } catch (e) {}
    caja.appendChild(quien);
    const fila = n("div", "mens-botones");
    const si = boton("Sí, crear", "btn-grande btn-siguiente", async () => {
      if (ocupado) return;
      if (!clave.value.trim()) return mensaje("Escribe la Clave de Dirección.", "error");
      if (!quien.value.trim()) return mensaje("Escribe tu nombre.", "error");
      ocupado = true;
      si.disabled = true;
      mensaje("Creando... no cierres esta pantalla.");
      try {
        sessionStorage.setItem("mensQuien", quien.value.trim());
      } catch (e) {}
      try {
        const r = await llamarWorker({
          accion: "recepcionMensualidadesCrear",
          clave: claveRecepcion,
          claveDireccion: clave.value.trim(),
          quien: quien.value.trim(),
          mes: datos.mes,
          anio: datos.anio,
          huella: datos.huella,
        });
        if (typeof guardarClaveDireccion === "function") guardarClaveDireccion(clave.value.trim());
        confirmando = false;
        await cargar();
        mensaje(`✅ Se crearon ${r.creadas} mensualidades de ${titulo}.${r.moraDesde ? ` Mora desde el ${fecha(r.moraDesde)}.` : ""}`, "ok");
      } catch (e) {
        const d = e.datos || {};
        if (d.cambio) {
          datos = { ...datos, ...d };
          confirmando = false;
          pintar();
          mensaje(e.message, "error");
        } else {
          mensaje(e.message, "error");
          si.disabled = false;
        }
      } finally {
        ocupado = false;
      }
    });
    fila.appendChild(si);
    fila.appendChild(boton("Cancelar", "btn-secundario", () => {
      confirmando = false;
      pintar();
    }));
    caja.appendChild(fila);
    return caja;
  }

  function cajaMesesSin() {
    const caja = n("div", "ad-caja");
    caja.appendChild(n("p", "subtitulo", "🚫 Meses que no se cobran"));
    caja.appendChild(n("p", "pista-campo", "En estos meses no se prepara lista ni se avisa, y el portal dice que no hay mensualidad. Cambiarlos pide la Clave de Dirección."));
    const marcados = new Set(datos.mesesSinMensualidad || []);
    const cuadro = n("div", "mens-meses");
    const casillas = MESES.map((nombre) => {
      const l = n("label", "mens-mes");
      const c = n("input");
      c.type = "checkbox";
      c.checked = marcados.has(nombre);
      c.value = nombre;
      l.append(c, n("span", "", nombre));
      cuadro.appendChild(l);
      return c;
    });
    caja.appendChild(cuadro);
    const clave = n("input", "input-texto");
    clave.type = "password";
    clave.placeholder = "Clave de Dirección";
    clave.autocomplete = "off";
    caja.appendChild(clave);
    caja.appendChild(boton("Guardar meses", "btn-secundario btn-chico", async () => {
      try {
        const r = await llamarWorker({
          accion: "recepcionMensualidadesConfig",
          clave: claveRecepcion,
          claveDireccion: clave.value.trim() || (typeof claveDireccion === "string" ? claveDireccion : ""),
          mesesSinMensualidad: casillas.filter((c) => c.checked).map((c) => c.value),
        });
        datos.mesesSinMensualidad = r.mesesSinMensualidad;
        await cargar();
        mensaje("✅ Meses guardados.", "ok");
      } catch (e) {
        mensaje(e.message, "error");
      }
    }));
    return caja;
  }

  function cajaCargas() {
    const caja = n("div", "ad-caja");
    caja.appendChild(n("p", "subtitulo", "🕓 Cargas de este mes"));
    const cargas = datos.cargas || [];
    if (!cargas.length) caja.appendChild(n("p", "lista-vacia", "Todavía no se ha hecho ninguna carga de este mes desde aquí."));
    cargas.forEach((c) => caja.appendChild(n("p", "", `${fecha(c.fecha)} — ${c.quien}: ${c.creadas} creadas${c.moraDesde ? ` (mora desde ${fecha(c.moraDesde)})` : ""}${c.error ? ` ⚠️ ${c.error}` : ""}`)));
    return caja;
  }

  $("btnMenuMensualidades").addEventListener("click", () => {
    mostrarPantalla("pantallaMensualidades");
    ponerMesSiguiente();
    cargar();
  });
  $("btnVolverMensualidades").addEventListener("click", () => mostrarPantalla("pantallaMenu"));
  $("btnMensVer").addEventListener("click", cargar);
})();
