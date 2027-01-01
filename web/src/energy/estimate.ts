import { level, timedMet, type Level } from "../workouts/types";
// Shared by the PWA and Expo. Active kcal exclude resting expenditure (1 MET).
// https://pacompendium.com/conditioning-exercise/ (02054 and 02050)
// https://pubmed.ncbi.nlm.nih.gov/30654810/ (100 steps/min as a proxy for 3 MET)
import type { WorkoutCategory } from "../workouts/types";

export type ActivityInput = {
    workoutType?: WorkoutCategory;
    day: string;
    kg: string;
    steps: string;
    workoutSteps?: string;
    minutes: string;
    intensity?: Level; vigorous: boolean;
};

type TimedSet = { day: string; workoutId?: string | null; durationSeconds?: number | null };

export function inputsFor(day: string, previous?: ActivityInput): ActivityInput {
    return previous?.day === day ? previous : { day, kg: "", steps: "", minutes: "", vigorous: false };
}

export function loggedSeconds(sets: TimedSet[], day: string) {
    // All sets in a workout carry the same duration. Count the session once.
    const sessions = new Map<string, number>();
    for (const { day: date, workoutId, durationSeconds } of sets) {
        if (date !== day || !workoutId || durationSeconds == null || !Number.isFinite(durationSeconds) || durationSeconds <= 0) continue;
        sessions.set(workoutId, Math.max(sessions.get(workoutId) ?? 0, durationSeconds));
    }
    return [...sessions.values()].reduce((sum, seconds) => sum + seconds, 0);
}

function numberIn(text: string, min: number, max: number, fallback?: number | null, decimal = false) {
    const value = text.trim();
    const pattern = decimal ? /^\d+(?:[.,]\d{1,2})?$/ : /^\d+$/;
    const n = value === "" ? fallback : pattern.test(value) ? Number(value.replace(",", ".")) : null;
    return n != null && Number.isFinite(n) && n >= min && n <= max ? n : null;
}

export function liftingKcal(kg: number, seconds: number, vigorous: boolean, intensity?: Level) {
    return Math.round(kg * (timedMet[level({ vigorous, intensity })] - 1) * seconds / 3600);
}

export function estimate(input: ActivityInput, savedKg: number | undefined, recordedSeconds: number, sensor?: number | null) {
    const kg = numberIn(input.kg, 30, 400, savedKg, true);
    const steps = numberIn(input.steps, 0, 200000, sensor);
    const excluded = numberIn(input.workoutSteps ?? "", 0, steps ?? 0, 0);
    const minutes = numberIn(input.minutes, 0, 1440, recordedSeconds > 0 ? recordedSeconds / 60 : null);
    return {
        kg, steps, minutes, excluded,
        walking: kg == null || steps == null || excluded == null ? null : Math.round(kg * (3 - 1) * (steps - excluded) / 100 / 60),
        lifting: kg == null || minutes == null ? null : liftingKcal(kg, minutes * 60, input.vigorous, input.intensity)
    };
}
