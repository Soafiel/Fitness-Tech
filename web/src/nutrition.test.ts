import { serving } from "./nutrition";
import { describe, expect, it } from "vitest";
import { parseCatalog, scale, searchProducts, summary } from "./nutrition";

const data = [
    "code\tname\tbrand\tserving\tunit\tcalories\tprotein\tcarbs\tfat\tsugars\tsaturatedFat\tfiber",
    "5900531000010\tSerek Wiejski\tPiątnica\t200\tg\t97\t11\t2\t5\t1.5\t3.5\t0.4",
    "12345678\tPróba\tŁódź\t-\tml\t55\t3.5\t4\t2.5\t0\t-\t-"
].join("\n");

describe("baza produktów", () => {
    const entries = parseCatalog(data);

    it("wyszukuje bez polskich znaków oraz po kodzie", () => {
        expect(searchProducts(entries, "piatnica wiejski")[0].barcode).toBe("5900531000010");
        expect(searchProducts(entries, "lodz")[0].unit).toBe("ml");
        expect(searchProducts(entries, "12345678")[0].name).toBe("Próba");
    });

    it("przelicza każdy składnik z 100 g i z porcji AI", () => {
        const serving = scale(entries[0], 150, 100);
        expect(serving).toEqual({ calories: 145.5, protein: 16.5, carbs: 3, fat: 7.5, sugars: 2.25, saturatedFat: 5.25, fiber: 0.6 });
        expect(scale(serving, 300, 150).protein).toBe(33);
    });

    it("odróżnia niepełne dane od zera", () => {
        const { totals, partial } = summary(entries);
        expect(totals.protein).toBe(14.5);
        expect(totals.calories).toBe(152);
        expect(partial.has("fiber")).toBe(true);
        expect(partial.has("sugars")).toBe(false);
        expect(summary([entries[1]]).totals.fiber).toBeNull();
        expect(scale(entries[1], 120, 100).sugars).toBe(0);
        expect(summary([]).totals.fat).toBe(0);
    });
});

it("divides recipe nutrients by servings and preserves unknown macros", () => {
    const milk = { name: "Milk", unit: "ml" as const, amount: 200, calories: 60, protein: 3, fat: 3, carbs: 5, sugars: 4, saturatedFat: 2, fiber: 0 };
    const oats = { ...milk, name: "Oats", unit: "g" as const, amount: 50, calories: 360, protein: 12, sugars: null };
    const result = serving({ name: "Porridge", portions: 2, yieldGrams: 240, ingredients: [milk, oats] });
    expect(result.grams).toBe(120);
    expect(result.calories).toBe(150);
    expect(result.protein).toBe(6);
    expect(result.sugars).toBeNull();
});
