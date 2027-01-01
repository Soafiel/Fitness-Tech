import { describe, expect, it } from "vitest";
import { estimate, inputsFor, loggedSeconds } from "./estimate";

const day = "2026-12-28";
const defaults = inputsFor(day);

describe("Aktywne kalorie", () => {
    it("odejmuje metabolizm spoczynkowy dla marszu i ćwiczeń", () => {
        const input = { ...defaults, steps: "10000", minutes: "60", kg: "85" };
        expect(estimate(input, undefined, 0)).toMatchObject({ walking: 283, lifting: 213 });
        expect(estimate({ ...input, vigorous: true }, 80, 1200)).toMatchObject({ walking: 283, lifting: 425 });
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
