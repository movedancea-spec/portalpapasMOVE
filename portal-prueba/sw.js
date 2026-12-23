// COPIA DE PRUEBA RETIRADA (paso 1, 2026-12-22): este service worker se
// desinstala solo. En cada teléfono o computadora que abrió la copia:
// - borra lo que la copia guardó para usar sin internet (solo sus cachés,
//   «move-portal-prueba…»; las del portal real no se tocan);
// - se da de baja: con eso el navegador también quita la suscripción a
//   notificaciones de la copia (se acaban los avisos dobles; el Worker borra
//   solo la suscripción vieja de Airtable la próxima vez que falle un envío);
// - recarga la página abierta, que ya muestra «Esta versión de prueba ya terminó».
// Un teléfono que no vuelva a abrir la copia lo recibe la próxima vez que el
// navegador revise si hay versión nueva (al llegarle un aviso, como mucho a
// las 24 horas). Paso 2 (unas dos semanas después): borrar la carpeta.
self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const nombres = await caches.keys();
      await Promise.all(nombres.filter((n) => n.startsWith("move-portal-prueba")).map((n) => caches.delete(n)));
      await self.registration.unregister();
      const ventanas = await self.clients.matchAll({ type: "window" });
      ventanas.forEach((v) => v.navigate(v.url).catch(() => {}));
    })()
  );
});
