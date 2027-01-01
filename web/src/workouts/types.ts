export const workoutLabels = {
    FBW: "FBW", UPPER: "Góra", LOWER: "Dół", PUSH: "Push", PULL: "Pull", LEGS: "Nogi", OTHER: "Inny"
};

export type WorkoutType = keyof typeof workoutLabels;
export type WorkoutCategory = WorkoutType | null;
export const workoutTypes = Object.keys(workoutLabels) as WorkoutType[];

export function isWorkoutType(value: unknown): value is WorkoutType {
    return typeof value === "string" && Object.hasOwn(workoutLabels, value);
}

// Adult Compendium 07040, 11600 and 17151. Proxies for activity between sets.
export const breakLabels = { STILL: "Stanie", LIGHT: "Lekki ruch", WALK: "Wolny marsz" };
export type RestMode = keyof typeof breakLabels;
export const breakModes = Object.keys(breakLabels) as RestMode[];
export type WorkoutSettings = {
    workoutId: string; day: string; workoutType: WorkoutCategory; intensity?: Level; vigorous: boolean; restMode?: RestMode; seconds?: number;
};

export function updateWorkout<T extends { day: string; workoutId?: string | null }>(rows: T[], settings: WorkoutSettings): T[] {
    return rows.map(row => row.day === settings.day && row.workoutId === settings.workoutId
        ? { ...row, workoutType: settings.workoutType, ...effortFields(level(settings)),
            ...(settings.restMode && { restMode: settings.restMode }),
            ...(settings.seconds != null && { durationSeconds: settings.seconds }) } : row);
}

export const levels = { low: "Niska", regular: "Umiarkowana", high: "Wysoka", peak: "Bardzo wysoka" };
export type Level = keyof typeof levels;
export const options = Object.keys(levels) as Level[];
export function level(row?: { intensity?: Level; vigorous?: boolean }): Level {
    return row?.intensity && Object.hasOwn(levels, row.intensity) ? row.intensity : row?.vigorous ? "high" : "regular";
}
export function effortFields(intensity: Level) {
    return { intensity, vigorous: intensity === "high" || intensity === "peak" };
}

// Adult Compendium 02054/02050. Low is a proxy. No generic lifting code above 6.
export const timedMet = { low: 3, regular: 3.5, high: 6, peak: 6 };
