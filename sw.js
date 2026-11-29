/* Service worker de «Parte Genesal»
   - Guarda la app en el móvil para que funcione SIN COBERTURA.
   - Recibe las fichas PDF que se comparten desde WhatsApp (Compartir → Parte). */
const VERSION = "parte-v0.17b";
const APP = ["parte.html", "lector-fichas.js", "manifest.webmanifest", "icono-192.png", "icono-512.png",
  "vendor/pdf.min.js", "vendor/pdf.worker.min.js", "vendor/jspdf.umd.min.js", "vendor/html2canvas.min.js"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(APP)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION && k !== "compartidos").map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;                       // mapas/rutas: directo a internet
  // ficha compartida desde WhatsApp → se guarda y se abre la app
  if (e.request.method === "POST" && url.pathname.endsWith("/recibir")) { e.respondWith(recibir(e.request)); return; }
  if (e.request.method !== "GET" || url.pathname.includes("/api/") || url.pathname.endsWith("dias.json")) return; // carpetas del PC y días de Sandra: nunca en caché
  // abrir la app (la portada, parte.html o cualquier página): siempre parte.html guardada, con o sin cobertura
  if (e.request.mode === "navigate" && /\/(index\.html|parte\.html)?$/.test(url.pathname)) {
    e.respondWith(caches.open(VERSION).then(async c => {
      const guardado = await c.match("parte.html");
      const red = fetch("parte.html", { cache: "no-cache" }).then(r => { if (r.ok && !r.redirected) c.put("parte.html", r.clone()); return r; }).catch(() => null);
      if (guardado) return guardado;
      const r = await red;
      return (r && r.ok) ? new Response(await r.blob(), { headers: { "Content-Type": "text/html; charset=utf-8" } }) : fetch(e.request);
    }));
    return;
  }
  // el resto (librerías, iconos…): de lo guardado y se actualiza por detrás
  e.respondWith(caches.open(VERSION).then(async c => {
    const guardado = await c.match(e.request, { ignoreSearch: true });
    const red = fetch(e.request).then(r => { if (r.ok && !r.redirected) c.put(e.request, r.clone()); return r; }).catch(() => null);
    return guardado || (await red) || fetch(e.request);
  }));
});

async function recibir(req) {
  try {
    const datos = await req.formData();
    const c = await caches.open("compartidos");
    let i = 0;
    for (const f of datos.getAll("ficha")) {
      if (!f || typeof f === "string") continue;
      await c.put(new Request(`compartido/${Date.now()}_${i++}`),
        new Response(f, { headers: { "Content-Type": "application/pdf", "X-Nombre": encodeURIComponent(f.name || "ficha.pdf") } }));
    }
  } catch (err) { /* si falla, la app se abre igual */ }
  return Response.redirect("parte.html?compartido=1", 303);
}
