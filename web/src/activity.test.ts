import { describe, expect, it } from "vitest";
import { activityDays, durationLabel, lastRecord, macroTargets, monday, recentProducts, repeatPlan, workouts } from "./activity";
import { sampleDiary } from "./sample";
import { elapsedMs } from "./stopwatch";
import { parsePlan, serializePlan } from "./planTransfer";

const row = { day: "2026-03-29", id: 1, exercise: "Row", kg: 55, reps: 6, workoutId: "a" };

describe("training log", () => {
    it("keeps workouts on the same day separate and groups older entries", () => {
        const groups = workouts([row, { ...row, id: 2, workoutId: "b" }, { ...row, id: 3, workoutId: null },
            { ...row, id: 4, workoutId: null }]);
        expect(groups.map(item => item.entries.length)).toEqual([2, 1, 1]);
        expect(groups[0].volume).toBe(660);
    });

    it("keeps the original set order and individual loads when repeating", () => {
        const plan = repeatPlan([row, row, { ...row, kg: 60 }, row], "Repeat");
        expect(plan.exercises.map(item => [item.kg, item.sets])).toEqual([[55, 2], [60, 1], [55, 1]]);
    });

    it("uses the last increase and ignores a tied record", () => {
        expect(lastRecord([row, { ...row, exercise: " ROW ", id: 2 }])?.id).toBe(1);
    });

    it("keeps calendar weeks aligned across daylight saving changes", () => {
        expect(monday(row.day)).toBe("2026-03-23");
        const days = activityDays([row, row], "2026-03-30");
        expect(days).toHaveLength(91);
        expect(days.at(-8)).toMatchObject({ day: row.day, count: 2, level: 1 });
        expect(days.at(-1)?.day).toBe("2026-04-05");
    });

    it("excludes pauses from total time", () => {
        const paused = { id: "a", day: row.day, elapsed: 5000, started: null };
        expect(elapsedMs(paused, 100000)).toBe(5000);
        expect(elapsedMs({ ...paused, started: 10000 }, 15000)).toBe(10000);
        expect(durationLabel(3723)).toBe("01:02:03");
    });
});

describe("nutrition", () => {
    it("calculates kcal shares and rounds grams once", () => {
        expect(macroTargets(2000)).toEqual({ protein: 100, carbs: 250, fat: 67 });
    });

    it("reuses the newest portion for each barcode and skips meals without one", () => {
        const meal = sampleDiary().meals[0];
        expect(recentProducts([meal, { ...meal, barcode: "123", id: 1 }, { ...meal, barcode: "123", id: 2, grams: 42 }]))
            .toMatchObject([{ id: 2, grams: 42 }]);
    });
});

describe("plan transfer", () => {
    const plan = sampleDiary().plans[0];
    it("round trips all exercises without the account or plan identifier", () => {
        expect(parsePlan(serializePlan(plan))).toEqual({ name: plan.name, workoutType: "UPPER", exercises: plan.exercises });
    });
    it.each(["{}", "{", '{"version":1,"name":"X","exercises":[]}', serializePlan(plan).replace('"sets": 3', '"sets": 500')])("rejects malformed or oversized plans", input => {
        expect(() => parsePlan(input)).toThrow();
    });
});

it("retains the type when repeating and sharing, and accepts older plans", () => {
    const plan = repeatPlan([{ ...row, workoutType: "PULL" }], "A");
    expect(plan.workoutType).toBe("PULL");
    expect(parsePlan(serializePlan(plan)).workoutType).toBe("PULL");
    expect(parsePlan(serializePlan({ ...plan, workoutType: null })).workoutType).toBeUndefined();
    expect(() => parsePlan(serializePlan(plan).replace("PULL", "bogus"))).toThrow();
});
