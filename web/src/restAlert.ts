import { t } from "./i18n";
import { useEffect, useRef, useState } from "react";

const vibration = [220, 100, 220];

function supported() {
    return window.isSecureContext && "Notification" in window && "serviceWorker" in navigator
        && typeof Notification.requestPermission === "function" && "ServiceWorkerRegistration" in window
        && "showNotification" in ServiceWorkerRegistration.prototype;
}

function play(context: AudioContext) {
    for (const [delay, pitch] of [[0, 660], [0.2, 880]]) {
        const start = context.currentTime + delay;
        const tone = context.createOscillator();
        const volume = context.createGain();
        tone.frequency.value = pitch;
        volume.gain.setValueAtTime(0, start);
        volume.gain.linearRampToValueAtTime(0.13, start + 0.012);
        volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.19);
        tone.connect(volume).connect(context.destination);
        tone.start(start);
        tone.stop(start + 0.2);
    }
}

export function useRestAlert() {
    const title = t("Koniec przerwy");
    const audio = useRef<AudioContext | null>(null);
    const [sound, setSound] = useState(true);
    const [enabled, setEnabled] = useState(() => supported() && Notification.permission === "granted");
    const [status, setStatus] = useState("");
    const [finished, setFinished] = useState(false);

    useEffect(() => () => {
        void audio.current?.close().catch(() => undefined);
    }, []);

    useEffect(() => {
        if (!finished) return;
        const original = document.title;
        document.title = title + " · Fitness-Tech";
        const id = setTimeout(() => setFinished(false), 12000);
        return () => {
            clearTimeout(id);
            if (document.title === title + " · Fitness-Tech") document.title = original;
        };
    }, [finished]);

    function prepare(active = sound) {
        if (!active || !window.AudioContext) return;
        try {
            audio.current ??= new AudioContext();
            void audio.current.resume().catch(() => undefined);
        } catch {
            audio.current = null;
        }
    }

    function toggleSound() {
        if (!sound) prepare(true);
        setSound(!sound);
    }

    async function toggleNotifications() {
        setStatus("");
        if (enabled) {
            setEnabled(false);
            setStatus(t("Powiadomienia systemowe wyłączone na tę sesję."));
            return;
        }
        if (!supported()) {
            setStatus(t("Powiadomienia wymagają HTTPS lub localhost i zgodnej przeglądarki. Komunikat w aplikacji nadal działa."));
            return;
        }
        try {
            const permission = await Notification.requestPermission();
            setEnabled(permission === "granted");
            if (permission === "denied") setStatus(t("Zezwól na powiadomienia w ustawieniach strony."));
            if (permission === "default") setStatus(t("Nie udzielono zgody. Komunikat w aplikacji nadal działa."));
        } catch {
            setStatus(t("Nie udało się włączyć powiadomień na tym urządzeniu."));
        }
    }

    async function finish() {
        setFinished(true);
        if (sound && audio.current?.state === "running") play(audio.current);
        if (sound && !document.hidden) navigator.vibrate?.(vibration);
        if (!enabled) return;
        try {
            const registration = await navigator.serviceWorker.getRegistration();
            if (!registration?.active || Notification.permission !== "granted") throw new Error();
            const options = {
                body: t("Czas na kolejną serię."),
                tag: "fitness-tech-rest",
                silent: !sound,
                ...(sound && document.hidden ? { vibrate: vibration } : {})
            };
            await registration.showNotification(title, options);
        } catch {
            setEnabled(false);
            setStatus(t("Nie udało się wyświetlić powiadomienia systemowego. Sprawdź uprawnienia strony."));
        }
    }

    return { sound, toggleSound, enabled, toggleNotifications, status, prepare, finish, finished, dismiss: () => setFinished(false) };
}
