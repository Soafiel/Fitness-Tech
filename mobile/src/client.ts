import type { WorkoutCategory, WorkoutSettings } from "../../web/src/workouts/types.ts";
import type { Week, Movement, RecordLoad } from "../../web/src/energy/week.ts";
import type { Rates } from "../../web/src/energy/sets.ts";
import { fromCatalogue, localDay, searchCatalogue, sessionCookie } from "./model.ts";
import type { Account, Diary, Entry, GuestBatch, Meal, Plan, Portion } from "./model.ts";

export type Challenge = { id: string; question: string | null; siteKey: string | null };
export type Action = "login" | "register" | "photo";
export type Prompt = (ticket: Challenge, action: Action) => Promise<string>;
export type PushStatus = { enabled: boolean; subscribed: boolean };
export type Transport = (url: string, init: RequestInit) => Promise<Pick<Response, "status" | "ok" | "headers" | "text">>;
export class Expired extends Error { }
const errors: Record<number, string> = {
    400: "Sprawdź wpisane dane lub kod.", 401: "Błędny login lub hasło.", 403: "Brak uprawnień.",
    404: "Brak danych. Spróbuj podać produkt ręcznie.", 409: "Ten wpis już istnieje.",
    410: "Kod wygasł.", 412: "Weryfikacja nie powiodła się. Spróbuj ponownie.",
    413: "Zdjęcie jest za duże.", 422: "Nie udało się potwierdzić danych.", 428: "Sprawdź aktualny regulamin.",
    429: "Osiągnięto limit. Spróbuj później.", 503: "Usługa jest wyłączona lub niedostępna."
};

export function createClient(base: string, transport: Transport, prompt: Prompt, initial = "", localCatalogue?: () => Promise<string>) {
    let session = initial;
    let closed = false;
    let catalogue: string | undefined;

    async function call<T>(path: string, data?: unknown, method = data === undefined ? "GET" : "POST", action?: Action): Promise<T> {
        if (closed) throw new Expired();
        if (!base) throw new Error("Połącz się z API, aby skorzystać z tej funkcji.");
        const headers: Record<string, string> = { "X-Journal": "1", "Content-Type": "application/json" };
        if (action) {
            const ticket = await call<Challenge>("/api/privacy/captcha", { action });
            headers["X-Captcha-Id"] = ticket.id;
            headers["X-Captcha-Response"] = await prompt(ticket, action);
        }
        if (closed) throw new Expired();
        if (session && path.startsWith("/api/")) headers.Cookie = "JSESSIONID=" + session;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 48000);
        try {
            const response = await transport(base + path, {
                method, headers, body: JSON.stringify(data), credentials: "omit", redirect: "error", signal: controller.signal
            }).catch(() => { throw new Error("Brak połączenia z API. Sprawdź adres i sieć."); });
            const text = await response.text();
            if (closed) throw new Expired();
            const next = sessionCookie(response.headers.get("set-cookie"));
            if (next && (path === "/api/privacy/captcha" || path === "/api/auth/login" || path === "/api/auth/verify")) session = next;
            if (response.status === 401 && action !== "login" && path !== "/api/auth/verify") throw new Expired();
            if (!response.ok) throw new Error(errors[response.status] || "Nie udało się wykonać operacji.");
            return (path.startsWith("/data/") ? text : text ? JSON.parse(text) : undefined) as T;
        } finally {
            clearTimeout(timer);
        }
    }

    async function products() {
        if (closed) throw new Expired();
        catalogue ??= await (localCatalogue ? localCatalogue() : call<string>("/data/produkty-pl.tsv"));
        return catalogue;
    }

    async function rows<T>(kind: string, day: string, filter = ""): Promise<T[]> {
        const result: T[] = [];
        let cursor = "";
        for (; ;) {
            const items = await call<(T & { id: number })[]>("/api/" + kind + "?from=" + day + "&to=" + day + "&limit=500" + filter + cursor);
            result.push(...items);
            if (items.length < 500) return result;
            cursor = "&beforeDay=" + day + "&beforeId=" + items[items.length - 1].id;
        }
    }

    return {
        base,
        session: () => session,
        version: async () => (await call<{ version: string }>("/api/privacy/info")).version,
        current: async () => {
            const account = await call<Account>("/api/auth/me");
            if (!account.workoutKey) throw new Expired();
            return account;
        },
        login: (login: string, password: string) => call<Account>("/api/auth/login", { login, password }, "POST", "login"),
        register: (email: string, nickname: string, password: string, termsVersion: string) =>
            call<{ challenge: string }>("/api/auth/register", { email, nickname, password, termsVersion }, "POST", "register"),
        verify: (challenge: string, code: string) => call<Account>("/api/auth/verify", { challenge, code }),
        consent: async (version: string, guest?: GuestBatch & { workoutKey: string }) => {
            const result = await call<{ batchId: string } | undefined>("/api/privacy/accept", { version, health: true, guest });
            if (guest && result?.batchId !== guest.batchId) throw new Error("Serwer nie potwierdził zapisu. Spróbuj ponownie.");
        },
        close: async () => {
            const pending = session ? call<void>("/api/auth/logout", {}).catch(() => undefined) : undefined;
            session = "";
            closed = true;
            await pending;
        },
        diary: async (day = localDay()): Promise<Diary> => {
            const [start, sets, meals, water, overview] = await Promise.all([
                call<{ plans: Plan[]; goals: { waterMl: number; body?: { weightKg: number } | null } }>("/api/start"),
                rows<Entry>("sets", day), rows<Meal>("meals", day), rows<{ ml: number }>("water", day),
                call<{ weights: { kg: number }[]; schedule: { planId: number }[] }>("/api/overview?day=" + day)
            ]);
            return {
                plans: start.plans, target: start.goals.waterMl, sets, meals, water: water.reduce((s, row) => s + row.ml, 0),
                weightKg: overview.weights[0]?.kg ?? start.goals.body?.weightKg,
                booked: overview.schedule.map(item => item.planId)
            };
        },
        workoutHistory: async (end: string, type: WorkoutCategory) => {
            const filter = type ? "&workoutType=" + type : "";
            const [day, next] = await call<string[]>("/api/workout-days?end=" + end + filter);
            const sets = day ? await rows<Entry>("sets", day, filter) : [];
            return { sets, next };
        },
        movement: (day: string) => call<Week<Entry>>("/api/movement?day=" + day),
        saveMovement: (day: string, value: Movement | null) => value
            ? call<void>("/api/movement", value, "PUT") : call<void>("/api/movement?day=" + day, undefined, "DELETE"),
        energy: (day: string) => call<Rates>("/api/energy?days=" + day),
        book: (planId: number, day: string) => call("/api/schedule", { day, planId }),
        addPlan: (plan: Omit<Plan, "id">) => call<Plan>("/api/plans", plan),
        addSet: (entry: Entry) => call<Entry>("/api/sets", entry),
        saveWorkout: (settings: WorkoutSettings) => call<void>("/api/sets/workout", settings, "PUT"),
        finish: (workoutId: string, day: string, seconds: number, bodyKg?: number | null) => call<RecordLoad[]>("/api/sets/finish", { workoutId, day, seconds, bodyKg }),
        meal: (meal: Meal) => call<Meal>("/api/meals", meal),
        water: (ml: number, day: string) => call("/api/water", { ml, day }),
        photoEnabled: async () => (await call<{ enabled: boolean }>("/api/photo")).enabled,
        photo: (image: string) => call<Portion>("/api/photo", { image, consent: true }, "POST", "photo"),
        hasCatalogue: !!base || !!localCatalogue,
        products: async (query: string) => searchCatalogue(await products(), query),
        barcode: async (code: string) => {
            if (!/^(\d{8}|\d{12,14})$/.test(code)) throw new Error("Sprawdź kod produktu.");
            const item = fromCatalogue(await products(), code);
            if (item) return item;
            if (!base) throw new Error("Brak kodu w katalogu. Wpisz produkt ręcznie.");
            return call<Portion>("/engine/product/" + code);
        },
        push: () => call<PushStatus>("/api/mobile/push"),
        subscribe: (value: string) => call<PushStatus>("/api/mobile/push", { value }, "PUT"),
        unsubscribe: () => call<void>("/api/mobile/push", undefined, "DELETE")
    };
}

export type Client = ReturnType<typeof createClient>;
