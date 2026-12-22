import { describe, expect, it } from "vitest";
import { estimate, localDay, matches, ordered, portion } from "./domain";

describe("dziennik", () => {
    const entry = { id: 2, reps: 5, kg: 90, fatigue: 2, exercise: "Przysiad", day: "2025-01-03" };

    it("oblicza 1RM i zachowuje wynik pojedynczego powtórzenia", () => {
        expect(estimate(entry)).toBeCloseTo(105);
        expect(estimate({ ...entry, reps: 1 })).toBe(90);
    });

    it("przelicza kcal z etykiety na porcję", () => {
        expect(portion(150, 210)).toBe(315);
        expect(portion(50, 0)).toBe(0);
    });

    it("łączy nazwy niezależnie od wielkości liter", () => {
        expect(matches(" PRZYSIAD ", "Przysiad")).toBe(true);
    });

    it("sortuje wpisy według dnia i kolejności dodania", () => {
        const input = [entry, { ...entry, id: 1 }, { ...entry, day: "2025-01-01", id: 3 }];
        expect(ordered(input).map(item => item.id)).toEqual([3, 1, 2]);
        expect(input[0].id).toBe(2);
        expect(localDay(new Date(2025, 0, 1, 0, 10))).toBe("2025-01-01");
    });
});
