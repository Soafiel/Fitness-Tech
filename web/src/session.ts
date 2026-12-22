import { t } from "./i18n";

const pending = "journal-logout-pending";
const change = "journal-session-change";
let retry: Promise<void> | undefined;
let local = false;
let channel: BroadcastChannel | undefined;

function mark(value: boolean) {
    try {
        if (value) localStorage.setItem(pending, "1");
        else localStorage.removeItem(pending);
        local = false;
    } catch {
        local = value;
    }
}

function waiting() {
    try {
        return local || localStorage.getItem(pending) === "1";
    } catch {
        return local;
    }
}

async function finish() {
    if (!waiting()) return;
    const response = await fetch("/api/auth/logout", {
        method: "POST",
        headers: { "X-Journal": "1", "Content-Type": "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(6000),
        body: "{}"
    });
    if (!response.ok && response.status !== 401) throw new Error();
    mark(false);
}

async function serialized() {
    if (navigator.locks) await navigator.locks.request(pending, finish);
    else await finish();
}

export async function finishLogout() {
    if (!waiting()) return;
    retry ??= serialized().finally(() => { retry = undefined; });
    await retry;
}

export async function logout() {
    mark(true);
    try {
        await finishLogout();
        return "";
    } catch {
        return t("Wylogowano lokalnie. Po odzyskaniu połączenia zakończymy sesję na serwerze.");
    }
}

export function notifySessionChange() {
    if (channel) {
        channel.postMessage("reset");
    } else {
        try {
            localStorage.setItem(change, "reset");
            localStorage.removeItem(change);
        } catch {
            return;
        }
    }
}

export function watchSession(reset: () => void) {
    if ("BroadcastChannel" in window) channel = new BroadcastChannel(change);
    if (channel) channel.onmessage = reset;
    function storage(event: StorageEvent) {
        if (event.key === change && event.newValue === "reset") reset();
    }
    function reconnect() {
        void finishLogout().catch(() => undefined);
    }
    window.addEventListener("online", reconnect);
    window.addEventListener("storage", storage);
    return () => {
        channel?.close();
        channel = undefined;
        window.removeEventListener("online", reconnect);
        window.removeEventListener("storage", storage);
    };
}
