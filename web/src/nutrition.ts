import { t } from "./i18n";
import { Macro, Recipe, Meal, Nutrition, macroLabels } from "./domain";

export const macros = Object.keys(macroLabels) as Macro[];
export const nutrients = ["calories", ...macros] as const;
export type Nutrient = typeof nutrients[number];

export type Product = Nutrition & {
    name: string;
    brand: string;
    barcode: string;
    unit: Meal["unit"];
    serving: number | null;
    search: string;
    title: string;
};

export type Portion = Nutrition & Pick<Meal, "name" | "grams">;

function normalize(text: string) {
    return text.toLowerCase().replaceAll("ł", "l").normalize("NFD").replace(/\p{M}/gu, "")
        .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function optional(text: string) {
    return text === "-" || !text ? null : Number(text);
}

export function parseCatalog(text: string): Product[] {
    const rows = text.trim().split(/\r?\n/);
    if (!rows.shift()?.startsWith("code\tname\tbrand")) throw new Error(t("Nieprawidłowy katalog."));
    return rows.map(row => {
        const [barcode, name, label, serving, unit, kcal, protein, carbs, fat, sugars, saturatedFat, fiber] = row.split("\t");
        const brand = label === "-" ? "" : label;
        const title = normalize(name);
        return {
            name, brand, barcode, unit: unit === "ml" ? "ml" : "g", serving: optional(serving),
            calories: Number(kcal), protein: optional(protein), carbs: optional(carbs), fat: optional(fat),
            sugars: optional(sugars), saturatedFat: optional(saturatedFat), fiber: optional(fiber),
            title, search: title + " " + normalize(brand) + " " + barcode
        };
    });
}

let catalog: Promise<Product[]> | undefined;

export function loadCatalog() {
    catalog ??= fetch("/data/produkty-pl.tsv")
        .then(response => response.text()).then(parseCatalog)
        .catch(() => {
            catalog = undefined;
            throw new Error(t("Nie udało się otworzyć bazy produktów. Odśwież stronę."));
        });
    return catalog;
}

export function searchProducts(products: Product[], query: string) {
    const key = normalize(query);
    if (!key) return products;
    const words = key.split(" ");
    const exact: Product[] = [];
    const prefix: Product[] = [];
    const rest: Product[] = [];
    for (const product of products) {
        if (key === product.barcode || key === product.title) exact.push(product);
        else if (product.title.startsWith(key)) prefix.push(product);
        else if (words.every(word => product.search.includes(word))) rest.push(product);
    }
    return [...exact, ...prefix, ...rest];
}

export function round(value: number) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function scale(base: Nutrition, amount: number, original: number): Nutrition {
    const result = {} as Nutrition;
    for (const key of nutrients) {
        const value = base[key];
        if (value !== null) result[key] = round(value * amount / original);
        else if (key !== "calories") result[key] = null;
    }
    return result;
}

export function summary(items: Nutrition[]) {
    const totals = {} as Nutrition;
    const partial = new Set<Nutrient>();
    for (const key of nutrients) {
        const values = items.map(item => item[key]).filter(value => value != null);
        if (values.length < items.length) partial.add(key);
        if (values.length === 0 && items.length && key !== "calories") totals[key] = null;
        else totals[key] = round(values.reduce((sum, value) => sum + value, 0));
    }
    return { totals, partial };
}

export function serving(recipe: Pick<Recipe, "ingredients" | "portions" | "yieldGrams" | "name">) {
    const { name, ingredients, portions, yieldGrams } = recipe;
    const values: Nutrition = { calories: 0, protein: null, carbs: null, fat: null, sugars: null, saturatedFat: null, fiber: null };
    for (const key of nutrients) {
        if (ingredients.every(item => item[key] !== null)) {
            const total = ingredients.reduce((sum, item) => sum + (item[key] ?? 0) * item.amount, 0);
            values[key] = round(total / (100 * portions));
        }
    }
    return { ...values, name, grams: round(yieldGrams / portions) };
}
