import { describe, expect, it } from "vitest";
import { BodyData, bmi, bmiCategory, categoryAt, energy, nextMeal, waterEstimate, measuredPace, paceOptions, weightPlan } from "./goals";

const adult: BodyData = { sex: "male", age: 25, heightCm: 180, weightKg: 80, targetKg: 80, activity: 1.4 };
const now = new Date(2026, 0, 5, 15, 30);
const lunch = { day: "2026-01-05", eatenAt: "12:15", category: "lunch" } as const;

describe("cele", () => {
    it("oblicza BMI na podstawie centymetrów i kilogramów", () => {
        expect(bmi(180, 81)).toBeCloseTo(25);
    });

    it.each([
        [18.49, "Niedowaga"], [18.5, "W normie"], [24.999, "W normie"],
        [25, "Nadwaga"], [29.99, "Nadwaga"], [30, "Otyłość I stopnia"],
        [35, "Otyłość II stopnia"], [40, "Otyłość III stopnia"]
    ] as const)("klasyfikuje BMI %s", (value, label) => {
        expect(bmiCategory(value)?.label).toBe(label);
    });

    it("nie interpretuje niepełnych danych", () => {
        expect(bmiCategory(bmi(0, 60))).toBeNull();
        expect(bmiCategory(bmi(180, 0))).toBeNull();
    });

    it("oblicza utrzymanie i oba kierunki zmiany masy", () => {
        expect(energy(adult)).toEqual({ resting: 1805, maintenance: 2527, adjustment: 0, target: 2527 });
        expect(energy({ ...adult, targetKg: 85 }).target).toBe(2827);
        expect(energy({ ...adult, targetKg: 78 }).target).toBe(2227);
        expect(energy({ ...adult, sex: "female", activity: 1.6 }).target).toBe(2622);
    });

    it("uwzględnia wybrane tempo w obu kierunkach", () => {
        expect(energy({ ...adult, targetKg: 85, weeklyGrams: 250 }).target).toBe(2802);
        expect(energy({ ...adult, targetKg: 75, weeklyGrams: 500 }).target).toBe(1977);
        expect(energy({ ...adult, weeklyGrams: 250 }).adjustment).toBe(0);
        expect(energy({ ...adult, weightKg: 60, targetKg: 59, age: 70, weeklyGrams: 500 }).target).toBeNull();
        expect(paceOptions(true).at(-1)).toBe(400);
        expect(paceOptions(false).at(-1)).toBe(500);
    });

    it("liczy czas od daty planu i zaokrągla do pełnego dnia", () => {
        expect(weightPlan({ ...adult, targetKg: 85, weeklyGrams: 250, paceStart: "2026-03-01" }))
            .toEqual({ duration: "20 tyg.", end: "2026-07-19", pace: "+0,25 kg/tydz." });
        expect(weightPlan({ ...adult, targetKg: 79.9, weeklyGrams: 300, paceStart: "2026-03-29" })?.end)
            .toBe("2026-04-01");
        expect(weightPlan(adult)).toBeNull();
    });

    it("porównuje odległe pomiary bez wpływu zmiany czasu", () => {
        const first = { day: "2026-03-22", id: 1, kg: 80 };
        expect(measuredPace([first, { day: "2026-04-05", id: 2, kg: 79 }])).toEqual({ days: 14, kg: -0.5 });
        expect(measuredPace([first, { day: "2026-03-23", id: 2, kg: 79 }])).toBeNull();
        expect(measuredPace([first, { day: "2026-05-01", id: 2, kg: 79 }])).toBeNull();
    });

    it("pomija zbyt niski wynik lub wagę docelową", () => {
        expect(energy({ ...adult, targetKg: 55 }).target).toBeNull();
        expect(energy({ ...adult, age: 65, sex: "female", heightCm: 155, weightKg: 53, targetKg: 51 }).target).toBeNull();
    });

    it("ogranicza propozycję wody do domyślnego zakresu", () => {
        expect([55, 85, 140].map(waterEstimate)).toEqual([1500, 1700, 2000]);
    });
});

describe("pory posiłków", () => {
    it("przyjmuje ostatnią godzinę, pomijając wpisy z przyszłości i bez godziny", () => {
        const meals = [lunch, { ...lunch, eatenAt: "08:00" }, { ...lunch, eatenAt: "16:00" }, { ...lunch, eatenAt: null }];
        expect(nextMeal(meals, now)).toEqual({ last: lunch, window: "15:15–16:15", passed: false });
    });

    it("rozróżnia daty, także po północy", () => {
        expect(nextMeal([lunch], new Date(2026, 0, 6, 0, 0))).toBeNull();
        expect(nextMeal([{ ...lunch, eatenAt: null }], now)).toBeNull();
        expect(nextMeal([lunch], new Date(2026, 0, 5, 17))?.passed).toBe(true);
    });

    it("pomija kolację i godziny przechodzące na następny dzień", () => {
        expect(nextMeal([{ ...lunch, category: "dinner" }], now)?.window).toBeNull();
        expect(nextMeal([{ ...lunch, eatenAt: "20:05" }], new Date(2026, 0, 5, 21))?.window).toBeNull();
    });

    it("podpowiada kategorię z godziny", () => {
        expect(["07:00", "10:00", "12:00", "16:00", "19:00"].map(categoryAt))
            .toEqual(["breakfast", "brunch", "lunch", "snack", "dinner"]);
    });
});
