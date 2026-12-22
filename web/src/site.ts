import { useEffect, useSyncExternalStore } from "react";
import { useLanguage } from "./i18n";
import pages from "./site.json";

const analyticsKey = "journal-analytics";
const event = "journal-analytics-change";
const publicPages = new Set(["home", "privacy", "terms", "cookies", "contact"]);
let counted = false;

function choice() {
    try {
        return localStorage.getItem(analyticsKey);
    } catch {
        return null;
    }
}

function listen(update: () => void) {
    window.addEventListener(event, update);
    window.addEventListener("storage", update);
    return () => {
        window.removeEventListener(event, update);
        window.removeEventListener("storage", update);
    };
}

export function useAnalytics() {
    return useSyncExternalStore(listen, choice);
}

export function setAnalytics(enabled: boolean) {
    localStorage.setItem(analyticsKey, enabled ? "yes" : "no");
    window.dispatchEvent(new Event(event));
}

export function usePage(page: keyof typeof pages) {
    const language = useLanguage();
    const analytics = useAnalytics();

    useEffect(() => {
        const [title, description] = pages[page][language];
        document.title = title;
        document.querySelector('meta[name="description"]')?.setAttribute("content", description);
        document.querySelector('meta[name="robots"]')?.setAttribute("content", publicPages.has(page) ? "index,follow" : "noindex,nofollow");
        if (publicPages.has(page)) {
            document.querySelector('meta[property="og:title"]')?.setAttribute("content", title);
            document.querySelector('meta[property="og:description"]')?.setAttribute("content", description);
            document.querySelector('meta[property="og:locale"]')?.setAttribute("content", language === "pl" ? "pl_PL" : "en_US");
        }
    }, [page, language]);

    useEffect(() => {
        if (analytics !== "yes" || counted || !publicPages.has(page) || !navigator.onLine) return;
        const path = page === "home" ? "" : "/" + page;
        const current = location.pathname === "/index.html" ? "" : location.pathname.replace(/(?:\/|\.html)$/, "");
        if (current !== path) return;
        counted = true;
        void fetch("/api/privacy/visit", {
            method: "POST",
            credentials: "omit",
            referrerPolicy: "no-referrer",
            cache: "no-store",
            redirect: "error",
            headers: { "Content-Type": "text/plain", "X-Journal": "1" },
            body: page
        }).catch(() => undefined);
    }, [page, analytics]);
}
