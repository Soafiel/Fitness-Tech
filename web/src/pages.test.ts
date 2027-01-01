import { afterEach, expect, it, vi } from "vitest";
import { pages, reportPeriod, trainingDay, workoutPage } from "./pages";
import { workouts } from "./activity";

const signal = new AbortController().signal;
const day = "2026-03-16";

function fixture(handler: (path: string, params: URLSearchParams) => unknown) {
    const fetch = vi.fn(async (url: string) => {
        const request = new URL(url, "http://localhost");
        return Response.json(handler(request.pathname, request.searchParams));
    });
    vi.stubGlobal("fetch", fetch);
    return fetch;
}

afterEach(() => vi.unstubAllGlobals());

it("stops if an outdated API keeps returning the first page", async () => {
    const fetch = fixture(() => Array.from({ length: 500 }, (_, i) => ({ day, id: 500 - i })));
    await expect(pages("sets", {}, signal)).rejects.toThrow("Nie udało się pobrać historii");
    expect(fetch).toHaveBeenCalledTimes(2);
});

it("reconstructs complete sessions when a page ends within a workout", async () => {
    const days = [day, ...Array.from({ length: 8 }, (_, i) => "2026-02-" + (28 - i))];
    const rows = Array.from({ length: 503 }, (_, index) => ({
        day, id: 503 - index, workoutId: index ? "one" : "two", kg: 5, reps: 2
    }));
    const requests = fixture((path, params) => {
        if (path === "/api/workout-days") return days;
        if (path === "/api/energy") return { 503: { method: "profile", perKg: 0.1 } };
        expect(params.get("from")).toBe(days[7]);
        expect(params.get("to")).toBe(day);
        if (!params.has("beforeId")) return rows.slice(0, 500);
        expect(params.get("beforeId")).toBe("4");
        expect(params.get("beforeDay")).toBe(day);
        return rows.slice(500);
    });
    const { value } = await workoutPage(day, "", signal);
    expect(requests).toHaveBeenCalledTimes(4);
    expect(value.rates?.[503].method).toBe("profile");
    expect(requests.mock.calls.map(([url]) => url)).toContain("/api/energy?days=" + days.slice(0, 8).join(","));
    expect(value.next).toBe(days[8]);
    expect(workouts(value.sets).map(group => group.volume)).toEqual([10, 5020]);
});

it("requests the selected date, last weight and prior loads in the workout tab", async () => {
    const requests = fixture((path, params) => {
        if (path.endsWith("/exercises")) expect(params.get("before")).toBe(day);
        else if (path === "/api/weights") expect([params.get("to"), params.get("limit")]).toEqual([day, "1"]);
        else expect([params.get("from"), params.get("to")]).toEqual([day, day]);
        return [];
    });
    await trainingDay(day, signal);
    expect(requests).toHaveBeenCalledTimes(3);
});

it("bounds all four report requests by the displayed period", async () => {
    const requests = fixture((_, params) => {
        expect(params.get("from")).toBe("2026-03-01");
        expect(params.get("to")).toBe("2026-03-31");
        return [];
    });
    await reportPeriod("2026-03-01", "2026-03-31", signal);
    expect(requests).toHaveBeenCalledTimes(4);
});

it("keeps the newest rows in chronological order for exercise calculations", async () => {
    const requests = fixture((_, params) => {
        expect(params.get("exercise")).toBe("Ławka + skos");
        const next = Number(params.get("beforeId") ?? 2000);
        return Array.from({ length: Number(params.get("limit")) }, (_, index) => ({ day, id: next - index - 1 }));
    });
    const rows = await pages("sets", { exercise: "Ławka + skos" }, signal, 750);
    expect(requests).toHaveBeenCalledTimes(2);
    expect(rows.length).toBe(750);
    expect(rows[0].id).toBe(1250);
    expect(rows.at(-1)?.id).toBe(1999);
});

it("filters both the page of dates and its sets by workout type", async () => {
    const requests: string[] = [];
    fixture((path, params) => {
        if (path === "/api/energy") return {};
        requests.push(path + "/" + params.get("workoutType"));
        return path === "/api/workout-days" ? [day] : [];
    });
    await workoutPage(day, "", signal, "LEGS");
    expect(requests).toEqual(["/api/workout-days/LEGS", "/api/sets/LEGS"]);
});
