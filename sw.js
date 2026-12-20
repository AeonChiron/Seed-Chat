// Seed Chat's service worker. It only helps when the Seed Chat helper isn't running:
// instead of a browser error page, the app window explains what to do. It stores nothing.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(() => new Response(
    `<!DOCTYPE html><meta charset="utf-8"><title>Seed Chat</title><meta name="color-scheme" content="dark">
<body style="margin:0;height:100vh;display:grid;place-items:center;background:#05060a;color:#eceef5;font:17px/1.6 system-ui,sans-serif">
<div style="max-width:30rem;padding:24px;text-align:center"><h1 style="font-weight:600;font-size:24px;margin:0 0 8px">Seed Chat is starting</h1>
<p style="color:#8b91a4;margin:0 0 20px">Its helper isn't running yet. Open Seed Chat from the Start menu, or wait a moment and reload.</p>
<button onclick="location.reload()" style="font:inherit;font-weight:600;height:44px;padding:0 22px;border-radius:999px;border:0;background:#fff;color:#05060a;cursor:pointer">Try again</button></div></body>`,
    { headers: { "Content-Type": "text/html; charset=utf-8" } })));
});
