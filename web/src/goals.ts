import { t } from "./i18n";
import { Category, format, localDay, Meal, Weight } from "./domain";

export type BodyData = {
    age: number;
    sex: "male" | "female";
    heightCm: number;
    weightKg: number;
    targetKg: number;
    activity: number;
    weeklyGrams?: number | null;
    paceStart?: string | null;
};

export type Goals = { body: BodyData | null; waterMl: number };

export const activities = [
    [1.4, "Mała · głównie siedzę"],
    [1.6, "Lekka · sporo chodzę"],
    [1.8, "Umiarkowana · regularnie ćwiczę"],
    [2, "Duża · intensywny ruch na co dzień"]
] as const;

export function bmi(height: number, weight: number) {
    return weight / (height / 100) ** 2;
}


export function bmiCategory(value: number) {
    const bmiBands = [
        { limit: 18.5, label: t("Niedowaga"), range: t("poniżej 18,5") },
        { limit: 25, label: t("W normie"), range: t("od 18,5 do poniżej 25") },
        { limit: 30, label: t("Nadwaga"), range: t("od 25 do poniżej 30") },
        { limit: 35, label: t("Otyłość I stopnia"), range: t("od 30 do poniżej 35") },
        { limit: 40, label: t("Otyłość II stopnia"), range: t("od 35 do poniżej 40") },
        { limit: Infinity, label: t("Otyłość III stopnia"), range: t("40 lub więcej") }
    ];
    if (!Number.isFinite(value) || value <= 0) return null;
    return bmiBands.find(band => +value.toFixed(10) < band.limit) ?? null;
}

export function waterEstimate(weight: number) {
    return Math.max(1500, Math.min(2000, Math.round(weight * 2) * 10));
}

export function paceOptions(gain: boolean) {
    return Array.from({ length: gain ? 7 : 9 }, (_, i) => 100 + i * 50);
}

export function weightPlan(body: BodyData) {
    const { weightKg, targetKg, weeklyGrams, paceStart } = body;
    if (!weeklyGrams || !paceStart || targetKg === weightKg) return null;
    const distance = Math.round(Math.abs(weightKg - targetKg) * 1000);
    const days = Math.ceil(distance * 7 / weeklyGrams);
    const end = new Date(paceStart + "T12:00:00");
    end.setDate(end.getDate() + days);
    const duration = [days >= 7 ? Math.floor(days / 7) + t(" tyg.") : "",
    days % 7 ? days % 7 + (days % 7 === 1 ? t(" dzień") : t(" dni")) : ""].filter(Boolean).join(t(" i "));
    const pace = (targetKg < weightKg ? "−" : "+") + format(weeklyGrams / 1000) + t(" kg/tydz.");
    return { duration, pace, end: localDay(end) };
}

export function measuredPace(weights: Weight[]) {
    const last = weights.at(-1);
    if (!last) return null;
    const interval = (row: Weight) => (Date.parse(last.day) - Date.parse(row.day)) / 86400000;
    const first = weights.find(row => interval(row) >= 7 && interval(row) <= 28);
    if (!first) return null;
    const days = interval(first);
    return { days, kg: (last.kg - first.kg) * 7 / days };
}

export function energy(body: BodyData) {
    const { sex, age, heightCm, weightKg, targetKg, activity } = body;
    const resting = 10 * weightKg + 6.25 * heightCm - 5 * age + (sex === "male" ? 5 : -161);
    const maintenance = Math.round(resting * activity);
    const change = Math.sign(targetKg - weightKg);
    const adjustment = change * (body.weeklyGrams ? Math.round(body.weeklyGrams * 7.7 / 7) : 300);
    const target = maintenance + adjustment;
    const caution = Math.min(bmi(heightCm, weightKg), bmi(heightCm, targetKg)) < 18.5
        || target < resting || target < 1500;
    return { maintenance, resting: Math.round(resting), adjustment, target: caution ? null : target };
}

export function localTime(now = new Date()) {
    return String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
}

export function categoryAt(time: string): Category {
    if (time < "10:00") return "breakfast";
    if (time < "12:00") return "brunch";
    if (time < "16:00") return "lunch";
    if (time < "18:00") return "snack";
    return "dinner";
}

function clock(minutes: number) {
    return String(Math.floor(minutes / 60)).padStart(2, "0") + ":" + String(minutes % 60).padStart(2, "0");
}

export function nextMeal(meals: Pick<Meal, "day" | "category" | "eatenAt">[], now: Date) {
    const today = localDay(now);
    const current = localTime(now);
    const last = meals.filter(meal => meal.day === today && meal.eatenAt && meal.eatenAt <= current)
        .sort((a, b) => a.eatenAt!.localeCompare(b.eatenAt!)).at(-1);
    if (!last?.eatenAt) return null;
    const [hour, minute] = last.eatenAt.split(":").map(Number);
    const start = hour * 60 + minute + 180;
    const end = start + 60;
    if (last.category === "dinner" || end >= 1440) return { last, window: null };
    return { last, window: clock(start) + "–" + clock(end), passed: current > clock(end) };
}
