import assert from "node:assert/strict";
import test from "node:test";
import { createClient, Expired } from "../src/client.ts";
import { decimal, empty, fromCatalogue, guestBatch, localDay, origin, portion, searchCatalogue, secondsLeft, sessionCookie, time } from "../src/model.ts";

test("Ciężar z przecinkiem, jednostki i przerwa po powrocie z tła", () => {
    assert.equal(decimal("62,5", 0.1, 1000), 62.5);
    assert.equal(decimal("10.25", 0.1, 1000), 10.25);
    for (const invalid of ["", "0", "1e2", "2,3,1", "3,456", "Infinity", "-10", "1001"]) {
        assert.throws(() => decimal(invalid, 0.1, 1000));
    }
    assert.throws(() => decimal("8,5", 1, 100, true));
    assert.equal(time(secondsLeft(90100, 101)), "01:30");
    assert.equal(time(secondsLeft(90100, 50050)), "00:41");
    assert.equal(secondsLeft(90100, 120000), 0);
    assert.equal(localDay(new Date(2026, 1, 1, 0, 0)), "2026-02-01");
});

test("Dane demo i gościa są oddzielne", () => {
    const demo = empty(true);
    assert.ok(demo.meals.length && demo.plans.length);
    demo.plans[0].exercises[0].kg = 100;
    assert.equal(empty(true).plans[0].exercises[0].kg, 60);
    assert.deepEqual(empty().meals, []);
    assert.deepEqual(empty().plans, []);
});

test("Przeliczenie porcji zachowuje brakujące składniki", () => {
    const product = fromCatalogue("12345678\tKefir\t-\t100\tml\t52\t3\t4\t2\t4\t1\t", "12345678");
    const result = portion(product, 250);
    assert.deepEqual([result.calories, result.protein, result.carbs, result.fat, result.fiber], [130, 7.5, 10, 5, null]);
    assert.equal(result.unit, "ml");
    assert.equal(product.grams, 100);
    assert.throws(() => portion(product, 0));
});

test("Wyszukiwanie w bazie PL bez polskich znaków i bez żądania do dostawcy", () => {
    const data = "12345678\tPłatki owsiane\tMłyn\t100\tg\t369";
    assert.equal(searchCatalogue(data, "mlyn platki")[0].calories, 369);
    assert.deepEqual(searchCatalogue(data, "kefir"), []);
});

test("HTTP tylko w lokalnym trybie programistycznym", () => {
    assert.equal(origin("http://10.0.2.2:8080/", true), "http://10.0.2.2:8080");
    assert.equal(origin("https://example.invalid/", false), "https://example.invalid");
    assert.throws(() => origin("http://localhost:8080", false));
    assert.throws(() => origin("http://example.invalid", true));
    assert.throws(() => origin("https://example.invalid/abc", true));
    assert.throws(() => origin("https://user@example.invalid", false));
    assert.equal(sessionCookie("OTHER=abcdefghijklmno; HttpOnly"), undefined);
});

const endpoint = "https://journal.example.invalid";
const pre = "A".repeat(32);
const post = "B".repeat(32);
const reply = (value, session, status = 200) => new Response(JSON.stringify(value), {
    status, headers: session ? { "Set-Cookie": "JSESSIONID=" + session + "; Path=/; HttpOnly; Secure" } : {}
});

test("CAPTCHA, zmiana identyfikatora, brak sesji w katalogu i unieważnienie po wyjściu", async () => {
    const calls = [];
    const client = createClient(endpoint, async (url, init) => {
        calls.push({ path: new URL(url).pathname, ...init });
        if (url.endsWith("/captcha")) return reply({ id: "ticket" }, pre);
        if (url.endsWith("/login")) return reply({ workoutKey: "user" }, post);
        if (url.endsWith(".tsv")) return new Response("12345678\tRyż\t-\t100\tg\t340");
        return reply({});
    }, async (ticket, action) => {
        assert.equal(action, "login");
        assert.equal(ticket.id, "ticket");
        return "answer";
    });
    await client.login("tester", "fixture");
    assert.equal(calls[1].headers.Cookie, "JSESSIONID=" + pre);
    assert.equal(calls[1].headers["X-Captcha-Response"], "answer");
    assert.equal(calls[1].headers["X-Journal"], "1");
    assert.equal(calls[1].credentials, "omit");
    assert.equal(calls[1].redirect, "error");
    assert.equal(client.session(), post);
    await client.barcode("12345678");
    assert.equal(calls[2].headers.Cookie, undefined);
    await client.close();
    assert.equal(calls[3].headers.Cookie, "JSESSIONID=" + post);
    assert.equal(client.session(), "");
    await assert.rejects(client.current, Expired);
    assert.equal(calls.length, 4);
});

test("Anulowanie CAPTCHA zatrzymuje rejestrację i przesłanie zdjęcia", async () => {
    const paths = [];
    const client = createClient(endpoint, async url => {
        paths.push(new URL(url).pathname);
        return reply({ id: "ticket" });
    }, async () => { throw new Error("cancel"); });
    await assert.rejects(client.register("example@example.invalid", "Nick", "fixture", "v1"));
    await assert.rejects(client.photo("image"));
    assert.deepEqual(paths, ["/api/privacy/captcha", "/api/privacy/captcha"]);
});

test("Spóźniona odpowiedź nie przywraca zamkniętej sesji", async () => {
    const pending = Promise.withResolvers();
    const client = createClient(endpoint, async url => url.endsWith("/me") ? pending.promise : reply({}), async () => "", post);
    const current = client.current();
    await client.close();
    pending.resolve(reply({ workoutKey: "old" }, pre));
    await assert.rejects(current, Expired);
    assert.equal(client.session(), "");
});

test("Stronicowanie dziennika i oddzielny status skanera AI", async () => {
    const paths = [];
    const client = createClient(endpoint, async url => {
        const path = new URL(url).pathname;
        paths.push(path);
        if (path === "/api/start") return reply({ plans: [], goals: { waterMl: 1800 } });
        if (path === "/api/photo") return reply({ enabled: false });
        if (path === "/api/overview") return reply({ weights: [{ kg: 73.5 }], schedule: [{ planId: 7 }] });
        if (path === "/api/water") return reply([{ ml: 200 }, { ml: 300 }]);
        if (path === "/api/sets") return reply(url.includes("beforeId=1") ? [{ id: 0 }] :
            Array.from({ length: 500 }, (_, i) => ({ id: 500 - i })));
        return reply([]);
    }, async () => "", post);
    const day = await client.diary();
    assert.equal(day.sets.length, 501);
    assert.equal(day.water, 500);
    assert.equal(day.target, 1800);
    assert.equal(day.weightKg, 73.5);
    assert.deepEqual(day.booked, [7]);
    assert.equal(await client.photoEnabled(), false);
    assert.equal(paths.filter(path => path === "/api/photo").length, 1);
    assert.ok(!paths.includes("/api/privacy/captcha"));
});

test("Przeniesienie zachowuje daty i zakończone serie, domyka tylko aktywny trening", () => {
    const history = {
        water: [{ day: "2026-12-20", ml: 250 }, { day: "2026-12-21", ml: 500 }],
        sets: [{ workoutId: "done", durationSeconds: 30 }, { workoutId: "active" }],
        schedule: [{ day: "2026-12-20", planId: 1 }],
        meals: [{ name: "Chleb", day: "2026-12-20" }]
    };
    const batch = guestBatch(history, empty(false), "id", { id: "active", start: 2000 }, 48500);
    assert.deepEqual(batch.sets.map(row => row.durationSeconds), [30, 46]);
    assert.equal(history.sets[1].durationSeconds, undefined);
    assert.deepEqual(batch.water, history.water);
    assert.deepEqual(batch.schedule, history.schedule);
    assert.deepEqual(batch.meals, history.meals);
});

test("Historia filtruje dni i serie według rodzaju treningu", async () => {
    const day = "2026-03-16";
    const next = "2026-03-10";
    const row = { day, workoutType: "PULL", exercise: "Row" };
    const client = createClient(endpoint, async url => {
        const { pathname, searchParams } = new URL(url);
        assert.equal(searchParams.get("workoutType"), "PULL");
        if (pathname === "/api/workout-days") return reply([day, next]);
        assert.equal(pathname, "/api/sets");
        assert.equal(searchParams.get("from"), day);
        return reply([row]);
    }, async () => "");
    assert.deepEqual(await client.workoutHistory(day, "PULL"), { sets: [row], next });
});
