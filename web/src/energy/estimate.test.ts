import { dailyCalories } from "./sets";
import { describe, expect, it } from "vitest";
import { estimate, inputsFor, loggedSeconds } from "./estimate";

const day = "2026-12-28";
const defaults = inputsFor(day);

describe("Aktywne kalorie", () => {
    it("odejmuje metabolizm spoczynkowy dla marszu i ćwiczeń", () => {
        const input = { ...defaults, steps: "10000", minutes: "60", kg: "85" };
        expect(estimate(input, undefined, 0)).toMatchObject({ walking: 283, lifting: 213 });
        expect(estimate({ ...input, vigorous: true }, 80, 1200)).toMatchObject({ walking: 283, lifting: 340 });
    });
    it("uwzględnia zakończony trening tylko raz i tylko z właściwego dnia", () => {
        const row = { day, workoutId: "a", durationSeconds: 2400 };
        const seconds = loggedSeconds([row, row, { ...row, workoutId: "b", durationSeconds: 1200 },
            { ...row, day: "2026-12-27" }, { day, workoutId: "c" }, { ...row, workoutId: null }], day);
        expect(seconds).toBe(3600);
        expect(estimate(defaults, 80, seconds).lifting).toBe(200);
    });
    it("ręczne wartości zastępują odczyty, a zero jest poprawnym wpisem", () => {
        expect(estimate(defaults, 75, 3600, 6000).walking).toBe(150);
        expect(estimate({ ...defaults, steps: "0", minutes: "0" }, 75, 3600, 6000)).toMatchObject({ walking: 0, lifting: 0 });
        expect(estimate({ ...defaults, steps: "6000", kg: "80,5", minutes: "30" }, 90, 3600, 9000))
            .toMatchObject({ walking: 161, lifting: 101 });
    });
    it("nie przedstawia braku danych jako zera", () => {
        expect(estimate(defaults, 80, 0)).toMatchObject({ walking: null, lifting: null });
        expect(estimate(defaults, undefined, 3600, 5000)).toMatchObject({ walking: null, lifting: null });
    });
    it("odrzuca ujemne, błędne i zbyt duże wartości", () => {
        for (const steps of ["-1", "3,2", "1e3", "200001"]) expect(estimate({ ...defaults, steps }, 80, 0, 100).walking).toBeNull();
        for (const minutes of ["1441", "-1", "3.5"]) expect(estimate({ ...defaults, minutes }, 80, 60).lifting).toBeNull();
        for (const kg of ["0", "NaN", "401"]) expect(estimate({ ...defaults, kg }, 80, 3600).lifting).toBeNull();
    });
    it("resetuje ręczne dane następnego dnia", () => {
        const input = { ...defaults, steps: "8000", vigorous: true };
        expect(inputsFor(day, input)).toBe(input);
        expect(inputsFor("2026-12-29", input)).toMatchObject({ steps: "", vigorous: false });
    });
});

describe("Łącznie spalone kalorie", () => {
    const row = { day, id: 1, exercise: "Row", kg: 55, reps: 6, workoutId: "a" };
    const rates = { 1: { perKg: 0.1, method: "met" as const } };
    const series = 80 * 0.1 * (0.5 + 55 / 135);
    const timed = { ...row, workoutId: "b", durationSeconds: 3600 };
    function total(rows: (typeof row & { durationSeconds?: number })[], steps = "", minutes = "") {
        const input = { ...defaults, steps, minutes };
        return dailyCalories(rows, input, estimate(input, 80, loggedSeconds(rows, day)), rates).total;
    }
    it("uwzględnia przerwy tylko raz i tylko w sesji z czasem", () => {
        expect(total([timed, timed], "6000")).toBe(160 + Math.round(2 * series + 80 * 0.8 * (3600 - 48) / 3600));
        expect(total([timed, timed, row], "6000")).toBe(160 + Math.round(3 * series + 80 * 0.8 * (3600 - 48) / 3600));
        expect(total([row, { ...row, day: "2026-12-27" }])).toBe(Math.round(series));
    });
    it("respektuje ręczny czas, zero i brak danych", () => {
        expect(total([], "6000", "30")).toBe(160 + 100);
        expect(total([timed, row], "6000", "30")).toBe(160 + Math.round(2 * series + 80 * 0.8 * (3600 - 24) / 3600));
        expect(total([timed, row], "0", "0")).toBe(Math.round(2 * series + 80 * 0.8 * (3600 - 24) / 3600));
        expect(total([], "0", "0")).toBe(0);
        expect(total([], "6000")).toBe(160);
        expect(total([timed], "-2")).toBeNull();
        expect(total([], "", "abc")).toBeNull();
        expect(total([row], "", "abc")).toBe(Math.round(series));
        expect(total([])).toBeNull();
    });
});

it("oddziela treningi i pokazuje dokładnie wykonane serie RDL i siadów", () => {
    const row = { day, workoutType: "LEGS" as const, workoutId: "a", exercise: "RDL", kg: 60, reps: 8 };
    const rows = [row, row, { ...row, exercise: "Siady", kg: 80, reps: 10 },
        { ...row, workoutId: "b", vigorous: true, durationSeconds: 2400 }];
    const summary = dailyCalories(rows, defaults, estimate(defaults, 80, 2400));
    const [regular, high] = summary.sessions;
    expect(regular).toMatchObject({ sets: 3, reps: 26, volume: 1760, workoutType: "LEGS" });
    expect(regular.items[0].blocks).toEqual([{ count: 2, reps: 8, kg: 60 }]);
    expect(regular.kcal).toBeCloseTo(80 * 4 * (16 * (0.5 + 60 / 140) + 10) * 4 / 3600);
    expect(high.series).toBeCloseTo(80 * 4.5 * 8 * 4 / 3600 * (0.5 + 60 / 140));
    expect(high.restSeconds).toBe(2400 - 32);
    expect(high.kcal).toBeCloseTo(high.series + 80 * 0.8 * high.restSeconds / 3600);
    expect(summary.total).toBe(Math.round(regular.total + high.total));
    const missing = dailyCalories(rows, defaults, estimate(defaults, undefined, 0));
    expect(missing.sessions[0].volume).toBe(1760);
    expect(missing.total).toBeNull();
});

it("oddziela czas różnych sesji, nie dubluje czasu i po zakończeniu pokazuje ten sam wynik", () => {
    const row = { day, workoutId: "a", exercise: "RDL", kg: 55, reps: 10, restMode: "STILL" as const };
    const other = { ...row, workoutId: "b", durationSeconds: 100, restMode: "WALK" as const };
    const input = { ...defaults, steps: "6500", workoutSteps: "500" };
    const result = estimate(input, 90, 0);
    const live = dailyCalories([row, row, other], input, result, undefined, { id: "a", day, seconds: 200 });
    expect(live.sessions[0].restSeconds).toBe(120);
    expect(live.sessions[0].rest).toBeCloseTo(90 * 0.3 * 120 / 3600);
    expect(live.sessions[1].rest).toBeCloseTo(90 * 1.3 * 60 / 3600);
    const finished = { ...row, durationSeconds: 200 };
    expect(dailyCalories([finished, finished, other], input, result).total).toBe(live.total);
    expect(result.walking).toBe(180);
    expect(estimate({ ...input, workoutSteps: "7000" }, 90, 0).walking).toBeNull();
    expect(dailyCalories([{ ...row, durationSeconds: 10 }], input, result).sessions[0].rest).toBe(0);
});

it("zachowuje czas serii i procent 1RM zwrócony przez analitykę", () => {
    const row = { day, id: 8, workoutId: "a", exercise: "Wyciskanie na ławce", kg: 80, reps: 8, durationSeconds: 300 };
    const rates = { 8: { method: "profile" as const, perKg: 0.05, seconds: 25, relative: 80 } };
    const [session] = dailyCalories([row], defaults, estimate(defaults, 80, 0), rates).sessions;
    expect(session.restSeconds).toBe(275);
    expect(session.items[0].maxPercent).toBe(80);
    expect(session.items[0].muscles).toBe("Klatka piersiowa i triceps");
});
