import { allowed } from "./device";
import { useSyncExternalStore } from "react";
import { english } from "./english";

type Language = "pl" | "en";
const listeners = new Set<() => void>();

export const documentPaths = ["privacy", "terms", "cookies", "contact"] as const;

export function currentDocument() {
    if (typeof location === "undefined") return;
    return documentPaths.find(page => location.pathname.replace(/(?:\/|\.html)$/, "") === "/" + page);
}

function initialLanguage(): Language {
    if (currentDocument()) {
        const requested = new URLSearchParams(location.search).get("lang");
        if (requested === "pl" || requested === "en") return requested;
    }
    try {
        return allowed("settings") && localStorage.getItem("journal-language") === "en" ? "en" : "pl";
    } catch {
        return "pl";
    }
}

let language = initialLanguage();

export function t(text: string) {
    if (language === "pl") return text;
    const key = text.trim();
    return Object.hasOwn(english, key) ? text.replace(key, english[key]) : text;
}

function applyLanguage() {
    if (typeof document === "undefined") return;
    document.documentElement.lang = language;
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

export function useLanguage() {
    return useSyncExternalStore(subscribe, () => language);
}

export function switchLanguage() {
    language = language === "pl" ? "en" : "pl";
    applyLanguage();
    if (currentDocument()) history.replaceState(null, "", location.pathname + "?lang=" + language);
    listeners.forEach(listener => listener());
    try {
        if (allowed("settings")) localStorage.setItem("journal-language", language);
    } catch {
        return;
    }
}

applyLanguage();
