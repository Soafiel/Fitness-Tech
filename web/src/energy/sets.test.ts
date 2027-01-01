import { describe, expect, it } from "vitest";
import { english } from "../english";
import { approx, extraNames, profileNames, setEnergy, suggestions } from "./sets";

const row = { day: "2026-12-28", exercise: "Wyciskanie na ławce", id: 1, kg: 80, reps: 8 };

describe("Koszt serii", () => {
    it("rozpoznaje podpowiedzi po polsku i angielsku", () => {
        for (const name of profileNames) {
            for (const exercise of [name, english[name]]) {
                expect(setEnergy([{ ...row, exercise }], 80)!.items[0].met).toBe(false);
            }
        }
        expect(suggestions("sciag")).toContain("Ściąganie drążka");
    });
    it("grupuje serie jednego ćwiczenia i sumuje przed zaokrągleniem", () => {
        const second = { ...row, exercise: " WYCISKANIE NA ŁAWCE ", id: 2, reps: 6 };
        const items = [row, second, { ...row, exercise: "Przysiad", id: 3 }];
        const result = setEnergy(items, 80)!;
        expect(result.items).toHaveLength(2);
        expect(result.items[0]).toMatchObject({ reps: 14, sets: 2, met: false });
        expect(result.items[1].met).toBe(true);
        expect(result.total).toBeCloseTo(result.items[0].kcal + result.items[1].kcal);
    });
    it("oddziela treningi i bierze pod uwagę pomiar 1RM", () => {
        const max = { ...row, kg: 100, reps: 1, testedMax: true, id: 2 };
        const result = setEnergy([row, max], 78.67, undefined, [row])!;
        expect(result.total).toBeCloseTo((11.41 - 78.67 / 60) * 8 * 0.44 / 8.64 * (0.5 + 80 / 158.67));
        expect(result.items[0].sets).toBe(1);
    });
    it("korzysta z wyników Pythona i uzupełnia brakujące serie lokalnie", () => {
        const other = { ...row, exercise: "Własne ćwiczenie", id: 2 };
        const result = setEnergy([row, other], 85, { 1: { perKg: 0.1, method: "profile" } })!;
        expect(result.items[0].kcal).toBeCloseTo(8.5 * (0.5 + 80 / 165));
        expect(result.items[1].kcal).toBeCloseTo(85 * 2.5 * 8 * 4 / 3600 * (0.5 + 80 / 165));
    });
    it("nie miesza półprzysiadu z pełnym przysiadem i nie zgaduje nieznanych nazw", () => {
        for (const exercise of ["Półprzysiad", "POLPRZYSIAD", "half-squat", "Ściąganie drążka"]) {
            expect(setEnergy([{ ...row, exercise }], 70)!.items[0].met).toBe(false);
        }
        for (const exercise of ["Przysiad ze sztangą", "Wyciskanie nad głowę", "Moje ćwiczenie"]) {
            expect(setEnergy([{ ...row, exercise }], 70)!.items[0].met).toBe(true);
        }
    });
    it("bez 1RM dla bardzo długiej serii stosuje MET i wymaga masy ciała", () => {
        expect(setEnergy([{ ...row, reps: 18 }], 80)!.items[0].met).toBe(true);
        expect(setEnergy([row], null)).toBeNull();
        expect(setEnergy([], 80)).toBeNull();
        expect(approx(0.25)).toBe("< 1 kcal");
    });
});

it("uses intensity for MET sets without counting effort twice for a %1RM profile", () => {
    const vigorous = { ...row, vigorous: true };
    expect(setEnergy([vigorous], 80)!.total).toBe(setEnergy([row], 80)!.total);
    const rdl = { ...vigorous, exercise: "Rumuński martwy ciąg (RDL)" };
    const rates = { 1: { perKg: 4 * 8 * 4 / 3600, method: "met" as const } };
    expect(setEnergy([rdl], 80, rates)!.total).toBeCloseTo(80 * 4.5 * 8 * 4 / 3600);
    expect(setEnergy([rdl], 80)!.total).toBeCloseTo(setEnergy([rdl], 80, rates)!.total);
});

it("keeps earlier session estimates stable after a later set and measured maximum", () => {
    const am = { ...row, kg: 60, workoutId: "morning" };
    const pm = { ...row, kg: 95, workoutId: "evening" };
    const baseline = setEnergy([am], 80);
    expect(setEnergy([am, pm], 80, undefined, [am])).toEqual(baseline);
    expect(setEnergy([am, { ...pm, reps: 1, testedMax: true }], 80, undefined, [am])).toEqual(baseline);
});

it("applies the load to every type of set without multiplying the cost of rest", () => {
    for (const exercise of [...profileNames, ...extraNames, "RDL", "Martwy ciąg", "Przysiady", "OHP", "Moje ćwiczenie"]) {
        const energy = (kg: number) => setEnergy([{ ...row, exercise, kg, durationSeconds: 600 }], 80)!;
        expect(energy(100).series).toBeGreaterThan(energy(40).series);
        expect(approx(energy(100).series, String)).not.toBe(approx(energy(40).series, String));
        expect(energy(100).rest).toBe(energy(40).rest);
    }
});

it("increases set kcal for a fixed 1RM, including the edges of the sampled range", () => {
    for (const exercise of profileNames) {
        const max = { ...row, exercise, kg: 100, reps: 1, testedMax: true, id: 2 };
        let previous = 0;
        for (const kg of [5, 11, 12, 14, 16, 20, 24, 50, 80, 90, 95]) {
            const set = { ...row, kg, exercise };
            const kcal = setEnergy([set, max], 80, undefined, [set])!.series;
            expect(kcal, exercise + " " + kg).toBeGreaterThan(previous);
            previous = kcal;
        }
    }
});

it("applies the correction once per set for API rates, long sets and weighted pull-ups", () => {
    for (const method of ["met", "profile"] as const) {
        const rates = { 1: { method, perKg: 0.05 } };
        const kcal = (kg: number) => setEnergy([{ ...row, kg }], 80, rates)!.series;
        expect(kcal(80)).toBeCloseTo(4);
        expect(kcal(100)).toBeCloseTo(4 * (0.5 + 100 / 180));
    }
    const long = (kg: number) => setEnergy([{ ...row, kg, reps: 20 }], 80)!.series;
    expect(long(60)).toBeGreaterThan(long(30));
    const pull = { ...row, exercise: "Podciąganie" };
    const label = (kg: number) => approx(setEnergy([{ ...pull, kg }], 80)!.series, String);
    expect(label(90)).not.toBe(label(80));
    const combined = setEnergy([pull, { ...pull, kg: 90 }], 80)!;
    const base = 80 * (3.8 - 1) * 32 / 3600;
    expect(combined.series).toBeCloseTo(base + base * (0.5 + 90 / 170));
});
