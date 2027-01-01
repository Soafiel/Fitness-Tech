import { type Level } from "./workouts/types";
import { Entry, Exercise, matches, ordered, Plan } from "./domain";

export type Draft = {
    key: string;
    day: string;
    plan?: Plan;
    workoutType?: Plan["workoutType"];
    intensity?: Level; vigorous?: boolean;
    index: number;
    counts: number[];
    reserve: string;
    input: Exercise;
};

export type RestState = {
    key: string;
    day: string;
    duration: number;
    left: number;
    end: number;
};

export function lastLoad(entries: Entry[], exercise: string, day: string) {
    return ordered(entries.filter(item => !item.testedMax && item.day <= day && matches(item.exercise, exercise))).at(-1)?.kg;
}

export function readWorkout(key?: string) {
    if (!key) return;
    try {
        const draft: Draft = JSON.parse(sessionStorage.getItem("workout") || "null");
        if (draft?.key === key && /^\d{4}-\d{2}-\d{2}$/.test(draft.day) && Array.isArray(draft.counts)
            && draft.counts.every(n => Number.isInteger(n) && n >= 0)
            && (!draft.plan || (Array.isArray(draft.plan.exercises) && draft.plan.exercises[draft.index]
                && draft.plan.exercises.every(item => typeof item?.exercise === "string" && Number.isFinite(item.kg))))
            && Number.isInteger(draft.index) && draft.index >= 0 && (!draft.plan || draft.index < draft.plan.exercises.length)
            && typeof draft.input?.exercise === "string" && typeof draft.reserve === "string"
            && Number.isFinite(draft.input.kg) && Number.isInteger(draft.input.reps)) return draft;
    } catch {
        return;
    }
}

export function readRest(key: string | undefined, day: string) {
    if (!key) return;
    try {
        const rest: RestState = JSON.parse(sessionStorage.getItem("workout-rest") || "null");
        if (rest?.key === key && rest.day === day && Number.isFinite(rest.end) && rest.duration > 0
            && rest.duration <= 300 && rest.left >= 0 && rest.left <= rest.duration) return rest;
    } catch {
        return;
    }
}

export function storeWorkout(state: Draft | RestState) {
    try {
        sessionStorage.setItem("input" in state ? "workout" : "workout-rest", JSON.stringify(state));
    } catch {
        return;
    }
}

export function discardDraft() {
    try {
        sessionStorage.removeItem("workout");
    } catch {
        return;
    }
}

export function clearWorkout() {
    try {
        discardDraft();
        sessionStorage.removeItem("workout-rest");
        sessionStorage.removeItem("workout-watch");
    } catch {
        return;
    }
}
