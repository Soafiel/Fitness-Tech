export function allowed(option: "settings" | "offline") {
    try {
        return localStorage.getItem("journal-" + option) === "yes";
    } catch {
        return false;
    }
}

export function preferences(enabled: boolean) {
    if (enabled) {
        localStorage.setItem("journal-settings", "yes");
        localStorage.setItem("journal-theme", document.documentElement.dataset.theme ?? "day");
        localStorage.setItem("journal-language", document.documentElement.lang);
    } else {
        for (const key of ["journal-settings", "journal-theme", "journal-language"]) {
            localStorage.removeItem(key);
        }
    }
}

export async function offline(enabled: boolean) {
    if (!enabled) localStorage.removeItem("journal-offline");
    if (!("serviceWorker" in navigator) || !("caches" in window) || !import.meta.env.PROD) {
        if (enabled) throw new Error();
        return;
    }
    const registration = await navigator.serviceWorker.register("/sw.js");
    const worker = registration.active ?? (await navigator.serviceWorker.ready).active;
    if (!worker) throw new Error();
    await new Promise<void>((resolve, reject) => {
        const channel = new MessageChannel();
        const timer = setTimeout(() => {
            channel.port1.close();
            reject(new Error());
        }, 30000);
        channel.port1.onmessage = event => {
            clearTimeout(timer);
            channel.port1.close();
            if (event.data === true) resolve();
            else reject(new Error());
        };
        worker.postMessage(enabled ? "enable-offline" : "disable-offline", [channel.port2]);
    });
    if (enabled) localStorage.setItem("journal-offline", "yes");
}
