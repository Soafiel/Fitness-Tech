import { describe, expect, it } from "vitest";
import { csv, period, report } from "./reports";
import { sampleDiary, shiftDay } from "./sample";
import { empty } from "./domain";

describe("raporty dziennika", () => {
    it("wyznacza tydzień od poniedziałku do niedzieli niezależnie od roku", () => {
        expect(period("2026-01-04", false)).toEqual({ start: "2025-12-29", end: "2026-01-04" });
    });

    it("obsługuje miesiące przestępne i zmianę czasu", () => {
        expect(period("2024-02-14", true)).toEqual({ start: "2024-02-01", end: "2024-02-29" });
        expect(shiftDay("2026-03-29", 1)).toBe("2026-03-30");
    });

    it("wylicza średnią tylko z dni z wpisami", () => {
        const data = sampleDiary("2026-01-10");
        const result = report(data, "2026-01-10", "2026-01-15");
        expect(result.days).toBe(1);
        expect(result.volume).toBe(480);
        expect(result.average).toBe(428);
        expect(report(empty, "2026-01-10", "2026-01-15").average).toBeNull();
    });

    it("cytuje nazwy z separatorami i chroni arkusz przed formułami", () => {
        const data = sampleDiary("2026-01-10");
        data.meals.at(-1)!.name = '=SUM(1;2)"';
        const text = csv(report(data, "2026-01-10", "2026-01-10"));
        expect(text).toContain("'=SUM(1;2)");
        expect(text.split("\r\n")).toHaveLength(5);
    });
});
