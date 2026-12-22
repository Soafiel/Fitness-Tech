let queue = Promise.resolve();

self.addEventListener("activate", event => {
    event.waitUntil(self.clients.claim());
});

self.addEventListener("message", event => {
    if (!["enable-offline", "disable-offline"].includes(event.data)) return;
    const enable = event.data === "enable-offline";
    const port = event.ports[0];
    queue = queue.then(async () => {
        if (enable && !await caches.has(name)) {
            try {
                await (await caches.open(name)).addAll(files);
            } catch (error) {
                await caches.delete(name);
                throw error;
            }
        }
        const keys = await caches.keys();
        await Promise.all(keys.filter(key => key.startsWith("journal-") && (!enable || key !== name))
            .map(key => caches.delete(key)));
    }).then(() => port?.postMessage(true), () => port?.postMessage(false));
    event.waitUntil(queue);
});

self.addEventListener("fetch", event => {
    const url = new URL(event.request.url);
    const page = url.pathname.replace(/\/$/, "");
    const path = !page ? "/index.html" : ["/privacy", "/terms", "/cookies", "/contact"].includes(page)
        ? page + ".html" : url.pathname;
    if (event.request.method !== "GET" || url.origin !== self.location.origin || !files.includes(path)) return;
    event.respondWith(caches.match(path, { cacheName: name }).then(hit => hit || fetch(event.request)));
});

self.addEventListener("notificationclick", event => {
    if (event.notification.tag !== "fitness-tech-rest") return;
    event.notification.close();
    event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async windows => {
        const client = windows.find(item => {
            const url = new URL(item.url);
            return item.url.startsWith(self.registration.scope) && url.pathname === "/";
        });
        if (!client) return self.clients.openWindow("/");
        client.postMessage("open-training");
        return client.focus();
    }));
});
