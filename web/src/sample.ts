import { t } from "./i18n";
import { Diary, empty, first, localDay, Meal } from "./domain";
import { Goals } from "./goals";

export function shiftDay(day: string, count: number) {
    const date = new Date(day + "T12:00:00");
    date.setDate(date.getDate() + count);
    return localDay(date);
}

export const sampleGoals: Goals = {
    waterMl: 2000,
    body: { age: 25, heightCm: 180, weightKg: 80, targetKg: 85, sex: "male", activity: 1.6, weeklyGrams: 250, paceStart: localDay() }
};

export function sampleDiary(today = localDay()): Diary {
    const loads = [45, 47.5, 50, 47.5, 52.5, 52.5, 55, 57.5, 55, 60];
    const plans: Diary["plans"] = [{ id: -1, workoutType: "UPPER", name: t("Góra ciała"), exercises: [{ ...first, kg: 60 }, { ...first, exercise: t("Wiosłowanie"), kg: 40 }] }];
    const data: Diary = { ...empty, plans, water: [], meals: [], sets: [], weights: [], schedule: [] };
    const breakfast: Meal = {
        id: -1, day: today, name: t("Owsianka z bananem"), source: "manual", category: "breakfast", barcode: null,
        grams: 350, unit: "g", calories: 428, protein: 21, fat: 12, carbs: 59, sugars: 18, saturatedFat: 3, fiber: 7, eatenAt: "08:30"
    };
    for (let i = 27; i >= 0; i--) {
        const day = shiftDay(today, -i);
        const id = -i - 1;
        data.meals.push({ ...breakfast, day, id });
        data.water.push({ day, id, ml: 1000 + (i % 5) * 200 });
        if (i % 3 === 0) {
            data.weights.push({ day, id, kg: 80 - i / 10 });
            data.sets.push({ id, day, workoutId: "demo-" + day, workoutType: "UPPER", exercise: first.exercise, kg: loads[data.sets.length], reps: 8, rir: 1 });
        }
    }
    data.schedule.push({ id: -1, day: today, planId: -1 });
    data.favorites = [breakfast];
    return data;
}
