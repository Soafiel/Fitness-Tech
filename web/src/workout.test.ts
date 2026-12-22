import { expect, it } from "vitest";
import { lastLoad } from "./workout";

it("remembers a working weight per exercise without using tests or future dates", () => {
    const row = { day: "2026-01-03", id: 1, exercise: "Row", kg: 55, reps: 8 };
    const history = [row, { ...row, id: 2, kg: 60 }, { ...row, id: 3, exercise: "Press" },
        { ...row, id: 4, kg: 85, testedMax: true }, { ...row, day: "2026-01-04", kg: 65 }];
    expect(lastLoad(history, " row ", row.day)).toBe(60);
    expect(lastLoad(history, "Press", row.day)).toBe(55);
    expect(lastLoad(history, "Bench", row.day)).toBeUndefined();
});
