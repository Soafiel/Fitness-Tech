import { t } from "./i18n";
import { Diary, localDay, mealNames } from "./domain";
import { shiftDay } from "./sample";
import { summary } from "./nutrition";

export function period(anchor: string, monthly: boolean) {
    const date = new Date(anchor + "T12:00:00");
    const start = monthly ? anchor.slice(0, 7) + "-01" : shiftDay(anchor, -((date.getDay() + 6) % 7));
    const end = monthly ? localDay(new Date(date.getFullYear(), date.getMonth() + 1, 0, 12)) : shiftDay(start, 6);
    return { start, end };
}

export function report(data: Pick<Diary, "sets" | "meals" | "water" | "weights">, start: string, end: string) {
    const inside = (entry: { day: string }) => entry.day >= start && entry.day <= end;
    const sets = data.sets.filter(inside);
    const meals = data.meals.filter(inside);
    const water = data.water.filter(inside);
    const weights = data.weights.filter(inside);
    const days = new Set(meals.map(meal => meal.day)).size;
    const nutrients = summary(meals);
    return {
        sets, meals, weights, water, days, nutrients,
        workouts: new Set(sets.map(entry => entry.day + "/" + (entry.workoutId ?? ""))).size,
        volume: sets.reduce((sum, entry) => sum + entry.reps * entry.kg, 0),
        ml: water.reduce((sum, entry) => sum + entry.ml, 0),
        average: days ? Math.round(nutrients.totals.calories / days) : null
    };
}

type Value = string | number | null | undefined;

function cell(value: Value) {
    const raw = typeof value === "number" ? String(value).replace(".", t("pl-PL") === "pl-PL" ? "," : ".") : (value ?? "").replace(/[\r\n\t]/g, " ");
    const safe = typeof value === "string" && /^[\s]*[=+@-]/.test(raw) ? "'" + raw : raw;
    return '"' + safe.replaceAll('"', '""') + '"';
}

export function csv(result: ReturnType<typeof report>) {
    const rows: Value[][] = [
        [t("Dzień"), t("Typ"), t("Nazwa"), "kg", t("Powtórzenia"), "RIR", t("Pomiar 1RM"), t("Porcja"), t("Jednostka"), "kcal",
        t("Białko g"), t("Węglowodany g"), t("Tłuszcze g"), t("Cukry g"), t("Błonnik g"), t("Nasycone g"), t("Godzina"), t("Kategoria"), t("Źródło")],
        ...result.sets.map(row => [row.day, t("Seria"), row.exercise, row.kg, row.reps, row.rir, row.testedMax ? t("Tak") : t("Nie")]),
        ...result.meals.map(row => [row.day, t("Posiłek"), row.name, null, null, null, null, row.grams, row.unit,
        row.calories, row.protein, row.carbs, row.fat, row.sugars, row.fiber, row.saturatedFat, row.eatenAt,
        row.category ? mealNames[row.category] : "", row.source]),
        ...result.weights.map(row => [row.day, t("Waga"), null, row.kg]),
        ...result.water.map(row => [row.day, t("Woda"), null, null, null, null, null, row.ml, "ml"])
    ];
    return "\uFEFF" + rows.map(row => rows[0].map((_, i) => cell(row[i])).join(";")).join("\r\n");
}
