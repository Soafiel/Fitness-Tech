import { type Level } from "./workouts/types";
import type { RestMode, WorkoutCategory } from "./workouts/types";
import { extraNames, profileNames } from "./energy/sets";
import { t } from "./i18n";
export type Exercise = {
    exercise: string;
    kg: number;
    reps: number;
    sets: number;
};

export type Plan = {
    workoutType?: WorkoutCategory;
    intensity?: Level; vigorous?: boolean;
    id: number;
    name: string;
    exercises: Exercise[];
};

export type Entry = Omit<Exercise, "sets"> & {
    id: number;
    day: string;
    workoutType?: WorkoutCategory;
    intensity?: Level; vigorous?: boolean;
    restMode?: RestMode;
    workoutId?: string | null;
    bodyKg?: number | null; durationSeconds?: number | null;
    method?: Method;
    fatigue?: number | null;
    rir?: number | null;
    testedMax?: boolean;
};

export const macroLabels = {
    get protein() { return t("Białko"); },
    get carbs() { return t("Węglowodany"); },
    get fat() { return t("Tłuszcz"); },
    get sugars() { return t("Cukry"); },
    get saturatedFat() { return t("Tłuszcze nasycone"); },
    get fiber() { return t("Błonnik"); }
};

export type Macro = keyof typeof macroLabels;
export type Nutrition = Record<Macro, number | null> & { calories: number };

export const mealNames = {
    get breakfast() { return t("Śniadanie"); },
    get brunch() { return t("II śniadanie"); },
    get lunch() { return t("Obiad"); },
    get snack() { return t("Przekąska"); },
    get dinner() { return t("Kolacja"); }
};

export type Category = keyof typeof mealNames;

export type Meal = Nutrition & {
    category: Category | null;
    eatenAt: string | null;
    id: number;
    name: string;
    grams: number;
    unit: "g" | "ml";
    barcode: string | null;
    source: "manual" | "ai" | "barcode" | "catalog";
    day: string;
};

export const methods = ["Epley", "Brzycki", "Lombardi"] as const;
export type Method = typeof methods[number];

export type StrengthProfile = {
    method: Method;
    samples: number;
    tested: number | null;
    error: number | null;
};

export type Analysis = {
    profile: StrengthProfile;
    points: { day: string; max: number | null; volume: number }[];
    volume: number;
    plateau: boolean;
    weeks: number[];
    reps: number | null;
    reason: string;
};

export type Water = { id: number; day: string; ml: number };

export type Weight = { id: number; day: string; kg: number };
export type Booking = { id: number; day: string; planId: number };

export type Ingredient = Nutrition & { name: string; amount: number; unit: Meal["unit"] };

export type Recipe = {
    id: number;
    name: string;
    portions: number;
    yieldGrams: number;
    ingredients: Ingredient[];
};

export type Measurement = {
    id: number;
    day: string;
    kind: "arm" | "waist" | "chest" | "hips" | "thigh" | "calf";
    cm: number;
};

export type Diary = {
    measurements: Measurement[];
    recipes: Recipe[];
    weights: Weight[];
    schedule: Booking[];
    favorites: Meal[];
    water: Water[];
    plans: Plan[];
    sets: Entry[];
    meals: Meal[];
};

export const empty: Diary = { measurements: [], recipes: [], weights: [], schedule: [], favorites: [], water: [], plans: [], sets: [], meals: [] };

export const exercises = [
    "Wyciskanie na ławce", "Przysiad ze sztangą", "Martwy ciąg", "Wiosłowanie sztangą",
    "Wyciskanie nad głowę", "Uginanie ramion", "Hip thrust", "Wykroki z hantlami",
    "RDL", "Rumuński martwy ciąg", "Siady", ...profileNames.slice(2), ...extraNames
];

export const first: Exercise = { get exercise() { return t(exercises[0]); }, kg: 20, reps: 8, sets: 3 };

export function localDay(date = new Date()) {
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function format(value: number) {
    return value.toLocaleString(t("pl-PL"), { maximumFractionDigits: 2 });
}

type Effort = Pick<Entry, "kg" | "reps" | "rir">;

export function effective(entry: Effort) {
    return entry.reps + (entry.rir ?? 0);
}

export function estimate<T extends Effort>(entry: T, method: Method = "Epley") {
    const n = effective(entry);
    if (n < 1 || n > 12 || !Number.isInteger(n)) return null;
    if (n === 1) return entry.kg;
    if (method === "Brzycki") return entry.kg * 36 / (37 - n);
    if (method === "Lombardi") return entry.kg * n ** 0.1;
    return entry.kg * (1 + n / 30);
}

export function portion(grams: number, caloriesPer100: number) {
    return Math.round(grams * caloriesPer100) / 100;
}

export function matches(a: string, b: string) {
    return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export function ordered(sets: Entry[]) {
    return [...sets].sort((a, b) => a.day.localeCompare(b.day) || a.id - b.id);
}
