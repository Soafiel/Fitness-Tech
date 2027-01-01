import { isWorkoutType, levels } from "./workouts/types";
import { Exercise, Plan } from "./domain";

export function serializePlan(plan: Plan) {
    return JSON.stringify({
        version: 1,
        name: plan.name,
        vigorous: plan.vigorous,
        intensity: plan.intensity,
        workoutType: plan.workoutType ?? undefined,
        exercises: plan.exercises.map(({ exercise, kg, reps, sets }) => ({ exercise, kg, reps, sets }))
    }, null, 4);
}

function validName(value: unknown): value is string {
    return typeof value === "string" && value.trim().length > 0 && value.length <= 80 && !/[\u0000-\u001f]/.test(value);
}

function validExercise(row: unknown): row is Exercise {
    if (!row || typeof row !== "object") return false;
    const item = row as Exercise;
    return validName(item.exercise) && Number.isInteger(item.sets) && item.sets >= 1 && item.sets <= 20
        && Number.isInteger(item.reps) && item.reps >= 1 && item.reps <= 100
        && Number.isFinite(item.kg) && item.kg >= 0.1 && item.kg <= 1000;
}

export function parsePlan(raw: string): Omit<Plan, "id"> {
    const data = JSON.parse(raw);
    if (data?.version !== 1 || (data.vigorous !== undefined && typeof data.vigorous !== "boolean")
        || (data.intensity !== undefined && (typeof data.intensity !== "string" || !Object.hasOwn(levels, data.intensity)))
        || (data.workoutType != null && !isWorkoutType(data.workoutType))
        || !validName(data.name) || !Array.isArray(data.exercises)
        || data.exercises.length < 1 || data.exercises.length > 30 || !data.exercises.every(validExercise)) {
        throw new Error("Invalid plan");
    }
    return {
        name: data.name.trim(),
        vigorous: data.vigorous,
        intensity: data.intensity,
        workoutType: data.workoutType,
        exercises: data.exercises.map(({ exercise, sets, reps, kg }: Exercise) => ({ exercise: exercise.trim(), sets, reps, kg }))
    };
}

export function downloadPlan(plan: Plan) {
    const url = URL.createObjectURL(new Blob([serializePlan(plan)], { type: "application/json" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "Fitness-Tech-" + plan.name.replace(/[^\p{L}\p{N}_.-]+/gu, "-") + ".json";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
