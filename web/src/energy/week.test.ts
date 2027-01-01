import { expect, it } from "vitest";
import { asInput, chart, localRecords, manualMovement, weekDates, weekStats } from "./week";
import { inputsFor } from "./estimate";
import { checkDuration, extraNames, setEnergy } from "./sets";
import { effortFields, level, options } from "../workouts/types";
import { parsePlan, serializePlan } from "../planTransfer";

const day = "2027-01-01";
const draft = { ...inputsFor(day), steps: "6000", workoutSteps: "600", kg: "80", minutes: "45" };
const set = { exercise: "RDL", workoutId: "a", day, reps: 10, kg: 55 };

it("starts on Monday across year and daylight saving boundaries", () => {
    expect(weekDates(day).at(0)).toBe("2026-12-28");
    expect(weekDates(day).at(-1)).toBe("2027-01-03");
    expect(weekDates("2026-03-29").at(0)).toBe("2026-03-23");
});

it("counts each session once, preserving raw steps but deducting overlap from kcal", () => {
    const rows = weekStats([set, set, { ...set, workoutId: "b" }], [], draft);
    expect(rows[4]).toMatchObject({ steps: 6000, workouts: 2, kcal: 144 + 10 });
    expect(chart(rows, "workouts").total).toBe(2);
    expect(rows[5].workouts).toBeNull();
    expect(chart(rows, "kcal").bars[4].percent).toBe(100);
    expect(weekStats([], [], draft)[4].workouts).toBe(1);
});

it("does not turn a missing step count into zero or add sensor and manual readings", () => {
    const empty = inputsFor(day);
    expect(chart(weekStats([], [], empty), "steps").total).toBeNull();
    expect(manualMovement(empty, 80, false)).toBeNull();
    expect(manualMovement({ ...empty, kg: "75" }, 80, false)?.steps).toBeNull();
    expect(manualMovement({ ...draft, workoutSteps: "6100" }, 80, false)).toBeNull();
    expect(manualMovement({ ...draft, kg: "999" }, 80, false)).toBeNull();
    const sensors = { [day]: 3000, "2026-12-31": 4000 };
    expect(chart(weekStats([], [], draft, 80, undefined, undefined, sensors), "steps").total).toBe(10000);
});

it("reads saved days and ignores redundant manual minutes", () => {
    const data = manualMovement({ ...draft, ...effortFields("peak") }, 70, true)!;
    expect(data.minutes).toBeNull();
    expect(asInput(day, [data])).toMatchObject({ intensity: "peak", kg: "80", steps: "6000" });
    const rows = weekStats([], [data], inputsFor("2027-01-02"), 60);
    expect(rows[4].kcal).toBe(144);
});

it("compares best load with earlier sessions and does not award a first or tied record", () => {
    const previous = { ...set, workoutId: "old", kg: 50 };
    const next = { ...set, kg: 65 };
    expect(localRecords([previous, set, next], "a", day)).toEqual([{ exercise: "RDL", kg: 65, previous: 50 }]);
    expect(localRecords([set], "a", day)).toEqual([]);
    expect(localRecords([{ ...previous, kg: 55 }, set], "a", day)).toEqual([]);
});

it("handles all four levels in imported plans and supports old files", () => {
    for (const intensity of options) {
        const plan = { name: "Program", id: 8, ...effortFields(intensity), exercises: [{ ...set, sets: 2 }] };
        expect(level(parsePlan(serializePlan(plan)))).toBe(intensity);
        expect(() => parsePlan(serializePlan(plan).replace(intensity, "max!"))).toThrow();
    }
    expect(level({ vigorous: true })).toBe("high");
    expect(level({ vigorous: false })).toBe("regular");
});

it("uses separate MET profiles for calisthenics and separates high from peak lifting", () => {
    for (const exercise of extraNames) {
        const values = options.map(intensity => setEnergy([{ ...set, exercise, kg: 80, intensity }], 80)!);
        expect(values.every(v => !!v.items[0].muscles)).toBe(true);
        expect(values[3].total).toBeCloseTo(80 * (7.5 - 1) * 40 / 3600);
        expect(new Set(values.map(v => v.total)).size).toBe(4);
    }
    expect(setEnergy([{ ...set, intensity: "peak" }], 80)!.total).toBeGreaterThan(setEnergy([{ ...set, intensity: "high" }], 80)!.total);
    expect(checkDuration(3000, 176)).toBe(true);
    expect(checkDuration(3000, 400)).toBe(false);
});

it("freezes the mass of each completed workout and does not invent a missing historical weight", () => {
    const past = { ...set, day: "2026-12-31", durationSeconds: 1800, bodyKg: 80 };
    const kcal = (kg: number) => weekStats([past], [], inputsFor(day), kg)[3].kcal;
    expect(kcal(80)).toBeGreaterThan(0);
    expect(kcal(85)).toBe(kcal(80));
    expect(weekStats([{ ...past, bodyKg: undefined }], [], inputsFor(day), 85)[3].kcal).toBeNull();
    const lighter = { ...past, bodyKg: 60, workoutId: "b" };
    const expected = setEnergy([past], 80)!.total + setEnergy([lighter], 60)!.total;
    expect(setEnergy([past, lighter], 120)!.total).toBeCloseTo(expected);
    expect(weekStats([past, lighter], [], inputsFor(day), 120)[3].kcal).toBe(Math.round(expected));
});

it("does not award load records for increases in body mass", () => {
    for (const exercise of [...extraNames, "Push-ups", "Podciąganie na drążku"]) {
        const first = { ...set, exercise, kg: 80 };
        const second = { ...first, workoutId: "b", kg: 81 };
        expect(localRecords([first, second], "b", day)).toEqual([]);
    }
});
