import { level, timedMet, type Level } from "../workouts/types";
// Local equivalent of analytics/exercise_energy.py for guests and offline use.
// Data adapted from Reis et al. (2017), CC BY 4.0, tables 1 and 2:
// https://doi.org/10.1371/journal.pone.0181311 and Compendium 02052/02054.
import type { RestMode, WorkoutCategory } from "../workouts/types";
import profiles from "./profiles.json";

type SetRow = {
    day: string; bodyKg?: number | null; exercise: string; kg: number; reps: number;
    workoutId?: string | null; durationSeconds?: number | null; restMode?: RestMode;
    id?: number; intensity?: Level; vigorous?: boolean; rir?: number | null; testedMax?: boolean;
};
type Rate = { perKg: number; method: "profile" | "met"; seconds?: number; relative?: number | null };
export type Rates = Record<string, Rate>;

function key(name: string) {
    return name.toLowerCase().replaceAll("ł", "l").normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

export const profileNames = [
    "Wyciskanie na ławce", "Uginanie ramion", "Wyciskanie na skosie dodatnim", "Półprzysiad",
    "Wypychanie nogami na suwnicy", "Prostowanie nóg na maszynie", "Ściąganie drążka", "Prostowanie ramion na wyciągu"
];

export const extraNames = ["Pompki", "Podciąganie", "Wykroki", "Brzuszki", "Przysiad bez obciążenia", "Burpees"];

export function suggestions(input: string) {
    const query = key(input);
    return query.length < 2 ? [] : [...profileNames, ...extraNames, "Przysiad ze sztangą", "Siady", "Rumuński martwy ciąg (RDL)"].filter(name => key(name) !== query && key(name).includes(query)).slice(0, 3);
}

const byName = new Map(profiles.flatMap(p => p.names.map(n => [n, p] as const)));
const standard = profiles.find(p => p.code === "default")!;
const loads = [12, 16, 20, 24, 80];

function localRate(row: SetRow, maximum: number): Rate {
    const profile = byName.get(key(row.exercise)) ?? standard;
    const ratio = maximum ? 100 * row.kg / maximum : null;
    if (profile.rates && profile.minutes && profile.reps && ratio != null) {
        // Clamp outside the sampled range. A switch to MET below 12% can
        // otherwise raise the estimate when the external load falls.
        const relative = Math.max(12, Math.min(80, ratio));
        const i = loads.findIndex((value, index) => index > 0 && value >= relative);
        const t = (relative - loads[i - 1]) / (loads[i] - loads[i - 1]);
        // Keep the sampled rates nondecreasing (pulldown dips at 16%).
        const lower = Math.max(...profile.rates.slice(0, i));
        const gross = lower + t * Math.max(0, profile.rates[i] - lower);
        const seconds = 4 + Math.max(0, (relative - 24) / 56) * (60 * profile.minutes / profile.reps - 4);
        return { perKg: Math.max(0, gross / 78.67 - 1 / 60) * row.reps * seconds / 60, method: "profile",
            seconds: seconds * row.reps, relative: ratio };
    }
    return { perKg: ((profile.met ?? standard.met!) - 1) * row.reps * 4 / 3600, method: "met",
        seconds: 4 * row.reps, relative: ratio };
}

function rateLookup(entries: SetRow[], rates?: Rates) {
    const maxes = new Map<string, number>();
    const tests = new Map<string, number>();
    const group = (s: SetRow) => s.day + "/" + (s.workoutId ?? "") + "/" + s.exercise.trim().toLowerCase();
    for (const row of entries) {
        const n = row.reps + (row.rir ?? 0);
        const id = group(row);
        if (row.testedMax) tests.set(id, Math.max(tests.get(id) ?? 0, row.kg));
        if (n <= 12) maxes.set(id, Math.max(maxes.get(id) ?? 0, n === 1 ? row.kg : row.kg * (1 + n / 30)));
    }
    return (row: SetRow): Rate => {
        const server = row.id == null ? undefined : rates?.[row.id];
        const rate = server && Number.isFinite(server.perKg) && server.perKg >= 0 ? server
            : localRate(row, tests.get(group(row)) ?? maxes.get(group(row)) ?? 0);
        // Only MET uses the manual intensity. Both methods use the logged load below.
        const effort = level(row);
        if (rate.method !== "met") return rate;
        const code = byName.get(key(row.exercise))?.code ?? "";
        if (code === "compound") {
            // 5 MET for squats/deadlifts (02052). Intensity bands and the load
            // adjustment in summarize are app estimates, not measured rates.
            const met = { low: 3.5, regular: 5, high: 5.5, peak: 6 }[effort];
            return { ...rate, perKg: (met - 1) * row.reps * 4 / 3600 };
        }
        if (effort === "regular") return rate;
        // Adult Compendium 02020/02022/02024 and 02056/02057.
        const met = calisthenics.has(code)
            ? { low: 2.8, regular: 3.8, high: 6.5, peak: 7.5 }[effort]
            : timedMet[effort];
        return { ...rate, perKg: (met - 1) * row.reps * 4 / 3600 };
    };
}

// Only label known movements. A plan split is not evidence about a specific exercise.
const calisthenics = new Set(["pushup", "pullup", "lunge", "crunch", "air-squat", "burpee"]);
const profileMuscles: Record<string, string> = {
    pushup: "Klatka piersiowa i triceps", pullup: "Plecy i biceps", lunge: "Uda i pośladki",
    crunch: "Brzuch", "air-squat": "Uda i pośladki", burpee: "Całe ciało",
    bench: "Klatka piersiowa i triceps", incline: "Klatka piersiowa i triceps",
    "half-squat": "Uda i pośladki", "leg-press": "Uda i pośladki", "leg-extension": "Przód ud",
    pulldown: "Plecy i biceps", curl: "Biceps", triceps: "Triceps"
};
const movements: [RegExp, string][] = [
    [/^(wioslowanie|barbell row|dumbbell row|row|podciaganie|pull up|pull ups)( |$)/, "Plecy i biceps"],
    [/^(wyciskanie nad glowe|wyciskanie zolnierskie|ohp|overhead press|shoulder press)( |$)/, "Barki i triceps"],
    [/^(unoszenie ramion bokiem|wznosy bokiem|lateral raise)( |$)/, "Barki"],
    [/^(wykroki|zakroki|przysiad bulgarski|lunges|bulgarian split squat)( |$)/, "Uda i pośladki"],
    [/^(hip thrust|glute bridge|unoszenie bioder)( |$)/, "Pośladki"],
    [/^(uginanie nog|leg curl)( |$)/, "Tył ud"],
    [/^(wspiecia na palce|calf raises?)( |$)/, "Łydki"],
    [/^(deska|plank|brzuszki|crunches)( |$)/, "Brzuch"],
    [/^(pompki|push ups?|dipy|dips)( |$)/, "Klatka piersiowa i triceps"]
];

export function usesBodyWeight(name: string) {
    return calisthenics.has(byName.get(key(name))?.code ?? "");
}

export function musclesFor(name: string) {
    const normalized = key(name);
    const code = byName.get(normalized)?.code;
    if (code === "compound") {
        if (/rdl|rumunski|romanian/.test(normalized)) return "Tył ud i pośladki";
        if (/martwy ciag|deadlift/.test(normalized)) return "Nogi, pośladki i plecy";
        return "Uda i pośladki";
    }
    return code ? profileMuscles[code] : movements.find(([pattern]) => pattern.test(normalized))?.[1];
}

export type LiveWorkout = { id: string; day: string; seconds: number };
const restMet = { STILL: 1.3, LIGHT: 1.8, WALK: 2.3 };
export function breakKcal(kg: number, seconds: number, mode: RestMode = "LIGHT") {
    return kg * (restMet[mode] - 1) * Math.max(0, seconds) / 3600;
}

export function clockLabel(seconds: number) {
    const whole = Math.max(0, Math.round(seconds));
    return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
}

type Block = { count: number; reps: number; kg: number };
type ExerciseSummary = { name: string; sets: number; reps: number; kcal: number; met: boolean; blocks: Block[]; muscles?: string; maxPercent?: number };

export function sessionWeight(rows: SetRow[], fallback: number | null, live?: LiveWorkout) {
    if (live && rows[0]?.workoutId === live.id && rows[0]?.day === live.day) return fallback;
    return rows.find(row => row.bodyKg != null)?.bodyKg ?? fallback;
}

function summarize(rows: SetRow[], bodyKg: number, lookup: (row: SetRow) => Rate, live?: LiveWorkout) {
    const items = new Map<string, ExerciseSummary>();
    // A session duration repeats on each row. Subtract work only within the same session.
    const timings = new Map<string, { kg: number; work: number; elapsed: number; mode: RestMode }>();
    let series = 0, volume = 0, reps = 0;
    for (const row of rows) {
        const rate = lookup(row);
        const name = row.exercise.trim();
        const id = name.toLowerCase();
        const item: ExerciseSummary = items.get(id) ?? { name, sets: 0, reps: 0, kcal: 0, met: false, blocks: [], muscles: musclesFor(name) };
        if (!usesBodyWeight(name) && rate.relative && Number.isFinite(rate.relative)) {
            item.maxPercent = Math.max(item.maxPercent ?? 0, Math.round(rate.relative));
        }
        const session = row.day + "/" + (row.workoutId ?? "");
        const timing = timings.get(session) ?? { kg: live?.id === row.workoutId && live?.day === row.day
            ? bodyKg : row.bodyKg ?? bodyKg, work: 0, elapsed: 0, mode: row.restMode ?? "LIGHT" };
        const elapsed = live && live.id === row.workoutId && live.day === row.day ? live.seconds : row.durationSeconds;
        if (elapsed && Number.isFinite(elapsed)) timing.elapsed = Math.max(timing.elapsed, elapsed);
        timing.work += rate.seconds && rate.seconds > 0 && Number.isFinite(rate.seconds) ? rate.seconds : row.reps * 4;
        timings.set(session, timing);
        const last = item.blocks.at(-1);
        if (last && last.kg === row.kg && last.reps === row.reps) last.count++;
        else item.blocks.push({ count: 1, kg: row.kg, reps: row.reps });
        item.sets++;
        item.reps += row.reps;
        item.met ||= rate.method === "met";
        // Apply this bounded heuristic exactly once, including server rates and custom lifts.
        // A self-estimated %1RM alone can be identical for two different weights.
        // Bodyweight movements log total load, so unweighted reps have factor 1.
        const factor = timing.kg > 0 ? 0.5 + row.kg / (row.kg + timing.kg) : 1;
        const kcal = rate.perKg * timing.kg * factor;
        item.kcal += kcal;
        series += kcal;
        volume += row.kg * row.reps;
        reps += row.reps;
        items.set(id, item);
    }
    let rest = 0, restSeconds = 0, workSeconds = 0, elapsed = 0;
    for (const timing of timings.values()) {
        // A bulk entry can take less time to log than to perform. Never infer negative rest.
        const between = Math.max(0, timing.elapsed - timing.work);
        workSeconds += timing.work;
        elapsed += timing.elapsed;
        restSeconds += between;
        rest += breakKcal(timing.kg, between, timing.mode);
    }
    return { total: series + rest, series, rest, restSeconds, workSeconds, elapsed,
        volume, reps, sets: rows.length, items: Array.from(items.values()) };
}

export function blockLabel(blocks: Block[], format = (n: number) => String(n).replace(".", ",")) {
    return blocks.map(b => b.count + " × " + b.reps + " × " + format(b.kg) + " kg").join("  ·  ");
}

export function setEnergy(entries: SetRow[], bodyKg: number | null, rates?: Rates, selected = entries, live?: LiveWorkout) {
    if (!selected.length || (bodyKg == null && selected.some(row => row.bodyKg == null))) return null;
    return summarize(selected, bodyKg ?? 0, rateLookup(entries, rates), live);
}

// This is an input quality prompt, not a physiological threshold.
export function checkDuration(elapsed: number, workSeconds: number) {
    return elapsed >= 900 && workSeconds > 0 && workSeconds / elapsed < 0.1;
}

export function approx(kcal: number, detail?: (n: number) => string) {
    // Keep small load differences visible per exercise. Round session totals separately.
    if (detail && kcal >= 0.01) {
        const scale = kcal < 10 ? 100 : 10;
        return "≈ " + detail(Math.round(kcal * scale) / scale) + " kcal";
    }
    return (kcal === 0 ? "0" : kcal < 0.5 ? "< 1" : "≈ " + Math.round(kcal)) + " kcal";
}

type DailyRow = SetRow & { workoutType?: WorkoutCategory };

export function dailyCalories(rows: DailyRow[], input: { day: string; minutes: string; steps: string },
    result: { kg: number | null; walking: number | null; lifting: number | null; excluded?: number | null }, rates?: Rates, live?: LiveWorkout) {
    const { kg, walking, lifting } = result;
    const today = rows.filter(row => row.day === input.day);
    const lookup = rateLookup(today, rates);
    const groups = new Map<string | null, DailyRow[]>();
    for (const row of today) {
        const id = row.workoutId ?? null;
        const group = groups.get(id);
        if (group) group.push(row);
        else groups.set(id, [row]);
    }
    const sessions = Array.from(groups, ([workoutId, entries]) => {
        const first = entries[0];
        // Keep showing performed sets and volume even before body weight is available.
        const weight = sessionWeight(entries, kg, live);
        const stats = summarize(entries, weight ?? 0, lookup, live);
        return { workoutId, restMode: first.restMode ?? "LIGHT", workoutType: first.workoutType ?? null, intensity: level(first), vigorous: !!first.vigorous,
            ...stats, bodyKg: weight, kcal: weight == null ? null : stats.total };
    });
    const running = live?.day === input.day;
    const pending = running && !groups.has(live.id) ? breakKcal(kg ?? 0, live.seconds) : 0;
    const training = sessions.length || running
        ? sessions.some(s => s.kcal == null) || (running && kg == null) ? null : Math.round(sessions.reduce((sum, s) => sum + s.total, pending))
        : input.minutes.trim() ? lifting : null;
    const invalid = result.excluded === null || (!sessions.length && !running && input.minutes.trim() && lifting == null)
        || (input.steps.trim() && walking == null);
    const total = invalid || (walking == null && training == null) ? null : (walking ?? 0) + (training ?? 0);
    return { training, total, sessions };
}
