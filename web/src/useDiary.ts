import { localRecords, type RecordLoad, type Movement } from "./energy/week";
import { updateWorkout, type WorkoutSettings } from "./workouts/types";
import type { ActivityInput } from "./energy/estimate";
import { t } from "./i18n";
import { useEffect, useRef, useState } from "react";
import { api, message, SessionExpired } from "./api";
import { sampleDiary, sampleGoals, shiftDay } from "./sample";
import { Weight, Diary, empty, Meal, Measurement, Plan } from "./domain";
import { Goals } from "./goals";

export function useDiary(guest: boolean, expire: () => void, demo = false) {
    const [data, setData] = useState<Diary>(() => demo ? sampleDiary() : empty);
    const [goals, setGoals] = useState<Goals>(demo ? sampleGoals : { waterMl: 2000, body: null });
    const [completed, setCompleted] = useState<{ workoutId: string; day: string; records: RecordLoad[] }>();
    const [activityInput, setActivityInput] = useState<ActivityInput>();
    const [busy, setBusy] = useState(!guest);
    const [ready, setReady] = useState(guest);
    const [error, setError] = useState("");
    const next = useRef(0);

    async function run(action: () => Promise<void>) {
        setBusy(true);
        setError("");
        try {
            await action();
            return true;
        } catch (error) {
            if (error instanceof SessionExpired) expire();
            setError(message(error));
            return false;
        } finally {
            setBusy(false);
        }
    }

    function load() {
        return run(async () => {
            const start = await api<{ plans: Plan[]; goals: Goals }>("/api/start");
            populate({ plans: start.plans });
            setGoals(start.goals);
            setReady(true);
        });
    }

    useEffect(() => {
        if (!guest) void load();
    }, [guest]);

    function populate(part: Partial<Diary>) {
        setData(state => ({ ...state, ...part }));
    }

    function path(kind: keyof Diary) {
        return kind === "favorites" ? "/api/meals/favorites" : "/api/" + kind;
    }

    function add<K extends keyof Diary>(kind: K, input: Omit<Diary[K][number], "id">, saved?: (row: Diary[K][number]) => void) {
        return run(async () => {
            const item = guest ? { ...input, id: ++next.current } : await api<Diary[K][number]>(path(kind), input);
            saved?.(item as Diary[K][number]);
            setData(state => {
                if (kind === "measurements") {
                    const measurement = item as Measurement;
                    const others = state.measurements.filter(row => row.day !== measurement.day || row.kind !== measurement.kind);
                    return { ...state, measurements: [...others, measurement].sort((a, b) => a.day.localeCompare(b.day)) };
                }
                if (kind === "weights") {
                    const weight = item as Weight;
                    const others = state.weights.filter(entry => entry.day !== weight.day);
                    return { ...state, weights: [...others, weight].sort((a, b) => a.day.localeCompare(b.day)) };
                }
                return { ...state, [kind]: kind === "plans" ? [item, ...state[kind]] : [...state[kind], item] };
            });
        });
    }

    function edit<K extends "meals" | "sets" | "plans" | "recipes">(kind: K, item: Diary[K][number]) {
        return run(async () => {
            const updated = guest ? item : await api<Diary[K][number]>(path(kind) + "/" + item.id, item, "PUT");
            setData(state => ({ ...state, [kind]: state[kind].map(row => row.id === item.id ? updated : row) }));
        });
    }

    function copy(day: string) {
        return run(async () => {
            const copied = guest ? data.meals.filter(row => row.day === shiftDay(day, -1))
                .map(row => ({ ...row, day, id: ++next.current })) : await api<Meal[]>("/api/meals/copy", { day });
            setData(state => ({ ...state, meals: [...state.meals, ...copied] }));
        });
    }

    function remove(kind: keyof Diary, id: number) {
        if (!confirm(t("Usunąć ten wpis?"))) return;
        return run(async () => {
            if (!guest) await api(path(kind) + "/" + id, undefined, "DELETE");
            setData(state => ({
                ...state,
                ...(kind === "plans" && { schedule: state.schedule.filter(entry => entry.planId !== id) }),
                [kind]: state[kind].filter(item => item.id !== id)
            }));
        });
    }

    function saveWorkout(settings: WorkoutSettings) {
        return run(async () => {
            if (!guest) await api("/api/sets/workout", settings, "PUT");
            setData(state => ({ ...state, sets: updateWorkout(state.sets, settings) }));
        });
    }

    function finishWorkout(workoutId: string, day: string, seconds: number, bodyKg?: number | null) {
        return run(async () => {
            const records = guest ? localRecords(data.sets, workoutId, day)
                : await api<RecordLoad[]>("/api/sets/finish", { workoutId, day, seconds, bodyKg });
            setCompleted({ workoutId, day, records: records ?? [] });
            setData(state => ({
                ...state,
                sets: state.sets.map(item => item.workoutId === workoutId && item.day === day
                    ? { ...item, bodyKg: bodyKg ?? item.bodyKg, durationSeconds: seconds } : item)
            }));
        });
    }

    function saveGoals(input: Goals) {
        return run(async () => {
            setGoals(guest ? input : await api<Goals>("/api/goals", input));
        });
    }

    function saveMovement(day: string, value: Movement | null) {
        return run(async () => {
            if (value) await api("/api/movement", value, "PUT");
            else await api("/api/movement?day=" + day, undefined, "DELETE");
        });
    }

    return { data, goals, saveMovement, completed, setCompleted, activityInput, setActivityInput, guest, saveGoals, saveWorkout, finishWorkout, busy, ready, error, load, add, edit, copy, remove, populate, expire };
}

export type Journal = ReturnType<typeof useDiary>;
