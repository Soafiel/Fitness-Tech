import { describe, expect, it } from "vitest";
import { Entry, estimate, methods } from "./domain";
import { calibrate, dailyBests, historyFor } from "./strength";

const row: Entry = { exercise: "Przysiad", kg: 90, reps: 3, rir: 2, id: 1, day: "2026-04-04" };
const test: Entry = { ...row, reps: 1, rir: 0, kg: 101.25, id: 2, testedMax: true };

describe("automatyczne 1RM", () => {
    it("porównuje trzy wzory przy uwzględnieniu zapasu", () => {
        expect(estimate(row)).toBeCloseTo(105);
        expect(estimate(row, "Brzycki")).toBeCloseTo(101.25);
        expect(estimate(row, "Lombardi")).toBeCloseTo(105.72, 2);
    });

    it("odróżnia pomiar od pojedynczego powtórzenia z zapasem", () => {
        for (const method of methods) {
            expect(estimate(test, method)).toBe(101.25);
            expect(estimate({ ...row, reps: 1 }, method)).toBeGreaterThan(90);
            expect(estimate({ ...row, reps: 11 }, method)).toBeNull();
        }
    });

    it("nie miesza ćwiczeń ani nie traktuje zwykłej serii jako pomiaru", () => {
        const sets = [row, test, { ...row, exercise: "Martwy ciąg" }];
        expect(calibrate(historyFor(sets, " PRZYSIAD "))).toEqual({ method: "Brzycki", samples: 1, tested: 101.25, error: 0 });
        expect(calibrate(historyFor(sets, "Martwy ciąg")).samples).toBe(0);
        expect(calibrate([row, { ...test, testedMax: false }]).tested).toBeNull();
    });

    it("pomija zbyt odległe pomiary i nie używa tej samej serii dwa razy", () => {
        const next = { ...test, day: "2026-04-11" };
        expect(calibrate([row, next]).samples).toBe(1);
        expect(calibrate([row, test, next]).samples).toBe(1);
        expect(calibrate([row, { ...test, day: "2026-04-12" }]).samples).toBe(0);
    });

    it("dopasowuje również Lombardiego i liczy ostatnie 12 porównań", () => {
        const sets = Array.from({ length: 14 }, (_, i) => {
            const day = "2026-04-" + String(i + 1).padStart(2, "0");
            return [{ ...row, day }, { ...test, kg: i < 2 ? 101.25 : 105.72, day }];
        }).flat();
        expect(calibrate(sets).method).toBe("Lombardi");
        expect(calibrate(sets).samples).toBe(12);
    });
});

describe("punkty wykresu ciężaru", () => {
    it("wybiera najcięższą serię na dzień, a przy remisie tę z większą liczbą powtórzeń", () => {
        const longer = { ...row, reps: 6, id: 4 };
        const before = { ...row, day: "2026-03-31", id: 3 };
        expect(dailyBests([row, before, longer, { ...row, kg: 80, reps: 10 }])).toEqual([before, longer]);
        expect(dailyBests([test, row])).toEqual([test]);
    });

    it("zostawia puste dni bez wpisów", () => {
        expect(dailyBests([])).toEqual([]);
        expect(dailyBests([row])).toEqual([row]);
    });
});
