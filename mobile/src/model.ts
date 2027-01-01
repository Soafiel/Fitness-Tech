import type { Level } from "../../web/src/workouts/types";
import type { RestMode, WorkoutCategory } from "../../web/src/workouts/types.ts";

export type Account = { nickname: string; email: string; consent: string; terms: string; workoutKey: string };
export type Exercise = { exercise: string; kg: number; reps: number; sets: number };
export type Plan = { workoutType?: WorkoutCategory; intensity?: Level; vigorous?: boolean; id: number; name: string; exercises: Exercise[] };
export type Entry = Omit<Exercise, "sets"> & { id?: number; rir?: number | null; testedMax?: boolean; day: string; workoutId: string; restMode?: RestMode; workoutType?: WorkoutCategory; intensity?: Level; vigorous?: boolean; bodyKg?: number | null; durationSeconds?: number };
export type Portion = {
    name: string;
    grams: number;
    calories: number;
    unit?: "g" | "ml";
    barcode?: string;
    protein: number | null;
    carbs: number | null;
    fat: number | null;
    sugars?: number | null;
    saturatedFat?: number | null;
    fiber?: number | null;
};
export type Meal = Portion & { day: string; source: "manual" | "barcode" | "ai" | "catalog"; category: string; eatenAt: string };
export type Diary = { weightKg?: number; plans: Plan[]; target: number; sets: Entry[]; meals: Meal[]; water: number; booked: number[] };
export type GuestHistory = {
    sets: Entry[];
    meals: Meal[];
    schedule: { planId: number; day: string }[];
    water: { ml: number; day: string }[];
};
export type GuestBatch = GuestHistory & {
    batchId: string;
    goals: { waterMl: number; body: null };
    plans: Plan[];
    favorites: never[];
    recipes: never[];
    measurements: never[];
    weights: never[];
};

export function guestBatch(history: GuestHistory, diary: Diary, batchId: string, workout?: { id: string; start: number }, now = Date.now()): GuestBatch {
    return {
        ...history, batchId, plans: diary.plans, goals: { waterMl: diary.target, body: null },
        sets: history.sets.map(row => workout && row.workoutId === workout.id
            ? { ...row, durationSeconds: Math.max(0, Math.floor((now - workout.start) / 1000)) } : row),
        favorites: [], recipes: [], measurements: [], weights: []
    };
}

export type Settings = { steps: boolean; widget: boolean; clock: boolean; rest: boolean; water: boolean; training: boolean };
export const defaults: Settings = { steps: false, widget: false, clock: false, rest: false, water: false, training: false };

export function localDay(date = new Date()) {
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function time(seconds: number) {
    const mins = Math.floor(seconds / 60);
    return [mins, seconds % 60].map(value => String(value).padStart(2, "0")).join(":");
}

export function secondsLeft(deadline: number, now: number) {
    return Math.max(0, Math.ceil((deadline - now) / 1000));
}

export function decimal(value: string, min: number, max: number, integer = false) {
    const parsed = Number(value.trim().replace(",", "."));
    const valid = integer ? /^\d+$/.test(value.trim()) : /^\d+(?:[.,]\d{1,2})?$/.test(value.trim());
    if (!valid || parsed < min || parsed > max) throw new Error("Podaj liczbę od " + min + " do " + max + ".");
    return parsed;
}

export function portion(item: Portion, grams: number): Portion {
    if (!(item.grams > 0) || grams < 1 || grams > 10000) throw new Error("Sprawdź wielkość porcji.");
    const scale = (amount?: number | null) => amount == null ? null : Math.round(amount * grams * 100 / item.grams) / 100;
    return {
        ...item, grams, calories: scale(item.calories)!, protein: scale(item.protein),
        carbs: scale(item.carbs), fat: scale(item.fat), fiber: scale(item.fiber),
        sugars: scale(item.sugars), saturatedFat: scale(item.saturatedFat)
    };
}

export function fromCatalogue(tsv: string, code: string): Portion | undefined {
    const row = tsv.split("\n").find(line => line.startsWith(code + "\t"));
    if (!row) return;
    const [barcode, name, brand, , unit, calories, protein, carbs, fat, sugars, saturatedFat, fiber] = row.trimEnd().split("\t");
    const value = (text: string) => text && Number.isFinite(+text) ? +text : null;
    if (value(calories) == null) return;
    return {
        barcode, name: [name, brand === "-" ? "" : brand].filter(Boolean).join(" · ").slice(0, 100),
        unit: unit === "ml" ? "ml" : "g", grams: 100, calories: +calories, protein: value(protein),
        carbs: value(carbs), fat: value(fat), sugars: value(sugars), saturatedFat: value(saturatedFat), fiber: value(fiber)
    };
}

export function searchCatalogue(tsv: string, query: string) {
    const normalize = (value: string) => value.toLowerCase().replace(/ł/g, "l").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const terms = normalize(query.trim()).split(/\s+/);
    const results: Portion[] = [];
    if (query.trim().length < 2) return results;
    for (const row of tsv.split("\n")) {
        const [code, name, brand] = row.split("\t", 3);
        if (!code || !name) continue;
        const text = normalize(name + " " + brand);
        if (!terms.every(term => text.includes(term))) continue;
        const item = fromCatalogue(row, code);
        if (item) results.push(item);
        if (results.length === 10) break;
    }
    return results;
}

export function empty(demo = false): Diary {
    return {
        plans: demo ? [{
            name: "Góra ciała A", id: 1, workoutType: "UPPER", exercises: [
                { exercise: "Wyciskanie na ławce", kg: 60, sets: 3, reps: 8 },
                { exercise: "Wiosłowanie hantlem", kg: 22.5, sets: 3, reps: 10 }
            ]
        }] : [],
        target: 2000, sets: [], water: demo ? 750 : 0, booked: demo ? [1] : [],
        meals: demo ? [{
            name: "Owsianka z bananem", day: localDay(), grams: 320, source: "manual",
            calories: 430, protein: 19, fat: 10, carbs: 66, eatenAt: "08:00", category: "breakfast"
        }] : []
    };
}

export function origin(value: string, development: boolean) {
    const url = new URL(value);
    const loopback = ["127.0.0.1", "localhost", "10.0.2.2"].includes(url.hostname);
    if ((url.protocol !== "https:" && !(development && url.protocol === "http:" && loopback))
        || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
        throw new Error("Ustaw bezpieczny adres API.");
    }
    return url.origin;
}

export function sessionCookie(header: string | null) {
    const matches = [...(header || "").matchAll(/(?:^|,\s*)JSESSIONID=([\w.-]{16,256})(?=;|$|,)/g)];
    return matches.at(-1)?.[1];
}
