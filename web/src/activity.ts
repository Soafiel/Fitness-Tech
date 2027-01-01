import { usesBodyWeight } from "./energy/sets";
import { Entry, Meal, ordered, Plan } from "./domain";
import { shiftDay } from "./sample";

export function macroTargets(kcal: number) {
    return {
        protein: Math.round(kcal * 0.2 / 4),
        carbs: Math.round(kcal * 0.5 / 4),
        fat: Math.round(kcal * 0.3 / 9)
    };
}

export function recentProducts(meals: Meal[]) {
    const unique = new Map<string, Meal>();
    for (const meal of [...meals].sort((a, b) => b.id - a.id)) {
        if (meal.barcode && !unique.has(meal.barcode)) unique.set(meal.barcode, meal);
        if (unique.size === 8) break;
    }
    return [...unique.values()];
}

export function workouts(sets: Entry[]) {
    const groups = new Map<string, Entry[]>();
    for (const item of ordered(sets)) {
        const key = item.day + "/" + (item.workoutId ?? "");
        const group = groups.get(key);
        if (group) group.push(item);
        else groups.set(key, [item]);
    }
    return Array.from(groups, ([id, entries]) => ({
        id, day: entries[0].day, workoutType: entries[0].workoutType, entries, duration: entries[0].durationSeconds,
        volume: entries.reduce((sum, item) => sum + item.kg * item.reps, 0)
    })).reverse();
}

export function repeatPlan(entries: Entry[], name: string): Plan {
    const exercises: Plan["exercises"] = [];
    for (const { exercise, reps, kg } of entries) {
        const last = exercises.at(-1);
        if (last && last.exercise === exercise && last.reps === reps && last.kg === kg) last.sets++;
        else exercises.push({ exercise, kg, reps, sets: 1 });
    }
    return { id: 0, name, workoutType: entries[0]?.workoutType, intensity: entries[0]?.intensity, vigorous: entries[0]?.vigorous, exercises };
}

export function lastRecord(sets: Entry[]) {
    const best = new Map<string, Entry>();
    let record: Entry | undefined;
    for (const item of ordered(sets)) {
        if (usesBodyWeight(item.exercise)) continue;
        const key = item.exercise.trim().toLowerCase();
        if ((best.get(key)?.kg ?? 0) < item.kg) {
            best.set(key, item);
            record = item;
        }
    }
    return record;
}

export function monday(day: string) {
    return shiftDay(day, -((new Date(day + "T12:00:00").getDay() + 6) % 7));
}

export function activityDays(sets: { day: string; sets?: number }[], today: string, weeks = 13) {
    const counts = new Map<string, number>();
    for (const item of sets) counts.set(item.day, (counts.get(item.day) ?? 0) + (item.sets ?? 1));
    const first = shiftDay(monday(today), -7 * (weeks - 1));
    return Array.from({ length: weeks * 7 }, (_, index) => {
        const day = shiftDay(first, index);
        const count = counts.get(day) ?? 0;
        return { day, count, level: count === 0 ? 0 : count <= 4 ? 1 : count <= 9 ? 2 : count <= 14 ? 3 : 4 };
    });
}

export function durationLabel(seconds: number) {
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
        .map(n => String(n).padStart(2, "0")).join(":");
}
