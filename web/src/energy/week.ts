import { estimate, inputsFor, type ActivityInput } from "./estimate";
import { dailyCalories, usesBodyWeight, type LiveWorkout, type Rates } from "./sets";
import { effortFields, level, type Level } from "../workouts/types";

export type Movement = {
    day: string; steps: number | null; excluded: number; kg: number | null; minutes: number | null; intensity: Level;
};
export type Week<T> = { days: Movement[]; prior: T[] };
export type RecordLoad = { exercise: string; kg: number; previous: number };
type Rows = Parameters<typeof dailyCalories>[0];

export function weekDates(day: string) {
    const date = new Date(day + "T12:00:00Z");
    date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
    return Array.from({ length: 7 }, () => {
        const value = date.toISOString().slice(0, 10);
        date.setUTCDate(date.getUTCDate() + 1);
        return value;
    });
}

// Never persist pedometer or HealthKit/Health Connect data.
export function manualMovement(input: ActivityInput, savedKg: number | undefined, logged: boolean): Movement | null {
    const { steps, kg, excluded, minutes } = estimate(input, savedKg, 0);
    if ((input.steps.trim() && steps == null) || (input.kg.trim() && kg == null)
        || excluded == null || (!logged && input.minutes.trim() && minutes == null)
        || !(input.steps.trim() || input.kg.trim() || (!logged && input.minutes.trim()))) return null;
    return { day: input.day, steps, excluded, kg, minutes: logged ? null : minutes, intensity: level(input) };
}

export function asInput(day: string, days: Movement[]) {
    const row = days.find(value => value.day === day);
    if (!row) return inputsFor(day);
    return { day, steps: String(row.steps ?? ""), kg: String(row.kg ?? ""), workoutSteps: String(row.excluded || ""),
        minutes: String(row.minutes ?? ""), ...effortFields(level(row)) };
}

export function weekStats(rows: Rows, days: Movement[], draft: ActivityInput, kg?: number, rates?: Rates,
    live?: LiveWorkout, sensors?: Record<string, number | null>) {
    return weekDates(draft.day).map(day => {
        if (day > draft.day) return { day, steps: null, workouts: null, kcal: null };
        const input = day === draft.day ? draft : asInput(day, days);
        // Never substitute today's body mass for an earlier day.
        const weight = day === draft.day ? kg : rows.find(row => row.day === day && row.bodyKg != null)?.bodyKg;
        const result = estimate(input, weight ?? undefined, 0, sensors?.[day]);
        const stats = dailyCalories(rows, input, result, rates, live);
        return { day, steps: result.steps, workouts: stats.sessions.length || Number((result.minutes ?? 0) > 0 && live?.day !== day), kcal: stats.total };
    });
}

export const metrics = { kcal: "Aktywne kalorie", steps: "Kroki", workouts: "Treningi" };
export type Metric = keyof typeof metrics;
export const metricKeys = Object.keys(metrics) as Metric[];
export function chart(rows: ReturnType<typeof weekStats>, metric: Metric) {
    const points = rows.map(row => row[metric]);
    const max = Math.max(1, ...points.map(n => n ?? 0));
    const total = points.every(n => n == null) ? null : points.reduce<number>((sum, n) => sum + (n ?? 0), 0);
    return { total, bars: points.map(value => ({ value, percent: value ? Math.max(2, 100 * value / max) : 0 })) };
}

// Guest history is kept in insertion order. First performances are a baseline.
export function localRecords(rows: Rows, id: string, day: string): RecordLoad[] {
    const first = rows.findIndex(row => row.workoutId === id && row.day === day);
    const previous = new Map<string, number>();
    const current = new Map<string, { exercise: string; kg: number }>();
    rows.forEach((row, i) => {
        if (usesBodyWeight(row.exercise)) return;
        const key = row.exercise.trim().toLowerCase();
        if (row.day === day && row.workoutId === id) {
            if (row.kg > (current.get(key)?.kg ?? 0)) current.set(key, { exercise: row.exercise, kg: row.kg });
        } else if (row.day < day || (row.day === day && i < first)) {
            previous.set(key, Math.max(previous.get(key) ?? 0, row.kg));
        }
    });
    return Array.from(current).flatMap(([key, row]) => {
        const best = previous.get(key);
        return best != null && row.kg > best ? [{ ...row, previous: best }] : [];
    });
}
