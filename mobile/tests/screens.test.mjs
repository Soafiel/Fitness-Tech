import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { act, create } from "react-test-renderer";
import ts from "typescript";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

function components({ go = false, platform = "android", api = "", transport = fetch } = {}) {
    const messages = [];
    const notifications = new Map();
    const clocks = [];
    const snapshots = [];
    const store = new Map();
    const native = {
        StyleSheet: { create: styles => styles, hairlineWidth: 1 },
        Platform: { OS: platform }, useColorScheme: () => "light", Keyboard: { dismiss() { } },
        Alert: { alert(...args) { messages.push(args); } }, Vibration: { vibrate() { } }, AppState: { addEventListener: () => ({ remove() { } }) }
    };
    for (const tag of ["Modal", "Pressable", "Text", "TextInput", "ScrollView", "KeyboardAvoidingView", "View", "Switch", "ActivityIndicator"]) {
        native[tag] = tag;
    }
    const mocks = {
        "expo": { isRunningInExpoGo: () => go },
        "expo/fetch": { fetch: transport },
        "expo-constants": { default: { expoConfig: { extra: { local: true, eas: { projectId: "test" } } } } },
        "expo-asset": { Asset: { fromModule: localUri => ({ localUri, downloadAsync: async () => { } }) } },
        "../../web/public/data/produkty-pl.tsv": new URL("../../web/public/data/produkty-pl.tsv", import.meta.url),
        "expo-sensors": {
            Pedometer: {
                getPermissionsAsync: async () => ({ granted: true }),
                isAvailableAsync: async () => true,
                requestPermissionsAsync: async () => ({ granted: true }),
                getStepCountAsync: async () => ({ steps: 1423 })
            }
        },
        "expo-crypto": { randomUUID: () => crypto.randomUUID() },
        "expo-secure-store": {
            deleteItemAsync: async key => store.delete(key),
            getItemAsync: async key => store.get(key),
            setItemAsync: async (key, value) => store.set(key, value),
            canUseBiometricAuthentication: () => true
        },
        "expo-notifications": {
            requestPermissionsAsync: async () => ({ granted: true }),
            dismissNotificationAsync: async () => { },
            setNotificationHandler() { }, SchedulableTriggerInputTypes: { DATE: "date", DAILY: "daily" },
            cancelScheduledNotificationAsync: async key => notifications.delete(key),
            scheduleNotificationAsync: async item => notifications.set(item.identifier, item),
            dismissAllNotificationsAsync: async () => { },
            setAutoServerRegistrationEnabledAsync: async () => { },
            cancelAllScheduledNotificationsAsync: async () => notifications.clear()
        },
        "expo-local-authentication": {},
        "expo-camera": { CameraView: "CameraView", useCameraPermissions: () => [{ granted: true }] },
        "expo-file-system": {
            File: class {
                constructor(url) { this.url = url; }
                async text() { return readFileSync(this.url, "utf8"); }
            }
        },
        "expo-image-manipulator": {},
        "react-native-webview": {},
        "react-native-safe-area-context": { SafeAreaView: "SafeAreaView" },
        "react-native": native,
        "./widgets": {
            clock: async (start, end) => clocks.push({ start, end }),
            snapshot: data => snapshots.push(data)
        }
    };
    const external = createRequire(import.meta.url);
    const cache = new Map();
    function load(id) {
        if (id === "../workouts/types") id = "../../web/src/workouts/types";
        if (id === "./estimate" || id === "./sets") id = "../../web/src/energy/" + id.slice(2);
        if (go && ["./widgets", "expo-local-authentication", "expo-secure-store", "react-native-health-connect"].includes(id)) {
            throw new Error("Niedostępny moduł " + id);
        }
        if (mocks[id]) return mocks[id];
        if (id === "./profiles.json") return external("../../web/src/energy/profiles.json");
        if (!id.startsWith(".")) return external(id);
        const key = id.replace(/\.tsx?$/, "");
        if (cache.has(key)) return cache.get(key);
        const extension = ["./model", "./device", "./client", "./catalogue", "../../web/src/workouts/types", "../../web/src/energy/estimate", "../../web/src/energy/sets", "../../web/src/energy/week"].includes(key) ? ".ts" : ".tsx";
        const fileName = fileURLToPath(new URL("../src/" + key + extension, import.meta.url));
        const source = ts.transpileModule(readFileSync(fileName, "utf8"), {
            fileName, compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX }
        });
        const exports = {};
        cache.set(key, exports);
        Function("exports", "require", "__DEV__", "process", source.outputText)(exports, load, true, { env: { EXPO_PUBLIC_API_URL: api } });
        return exports;
    }
    return { load, notifications, clocks, snapshots, store, messages };
}

function controls(screen) {
    const text = node => typeof node === "string" ? node : node.children.map(text).join("");
    const button = name => screen.root.findAllByType("Pressable").find(item => text(item) === name);
    const field = label => screen.root.findAllByType("TextInput").find(item => item.props.accessibilityLabel === label);
    async function click(name) {
        const item = button(name);
        assert.ok(item, name);
        assert.equal(!!item.props.disabled, false);
        await act(async () => { await item.props.onPress(); });
    }
    async function input(label, value) {
        await act(async () => { field(label).props.onChangeText(value); });
    }
    return { button, click, field, input, visible: value => text(screen.root).includes(value) };
}

test("Logowanie, gość i demo mają oddzielne wejścia", async () => {
    const { load } = components();
    const { Login } = load("./Login");
    let screen;
    const entries = [];
    await act(async () => {
        screen = create(createElement(Login, { saved: null, enter: state => entries.push(state.demo) }));
    });
    try {
        const { click, visible } = controls(screen);
        assert.ok(visible("Wpisy gościa znikają"));
        await click("Zacznij bez konta");
        await click("Zobacz demo z przykładowymi danymi");
        assert.deepEqual(entries, [false, true]);
    } finally {
        await act(async () => screen.unmount());
    }
});

test("Seria z własnego planu, powiadomienie, pauza, powrót z diety i zakończenie", async () => {
    const { load, clocks, notifications } = components();
    const { Journal } = load("./Journal");
    const { defaults } = load("./model");
    const session = { client: { base: "" }, demo: false, remembered: { ...defaults, clock: true, rest: true } };
    let screen;
    await act(async () => { screen = create(createElement(Journal, { session, exit() { } })); });
    try {
        const { click, field, input, visible } = controls(screen);
        await click("Trening");
        await click("Ułóż własny plan");
        await input("Nazwa planu", "Mój plan A");
        await click("Rodzaj treningu · Bez kategorii");
        await click("Push");
        await input("Ćwiczenie", "wycis");
        await click("Wyciskanie na ławce");
        await input("Ciężar (kg)", "60");
        await input("Powtórzenia", "8");
        await click("Dodaj ćwiczenie do planu");
        await click("Zapisz plan");
        await click("Mój plan A · Push");
        await click("Zaplanuj na dziś");
        assert.ok(visible("Dziś · Mój plan A"));
        await click("Wyciskanie na ławce · 3 × 8 · 60 kg");
        assert.equal(field("Ciężar (kg)").props.keyboardType, "decimal-pad");
        assert.equal(field("Powtórzenia").props.keyboardType, "number-pad");
        await input("Ciężar (kg)", "62,5");
        await click("Zapisz serię");
        assert.ok(visible("62.5 kg × 8"));
        assert.ok(visible("Rodzaj treningu · Push"));
        assert.ok(visible("Przerwa 01:"));
        assert.ok(notifications.has("rest"));
        assert.equal(clocks.at(-1).end - clocks.at(-1).start, 90000);
        await click("Pauza");
        assert.equal(notifications.size, 0);
        await click("Wznów");
        await click("Dieta");
        assert.ok(visible("Przerwa 01:"));
        await click("Trening");
        const realNow = Date.now;
        const finishTime = clocks.at(-1).start + 3600000;
        try {
            Date.now = () => finishTime;
            await click("Zakończ trening");
        } finally {
            Date.now = realNow;
        }
        assert.deepEqual(clocks.at(-1), { start: 0, end: 0 });
        assert.equal(notifications.size, 0);
        await click("Historia treningów");
        await click("Rodzaj treningu · Wszystkie rodzaje");
        await click("Pull");
        assert.ok(visible("Brak treningów w tym okresie."));
        await click("Rodzaj treningu · Pull");
        await click("Push");
        assert.ok(!visible("Brak treningów w tym okresie."));
        await click("Dziś");
        assert.ok(visible("Wykonane serie · 1"));
        await input("Waga do obliczeń (kg)", "80");
        assert.ok(visible("Łącznie spalone kalorie≈ 67 kcal") && visible("Przerwy i zmiany ćwiczeń · ≈ 64 kcal"));
        await click("Stanie");
        assert.ok(visible("Łącznie spalone kalorie≈ 28 kcal"));
        assert.ok(visible("Suma serii · ≈ 4 kcal") && visible("% 1RM"));
    } finally {
        await act(async () => screen.unmount());
    }
});

test("Wylogowanie usuwa sesję, dane widżetu, stoper i przypomnienia", async () => {
    const { load, notifications, store, clocks, snapshots } = components();
    const device = load("./device");
    const { defaults } = load("./model");
    await device.remember("A".repeat(32), { ...defaults, steps: true });
    assert.equal((await device.savedSettings()).steps, true);
    assert.equal(await device.recover(), "A".repeat(32));
    await device.reminder("water", true);
    await device.reminder("training", true);
    await device.updateClock(Date.now(), Date.now() + 10000, true, true);
    assert.equal(notifications.size, 5);
    await device.clearDevice();
    assert.equal(store.size, 0);
    assert.equal(notifications.size, 0);
    assert.deepEqual(snapshots.at(-1), device.blank);
    assert.deepEqual(clocks.at(-1), { start: 0, end: 0 });
});

test("Expo Go na iOS uruchamia gościa i katalog bez API i bez modułów pełnej aplikacji", async () => {
    let calls = 0;
    const { load, notifications } = components({
        go: true, platform: "ios", api: "http://127.0.0.1:8080",
        transport: async () => { calls++; throw new Error(); }
    });
    const device = load("./device");
    assert.equal(device.base, "");
    assert.equal(device.project, undefined);
    assert.equal(await device.savedSettings(), null);
    assert.equal(await device.countSteps(true), 1423);
    const { Login } = load("./Login");
    const { Journal } = load("./Journal");
    let screen;
    let session;
    await act(async () => {
        screen = create(createElement(Login, { saved: null, enter: value => { session = value; } }));
    });
    try {
        const { click, field, input, visible } = controls(screen);
        await click("Zacznij bez konta");
        await act(async () => screen.update(createElement(Journal, { session, exit() { } })));
        await click("Dieta");
        await click("Skanuj kod kreskowy");
        await act(async () => screen.root.findByType("CameraView").props.onBarcodeScanned({ data: "5900531000010" }));
        assert.match(field("Nazwa posiłku").props.value, /Serek Wiejski/);
        await input("Porcja (g)", "200");
        assert.equal(field("kcal").props.value, "194");
        await click("Gość");
        assert.ok(visible("Rejestracja wymaga połączenia z serwerem."));
        await click("Wróć do trybu gościa");
        notifications.set("another-app", {});
        await device.allowAlerts();
        await device.updateClock(Date.now(), Date.now() + 10000, false, true);
        assert.ok(notifications.has("fitness-tech.rest"));
        await device.clearDevice();
        assert.deepEqual([...notifications.keys()], ["another-app"]);
        assert.equal(calls, 0);
        await act(async () => screen.update(createElement(Journal, { key: "demo", session: { ...session, demo: true }, exit() { } })));
        assert.ok(!controls(screen).button("Gość"));
        await click("Konto");
        assert.ok(!visible("Zapisz wpisy gościa"));
    } finally {
        await act(async () => screen.unmount());
    }
});

test("Rejestracja gościa przenosi wpisy dopiero po kodzie i zgodzie, ponawia ten sam pakiet", async () => {
    const attempts = [];
    const base = "https://fitness.example.invalid";
    const replies = {
        "/api/privacy/info": { version: "v1" },
        "/api/privacy/captcha": { id: "ticket", question: "1 + 2" },
        "/api/auth/register": { challenge: "test" },
        "/api/auth/verify": { nickname: "Nowy", email: "g@example.invalid", workoutKey: "key", terms: "v1" }
    };
    const transport = async (url, init) => {
        const path = new URL(url).pathname;
        const body = init.body && JSON.parse(init.body);
        if (path === "/api/privacy/accept") {
            attempts.push(body);
            return Response.json(attempts.length === 1 ? {} : { batchId: body.guest.batchId });
        }
        assert.ok(replies[path]);
        assert.equal(body?.guest, undefined);
        if (path === "/api/auth/register") assert.equal(init.headers["X-Captcha-Response"], "3");
        return Response.json(replies[path], { headers: { "Set-Cookie": "JSESSIONID=" + "a".repeat(32) + "; Path=/" } });
    };
    const { load } = components({ go: true, platform: "ios", api: base, transport });
    const { Journal } = load("./Journal");
    const session = { client: { base }, demo: false };
    let screen;
    let next;
    await act(async () => {
        screen = create(createElement(Journal, { session, exit() { }, enter: value => { next = value; } }));
    });
    try {
        const { button, click, input, visible } = controls(screen);
        const enable = async name => {
            const item = screen.root.findAllByType("Switch").find(s => s.props.accessibilityLabel.startsWith(name));
            await act(async () => item.props.onValueChange(true));
        };
        await click("+ 250 ml");
        await click("Gość");
        await click("Wróć do trybu gościa");
        await click("Dziś");
        assert.ok(visible("250 / "));
        await click("Gość");
        await input("E-mail", "g@example.invalid");
        await input("Nick (3 do 20 znaków)", "Nowy");
        await input("Hasło", "Przyklad1!");
        await input("Powtórz hasło", "Przyklad1!");
        await enable("Akceptuję");
        await act(async () => { void button("Wyślij kod").props.onPress(); });
        await input("1 + 2", "3");
        await click("Potwierdź");
        await input("Kod z wiadomości e-mail", "123456");
        await click("Potwierdź kod");
        const label = "Zapisz wpisy i otwórz dziennik";
        assert.ok(button(label).props.disabled);
        assert.equal(attempts.length, 0);
        await enable("Wyraźnie");
        await click(label);
        assert.equal(next, undefined);
        await click(label);
        assert.equal(next.account.nickname, "Nowy");
        assert.equal(attempts.length, 2);
        assert.deepEqual(attempts[0], attempts[1]);
        assert.equal(attempts[0].guest.workoutKey, "key");
        assert.deepEqual(attempts[0].guest.water.map(w => w.ml), [250]);
    } finally {
        await act(async () => screen.unmount());
    }
});

test("Kroki z telefonu, ręczna korekta i aktywne kalorie pozostają oddzielne od diety", async () => {
    const { load } = components({ go: true, platform: "ios" });
    const { Journal } = load("./Journal");
    const session = { client: { base: "" }, demo: false };
    let screen;
    await act(async () => { screen = create(createElement(Journal, { session, exit() { } })); });
    try {
        const { click, input, visible } = controls(screen);
        await input("Waga do obliczeń (kg)", "85");
        await click("Włącz: Kroki z iPhone’a");
        assert.ok(visible("Kroki · 1423"));
        assert.ok(visible("≈ 40 kcal"));
        await input("Kroki dzisiaj", "10000");
        await input("Trening siłowy (min)", "60");
        assert.ok(visible("≈ 283 kcal") && visible("≈ 213 kcal"));
        assert.ok(visible("Łącznie spalone kalorie≈ 496 kcal"));
        await click("Wysoka");
        assert.ok(visible("≈ 340 kcal"));
        await click("Bardzo wysoka");
        assert.ok(visible("≈ 425 kcal"));
        await input("Kroki dzisiaj", "");
        assert.ok(visible("Kroki · 1423"));
        await click("Dieta");
        await click("Dziś");
        assert.ok(visible("≈ 425 kcal") && visible("Dieta0 kcal"));
    } finally {
        await act(async () => screen.unmount());
    }
});

test("RDL w treningu nóg dziedziczy wybór z Dziś i przelicza intensywność bez doliczania minut", async () => {
    const { load } = components({ go: true, platform: "ios" });
    const { Journal } = load("./Journal");
    const session = { client: { base: "" }, demo: false };
    let screen;
    await act(async () => { screen = create(createElement(Journal, { session, exit() { } })); });
    try {
        const { click, input, visible, field } = controls(screen);
        await input("Waga do obliczeń (kg)", "90");
        await input("Kroki dzisiaj", "6000");
        await input("Trening siłowy (min)", "60");
        await click("Rodzaj treningu · Bez kategorii");
        await click("Nogi");
        await click("Trening");
        await click("Ćwiczenie spoza planu");
        await input("Ćwiczenie", "RDL");
        await input("Ciężar (kg)", "75");
        await input("Powtórzenia", "10");
        await input("Przerwa (s)", "0");
        await click("Zapisz serię");
        await click("Dziś");
        assert.ok(visible("Rodzaj treningu · Nogi") && visible("1 × 10 × 75 kg"));
        assert.ok(visible("Łącznie spalone kalorie≈ 184 kcal") && !field("Trening siłowy (min)"));
        await click("Wysoka");
        assert.ok(visible("Łącznie spalone kalorie≈ 184 kcal"));
        await click("Bardzo wysoka");
        assert.ok(visible("Łącznie spalone kalorie≈ 185 kcal"));
        await click("Trening");
        await click("Ćwiczenie spoza planu");
        await input("Ćwiczenie", "Siady");
        await input("Ciężar (kg)", "85");
        await input("Powtórzenia", "10");
        await click("Zapisz serię");
        await click("Zakończ trening");
        await click("Dziś");
        assert.ok(visible("Łącznie spalone kalorie≈ 190 kcal") && visible("Objętość · 1600 kg"));
        assert.ok(visible("Tył ud i pośladki") && visible("Uda i pośladki"));
        await click("Popraw czas treningu");
        await input("Czas (min)", "30");
        await click("Zapisz czas");
        assert.ok(visible("Łącznie spalone kalorie≈ 224 kcal"));
        await click("Edytuj obliczenia");
        await input("Kroki z treningu w dziennej sumie", "1000");
        assert.ok(visible("Łącznie spalone kalorie≈ 194 kcal"));
    } finally {
        await act(async () => screen.unmount());
    }
});

test("Cztery poziomy wysiłku, masa ciała, podsumowanie i wykres tygodnia", async () => {
    const { load, messages } = components({ go: true, platform: "ios" });
    const { Journal } = load("./Journal");
    const session = { client: { base: "" }, demo: false };
    let screen;
    await act(async () => { screen = create(createElement(Journal, { session, exit() { } })); });
    try {
        const { click, input, visible, field } = controls(screen);
        await input("Waga do obliczeń (kg)", "80");
        await input("Kroki dzisiaj", "5100");
        await click("Kroki");
        assert.ok(visible("Kroki · 5100"));
        for (const name of ["Niska", "Umiarkowana", "Wysoka", "Bardzo wysoka"]) await click(name);
        await click("Trening");
        await click("Ćwiczenie spoza planu");
        await input("Ćwiczenie", "Pompki");
        await click("Użyj masy ciała · 80 kg");
        assert.equal(field("Ciężar (kg)").props.value, "80");
        await input("Powtórzenia", "15");
        await click("Zapisz serię");
        await click("Zakończ trening");
        assert.equal(messages.at(-1)[0], "Trening zakończony");
        assert.match(messages.at(-1)[1], /1200 kg/);
        assert.match(messages.at(-1)[1], /Klatka piersiowa i triceps/);
        assert.match(messages.at(-1)[1], /≈ 9 kcal/);
        await click("Dziś");
        await click("Treningi");
        assert.ok(visible("Treningi · 1"));
    } finally {
        await act(async () => screen.unmount());
    }
});
