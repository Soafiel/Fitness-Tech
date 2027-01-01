import { useEffect, useState } from "react";
import { t } from "./i18n";
import { Journal } from "./useDiary";

export type Watch = {
    id: string;
    day: string;
    started: number | null;
    elapsed: number;
};

export function elapsedMs(watch: Watch, now: number) {
    return watch.elapsed + (watch.started === null ? 0 : Math.max(0, now - watch.started));
}

function restoreWatch(key?: string): Watch | undefined {
    if (!key) return;
    try {
        const saved = JSON.parse(sessionStorage.getItem("workout-watch") ?? "null");
        const watch = saved?.watch;
        if (saved?.key === key && typeof watch?.id === "string" && /^\d{4}-\d{2}-\d{2}$/.test(watch.day)
            && Number.isFinite(watch.elapsed) && watch.elapsed >= 0
            && (watch.started === null || Number.isFinite(watch.started))) return watch;
    } catch {
        return;
    }
}

export function useStopwatch(journal: Journal, key?: string) {
    const [watch, setWatch] = useState(() => restoreWatch(key));
    useEffect(() => {
        if (!key) return;
        try {
            if (watch) sessionStorage.setItem("workout-watch", JSON.stringify({ key, watch }));
            else sessionStorage.removeItem("workout-watch");
        } catch {
            return;
        }
    }, [key, watch]);

    function start(day: string) {
        return watch ?? restart(day);
    }

    function restart(day: string) {
        const next = { id: crypto.randomUUID(), day, started: Date.now(), elapsed: 0 };
        setWatch(next);
        return next;
    }

    function toggle() {
        if (!watch) return;
        setWatch({ ...watch, started: watch.started === null ? Date.now() : null, elapsed: elapsedMs(watch, Date.now()) });
    }

    async function finish(ask = false, bodyKg?: number | null) {
        if (!watch) return true;
        if (journal.busy || (ask && !confirm(t("Zakończyć bieżący trening i zapisać jego czas?")))) return false;
        const seconds = Math.floor(elapsedMs(watch, Date.now()) / 1000);
        const hasSets = journal.data.sets.some(item => item.workoutId === watch.id);
        if (hasSets && !await journal.finishWorkout(watch.id, watch.day, seconds, bodyKg)) return false;
        setWatch(undefined);
        return true;
    }

    return { watch, start, restart, toggle, finish };
}

export type Stopwatch = ReturnType<typeof useStopwatch>;

export function useLiveWorkout(watch?: Watch) {
    const [, refresh] = useState(0);
    useEffect(() => {
        if (!watch || watch.started == null) return;
        const timer = setInterval(() => refresh(value => value + 1), 1000);
        return () => clearInterval(timer);
    }, [watch]);
    return watch && { day: watch.day, id: watch.id, seconds: Math.floor(elapsedMs(watch, Date.now()) / 1000) };
}
