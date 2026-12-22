import { afterEach, expect, it, vi } from "vitest";
import { allowed, preferences } from "./device";

afterEach(() => vi.unstubAllGlobals());

it("leaves optional storage off when the browser denies access", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error(); } });
    expect(allowed("settings")).toBe(false);
    expect(allowed("offline")).toBe(false);
});

it("stores only the requested preferences and erases them upon withdrawal", () => {
    const values = new Map<string, string>();
    vi.stubGlobal("localStorage", {
        getItem: (key: string) => values.get(key),
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key)
    });
    vi.stubGlobal("document", { documentElement: { lang: "pl", dataset: { theme: "night" } } });
    expect(allowed("settings")).toBe(false);
    preferences(true);
    expect(allowed("settings")).toBe(true);
    expect(allowed("offline")).toBe(false);
    expect(values.get("journal-language")).toBe("pl");
    expect(values.get("journal-theme")).toBe("night");
    preferences(false);
    expect(values.size).toBe(0);
});
