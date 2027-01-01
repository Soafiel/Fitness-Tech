import type { WorkoutCategory } from "./workouts/types";
import type { Rates } from "./energy/sets";
import { api } from "./api";
import { Diary, Entry } from "./domain";
import { t } from "./i18n";

type Series = "sets" | "meals" | "water" | "weights" | "measurements";
type Range = { from?: string; to?: string; exercise?: string; workoutType?: string };

export function read<T>(path: string, signal: AbortSignal) {
    return api<T>("/api/" + path, undefined, "GET", AbortSignal.any([signal, AbortSignal.timeout(30000)]));
}

export async function pages<K extends Series>(kind: K, range: Range, signal: AbortSignal, maximum = Infinity) {
    const params = new URLSearchParams(range);
    const result: Diary[K][number][] = [];
    while (result.length < maximum) {
        const limit = Math.min(500, maximum - result.length);
        params.set("limit", String(limit));
        const rows = await read<Diary[K]>(kind + "?" + params, signal);
        const previous = result.at(-1);
        const first = rows[0];
        if (previous && first && (first.day > previous.day || first.day === previous.day && first.id >= previous.id)) {
            throw new Error(t("Nie udało się pobrać historii. Odśwież stronę."));
        }
        result.push(...rows);
        if (rows.length < limit) break;
        const last = rows[rows.length - 1];
        params.set("beforeDay", last.day);
        params.set("beforeId", String(last.id));
    }
    return result.reverse() as Diary[K];
}

export async function trainingDay(day: string, signal: AbortSignal) {
    const [prior, entries, weights] = await Promise.all([
        read<Entry[]>("sets/exercises?before=" + day, signal),
        pages("sets", { from: day, to: day }, signal),
        pages("weights", { to: day }, signal, 1)
    ]);
    return { data: { sets: [...prior, ...entries], weights } };
}

export async function intake(day: string, signal: AbortSignal) {
    const range = { from: day, to: day };
    const [water, meals] = await Promise.all([pages("water", range, signal), pages("meals", range, signal)]);
    return { data: { water, meals } };
}

export async function reportPeriod(from: string, to: string, signal: AbortSignal) {
    const [sets, meals, water, weights] = await Promise.all([
        pages("sets", { from, to }, signal), pages("meals", { from, to }, signal),
        pages("water", { from, to }, signal), pages("weights", { from, to }, signal)
    ]);
    return { value: { sets, meals, water, weights } };
}

export async function energyRates(days: string[], signal: AbortSignal) {
    if (!days.length) return;
    try {
        return await read<Rates>("energy?days=" + days.join(","), AbortSignal.any([signal, AbortSignal.timeout(3500)]));
    } catch {
        // Analytics is optional. Guest/offline calculations use the bundled profiles.
        return undefined;
    }
}

export async function workoutPage(end: string, day: string, signal: AbortSignal, workoutType: WorkoutCategory = null) {
    const filter: Record<string, string> = workoutType ? { workoutType } : {};
    const days = day ? [day] : await read<string[]>("workout-days?" + new URLSearchParams({ end, ...filter }), signal);
    const from = days[Math.min(7, days.length - 1)];
    const [sets, rates] = await Promise.all([
        days.length ? pages("sets", { from, to: days[0], ...filter }, signal) : [],
        energyRates(days.slice(0, 8), signal)
    ]);
    return { value: { sets, rates, next: days[8] } };
}
