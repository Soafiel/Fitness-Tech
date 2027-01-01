import { level, effortFields, type Level, updateWorkout, type RestMode, type WorkoutCategory } from "../../web/src/workouts/types";
import { approx, breakKcal, setEnergy, type Rates } from "../../web/src/energy/sets";
import { Weekly } from "./Weekly";
import { asInput, localRecords, manualMovement, weekDates, weekStats, type Week } from "../../web/src/energy/week";
import { ActiveCalories } from "./ActiveCalories";
import { estimate, inputsFor, type ActivityInput } from "../../web/src/energy/estimate";
import { randomUUID } from "expo-crypto";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, AppState, Keyboard, Linking, Platform, Vibration, View } from "react-native";
import { Expired } from "./client";
import {
    allowAlerts, authenticate, blank, countSteps, expoGo, forgetSession, project, pushToken, queue,
    remember, reminder, saveSettings, snapshot, updateClock
} from "./device";
import { GuestRegistration, type Session } from "./Login";
import { Meals } from "./Meals";
import { defaults, empty, guestBatch, localDay, secondsLeft, time, type Entry, type Exercise, type GuestBatch, type GuestHistory, type Settings } from "./model";
import { Training } from "./Training";
import { Button, Documents, Label, Page, report, Section, styles, Toggle, useColors, useTask } from "./ui";

const tabs = ["Dziś", "Trening", "Dieta", "Konto"];
type Workout = { restMode?: RestMode; intensity: Level; workoutType: WorkoutCategory; id: string; start: number; day: string; end: number; pause: number };
const options: Record<keyof Settings, string> = {
    steps: expoGo ? "Kroki z iPhone’a" : Platform.OS === "ios" ? "Kroki z Apple Health" : "Kroki z Health Connect",
    widget: "Podsumowanie na widżecie",
    clock: "Stoper na ekranie blokady",
    rest: "Powiadomienie o końcu przerwy",
    water: "Woda o 10, 14 i 18",
    training: "Trening codziennie o 17"
};

function showOption(key: keyof Settings, signedIn: boolean) {
    if (expoGo) return key === "rest" || (key === "steps" && Platform.OS === "ios");
    return signedIn || !["widget", "training", "water"].includes(key);
}

export function Journal({ session, exit, enter }: { session: Session; exit: () => void; enter: (value: Session) => void }) {
    const { client, account, demo, remembered } = session;
    const guest = !account && !demo;
    const history = useRef<GuestHistory>({ sets: [], meals: [], water: [], schedule: [] });
    const [batch, setBatch] = useState<GuestBatch>();
    const c = useColors();
    const [tab, setTab] = useState(0);
    const [day, setDay] = useState(() => localDay());
    const [diary, setDiary] = useState(() => empty(demo));
    const [loaded, setLoaded] = useState(!account);
    const [loading, setLoading] = useState(!!account);
    const initialDay = useRef(day);
    const [settings, setSettings] = useState(expoGo ? defaults : remembered || defaults);
    const [biometric, setBiometric] = useState(!expoGo && !!remembered);
    const [locked, setLocked] = useState(false);
    const [foreground, setForeground] = useState(true);
    const [push, setPush] = useState({ enabled: false, subscribed: false });
    const [reading, setReading] = useState<{ day: string; count: number | null }>();
    const steps = settings.steps && reading?.day === day ? reading.count : null;
    const [activity, setActivity] = useState<ActivityInput>();
    const [week, setWeek] = useState<Week<Entry>>({ days: [], prior: [] });
    const [localSteps, setLocalSteps] = useState<Record<string, number | null>>({});
    const [notice, setNotice] = useState("");
    const draft = activity?.day === day ? inputsFor(day, activity) : asInput(day, week.days);
    const [priorRates, setPriorRates] = useState<Rates>();
    useEffect(() => {
        if (!account || locked || !foreground) return;
        let cancelled = false;
        client.movement(day).then(async data => {
            if (cancelled) return;
            setWeek(data);
            if (data.prior.length) {
                const previous = await client.energy([...new Set(data.prior.map(s => s.day))].join(",")).catch(() => undefined);
                if (!cancelled) setPriorRates(previous);
            }
        }).catch(error => {
            if (!cancelled && error instanceof Expired) exit();
            else if (!cancelled) setNotice("Nie udało się pobrać historii aktywności.");
        });
        return () => { cancelled = true; };
    }, [account, day, foreground, locked, client]);
    const [rates, setRates] = useState<Rates>();
    useEffect(() => {
        if (!account || !diary.sets.length || locked || !foreground) return;
        let cancelled = false;
        client.energy(day).then(data => {
            if (!cancelled) setRates(data);
        }).catch(error => {
            if (!cancelled && error instanceof Expired) exit();
            // The local model also works when analytics is unavailable.
        });
        return () => { cancelled = true; };
    }, [client, day, diary.sets, account, locked, foreground]);
    const [ai, setAi] = useState(false);
    const [workout, setWorkout] = useState<Workout>();
    const [now, setNow] = useState(Date.now);
    const { run, busy } = useTask(exit);
    const alive = useRef(true);
    const generation = useRef(0);

    useEffect(() => {
        alive.current = true;
        return () => { alive.current = false; };
    }, []);

    useEffect(() => {
        const listener = AppState.addEventListener("change", state => {
            setForeground(state === "active");
            if (state === "background" && biometric) setLocked(true);
            if (state === "active") {
                setDay(localDay());
                setNow(Date.now());
            }
        });
        return () => listener.remove();
    }, [biometric]);

    useEffect(() => {
        if (!foreground || locked) return;
        function tick() {
            setDay(localDay());
            if (workout) setNow(Date.now());
        }
        tick();
        const timer = setInterval(tick, workout ? 500 : 15000);
        return () => clearInterval(timer);
    }, [foreground, locked, workout]);

    useEffect(() => {
        if (locked || !foreground) return;
        let cancelled = false;
        async function refresh() {
            if (!account) {
                if (day !== initialDay.current) {
                    setDiary(current => ({ ...empty(), plans: current.plans }));
                    initialDay.current = day;
                }
                return;
            }
            const request = ++generation.current;
            try {
                const next = await client.diary(day);
                if (cancelled || request !== generation.current) return;
                setDiary(next);
                setLoaded(true);
                const [photo, subscription] = await Promise.all([client.photoEnabled(), expoGo ? { enabled: false, subscribed: false } : client.push()]);
                if (cancelled) return;
                setAi(photo);
                setPush(subscription);
            } catch (error) {
                if (cancelled) return;
                if (error instanceof Expired) exit();
                else report(error);
            } finally {
                if (!cancelled) setLoading(false);
            }
        }
        void refresh();
        return () => { cancelled = true; };
    }, [foreground, locked, day, client, account]);

    useEffect(() => {
        if (!settings.steps || locked || !foreground) return;
        let stopped = false;
        async function read() {
            const result = await countSteps(false).catch(() => null);
            if (!stopped) setReading({ day, count: result });
        }
        void read();
        const timer = setInterval(read, 60000);
        return () => {
            stopped = true;
            clearInterval(timer);
        };
    }, [settings.steps, locked, foreground, day]);

    useEffect(() => {
        if (!loaded || expoGo) return;
        try {
            snapshot(settings.widget ? {
                day: day.split("-").reverse().join("."),
                sets: "Serie · " + diary.sets.length, water: "Woda · " + diary.water + " ml",
                steps: settings.steps && steps !== null ? "Kroki · " + steps : ""
            } : blank);
        } catch {
            if (settings.widget) report(new Error("Nie udało się odświeżyć widżetu."));
        }
    }, [settings.widget, settings.steps, day, diary, steps, loaded]);

    useEffect(() => {
        void updateClock(workout?.start || 0, workout?.end || 0, settings.clock, settings.rest).catch(report);
    }, [workout, settings.clock, settings.rest]);

    useEffect(() => {
        if (!workout?.end || now < workout.end) return;
        if (now - workout.end < 2000) Vibration.vibrate([0, 250, 150, 250]);
        setWorkout({ ...workout, end: 0 });
    }, [workout, now]);

    async function change(key: keyof Settings, value: boolean) {
        if (key === "steps") {
            if (!value) setLocalSteps({});
            setReading(value ? { day, count: await countSteps(true) } : undefined);
        }
        if (value && (["rest", "training", "water"].includes(key) || (key === "clock" && Platform.OS === "android"))) {
            await allowAlerts();
        }
        if (!alive.current) return;
        const next = { ...settings, [key]: value };
        await queue(async () => {
            if (key === "training" || key === "water") await reminder(key, value);
            if (biometric) await saveSettings(next);
        });
        setSettings(next);
    }

    async function writeSet(item: Exercise, rest: number, workoutType: WorkoutCategory, intensity: Level) {
        const start = Date.now();
        const current = workout || { id: randomUUID(), start, day: localDay(), workoutType, intensity };
        const { exercise, kg, reps } = item;
        const entry = { day: current.day, bodyKg: current.day === day ? bodyKg : null, workoutId: current.id, restMode: workout?.restMode ?? "LIGHT" as const, workoutType: current.workoutType, ...effortFields(current.intensity), exercise, kg, reps };
        const row = account ? await client.addSet(entry) : entry;
        if (guest) history.current.sets.push(row);
        generation.current++;
        setDiary(d => ({ ...d, sets: [row, ...d.sets] }));
        setNow(Date.now());
        setWorkout({ ...current, end: rest ? start + rest * 1000 : 0, pause: 0 });
    }

    async function finish() {
        if (!workout) return;
        const duration = Math.max(0, Math.floor((Date.now() - workout.start) / 1000));
        if (!diary.sets.some(row => row.workoutId === workout.id) && workout.day === day) {
            setWorkout(undefined);
            return;
        }
        const kg = workout.day === day ? bodyKg : null;
        const records = account ? await client.finish(workout.id, workout.day, duration, kg)
            : localRecords(guest ? history.current.sets : [...diary.sets].reverse(), workout.id, workout.day);
        if (guest) history.current.sets = history.current.sets.map(row => row.workoutId === workout.id
            ? { ...row, bodyKg: kg ?? row.bodyKg, durationSeconds: duration } : row);
        generation.current++;
        setDiary(d => ({ ...d, sets: d.sets.map(row => row.workoutId === workout.id
            ? { ...row, bodyKg: kg ?? row.bodyKg, durationSeconds: duration } : row) }));
        const energy = setEnergy(diary.sets, kg ?? 0, rates, diary.sets.filter(s => s.workoutId === workout.id),
            { id: workout.id, day: workout.day, seconds: duration });
        setWorkout(undefined);
        Alert.alert("Trening zakończony", "Czas treningu · " + (duration ? time(duration) : "—")
            + (energy ? "\nSerie · " + energy.sets + "   Powtórzenia · " + energy.reps
                + "\nObjętość · " + Number(energy.volume.toFixed(2)) + " kg"
                + "\n" + [...new Set(energy.items.map(item => item.muscles).filter(Boolean))].join(" · ") : "")
            + (records ?? []).map(row => "\nRekord ciężaru · " + row.exercise + " " + row.previous + " → " + row.kg + " kg").join("")
            + (energy && kg ? "\nCały trening · " + approx(energy.total) + "\nSerie · " + approx(energy.series)
                + "\nPrzerwy i zmiany ćwiczeń · " + approx(energy.rest) : "")
            + (energy && energy.workSeconds > duration ? "\nCzas serii przekracza czas stopera. Liczymy tylko zapisane serie." : ""));
    }

    async function water(ml: number) {
        if (account) await client.water(ml, day);
        if (guest) history.current.water.push({ ml, day });
        generation.current++;
        setDiary(d => ({ ...d, water: d.water + ml }));
    }

    async function reload() {
        const request = ++generation.current;
        const result = await client.diary(day);
        if (request === generation.current) {
            setDiary(result);
            setLoaded(true);
        }
    }

    const live = workout && { id: workout.id, day: workout.day, seconds: Math.max(0, Math.floor((now - workout.start) / 1000)) };
    const bodyKg = estimate(draft, diary.weightKg, 0).kg;
    const liveEnergy = live && bodyKg != null ? setEnergy(diary.sets, bodyKg, rates,
        diary.sets.filter(row => row.workoutId === live.id), live)?.total ?? breakKcal(bodyKg, live.seconds) : null;
    const manual = manualMovement(draft, diary.weightKg, !!diary.sets.length || !!live);
    async function store(value: ReturnType<typeof manualMovement>) {
        await client.saveMovement(day, value);
        setWeek(current => ({ ...current, days: [...current.days.filter(item => item.day !== day), ...(value ? [value] : [])] }));
        if (!value) setActivity(undefined);
        setNotice(value ? "Zapisano aktywność" : "Usunięto wpis");
    }
    const remaining = workout && (workout.pause || secondsLeft(workout.end, now));
    const total = (key: "calories" | "protein" | "fat" | "carbs") => {
        const sum = diary.meals.reduce((result, meal) => result + (meal[key] || 0), 0);
        return Math.round(sum) + (diary.meals.some(meal => meal[key] == null) ? "+" : "");
    };
    if (locked) return <Page>
        <Label kind="title">Fitness-Tech</Label>
        <Button primary label="Odblokuj" disabled={busy} onPress={() => run(async () => {
            await authenticate();
            await client.current();
            setLocked(false);
        })} />
        <Button label="Wyloguj" disabled={busy} onPress={exit} />
    </Page>;

    return <>
        {batch && guest && <GuestRegistration guest={batch} enter={enter} back={() => setBatch(undefined)} />}
        {workout && <View style={[styles.row, { backgroundColor: c.paper, paddingHorizontal: 16, minHeight: 54 }]}>
            <View style={styles.main}>
                <Label kind="accent">{remaining ? "Przerwa " + time(remaining) : "Trening " + time(Math.max(0, Math.floor((now - workout.start) / 1000)))}</Label>
                {liveEnergy != null && <Label kind="bold">{approx(liveEnergy)}</Label>}
            </View>
            {!!remaining && <>
                <Button small label={workout.pause ? "Wznów" : "Pauza"} onPress={() => setWorkout(workout.pause
                    ? { ...workout, end: Date.now() + workout.pause * 1000, pause: 0 }
                    : { ...workout, end: 0, pause: secondsLeft(workout.end, Date.now()) })} />
                <Button small label="Pomiń" onPress={() => setWorkout({ ...workout, end: 0, pause: 0 })} />
            </>}
        </View>}
        {!loaded && tab !== 3 ? <Page>
            <Label kind="title">Twój dziennik</Label>
            {loading ? <ActivityIndicator color={c.accent} /> :
                <Button label={busy ? "Pobieranie…" : "Odśwież dane"} disabled={busy} onPress={() => run(reload)} />}
        </Page> : tab === 0 ? <Page>
            <Label kind="title">Dziś</Label>
            <Label kind="muted">{day.split("-").reverse().join(".")} · {account?.nickname || (demo ? "Demo" : "Gość")}</Label>
            <Section title="Trening">
                {diary.plans.filter(plan => diary.booked.includes(plan.id)).map(plan => <Label key={plan.id}>{plan.name}</Label>)}
                <Label>Wykonane serie · {diary.sets.length}</Label>
                <Button primary label={workout ? "Wróć do treningu" : "Dodaj serię"} onPress={() => setTab(1)} />
            </Section>
            <Section title="Dieta">
                <Label kind="bold">{total("calories")} kcal</Label>
                <Label>Białko {total("protein")} g · Węglowodany {total("carbs")} g · Tłuszcz {total("fat")} g</Label>
                {diary.meals.some(m => [m.protein, m.carbs, m.fat].includes(null)) && <Label kind="muted">+ oznacza niepełne dane o składzie.</Label>}
                <Button label="Dodaj posiłek" onPress={() => setTab(2)} />
            </Section>
            <Section title="Woda">
                <Label>{diary.water} / {diary.target} ml</Label>
                <View style={styles.row}>
                    {[250, 500].map(ml => <View key={ml} style={styles.main}>
                        <Button label={"+ " + ml + " ml"} disabled={busy} onPress={() => run(() => water(ml))} />
                    </View>)}
                </View>
            </Section>
            <ActiveCalories live={live} key={day} rates={rates} diary={diary} draft={draft} change={value => { setActivity(value); setNotice(""); }} sensor={steps}
                save={settings => run(async () => {
                    if (account) await client.saveWorkout(settings);
                    if (guest) history.current.sets = updateWorkout(history.current.sets, settings);
                    generation.current++;
                    setDiary(d => ({ ...d, sets: updateWorkout(d.sets, settings) }));
                    setWorkout(current => current?.id === settings.workoutId
                        ? { ...current, restMode: settings.restMode, intensity: level(settings), workoutType: settings.workoutType } : current);
                })}
                source={options.steps} enabled={settings.steps} busy={busy}
                enable={showOption("steps", !!account) ? () => run(() => change("steps", true)) : undefined} />
            {account && <>
                <Label kind="muted">Na koncie zapiszesz ręczne wpisy kroków, wagi i minut. Odczyty z telefonu pozostają na urządzeniu.</Label>
                <Button small disabled={!manual || busy} label="Zapisz aktywność dnia" onPress={() => run(() => store(manual))} />
                {week.days.some(row => row.day === day) && <Button small disabled={busy} label="Usuń wpis aktywności" onPress={() => run(() => store(null))} />}
                {!!notice && <Label kind="muted">{notice}</Label>}
            </>}
            <Weekly rows={weekStats(account ? [...week.prior, ...diary.sets] : guest ? history.current.sets : diary.sets,
                week.days, draft, diary.weightKg, { ...priorRates, ...rates }, live, settings.steps ? { ...localSteps, [day]: steps } : undefined)} />
            {settings.steps && weekDates(day)[0] < day && <Button small disabled={busy} label="Odczytaj kroki z tego tygodnia" onPress={() => run(async () => {
                const dates = weekDates(day).filter(d => d < day);
                const values: Record<string, number | null> = {};
                for (const [i, date] of dates.entries()) values[date] = await countSteps(false, dates.length - i);
                setLocalSteps(values);
            })} />}
            {account && <Button small label="Odśwież dane" disabled={busy} onPress={() => run(reload)} />}
        </Page> : tab === 1 ? <Training rates={rates} bodyKg={bodyKg} live={live}
            start={(workoutType, intensity) => {
                const start = Date.now();
                setNow(start);
                setWorkout({ id: randomUUID(), start, day, workoutType, intensity, end: 0, pause: 0 });
            }}
            defaults={draft} activeEffort={workout?.intensity} activeType={workout?.workoutType} diary={diary} busy={busy} run={run}
            loadHistory={async (end, type) => {
                if (account) return client.workoutHistory(end, type);
                const sets = guest ? [...history.current.sets].reverse() : diary.sets;
                return { sets: sets.filter(row => row.day <= end && (!type || row.workoutType === type)) };
            }}
            book={async planId => {
                if (account) await client.book(planId, day);
                if (guest) history.current.schedule.push({ planId, day });
                generation.current++;
                setDiary(d => ({ ...d, booked: [...d.booked, planId] }));
            }} log={writeSet} finish={finish} save={async plan => {
                const saved = account ? await client.addPlan(plan) : { ...plan, id: Date.now() };
                generation.current++;
                setDiary(d => ({ ...d, plans: [saved, ...d.plans] }));
            }} /> : tab === 2 ? <Meals client={client} ai={ai} busy={busy} run={run} meals={diary.meals}
                save={async meal => {
                    const saved = account ? await client.meal(meal) : meal;
                    if (guest) history.current.meals.push(saved);
                    generation.current++;
                    setDiary(d => ({ ...d, meals: [saved, ...d.meals] }));
                }} /> : <Page>
            <Label kind="title">{account?.nickname || (demo ? "Demo" : "Gość")}</Label>
            {account && !expoGo && <Section title="Sesja">
                <Toggle label="Odblokowanie biometrią" value={biometric} disabled={busy} change={value => run(async () => {
                    await queue(() => value ? remember(client.session(), settings) : forgetSession());
                    setBiometric(value);
                })} />
                <Label kind="muted">Biometria chroni ważną sesję i przywraca wybrane opcje po uruchomieniu. Hasła nie zapisujemy.</Label>
            </Section>}
            <Section title="Na telefonie">
                {expoGo ? <Label kind="muted">{Platform.OS === "ios"
                    ? "Expo Go odczytuje kroki z telefonu po Twojej zgodzie. Wynik zostaje na urządzeniu. Apple Health, Face ID i widżety wymagają pełnej aplikacji."
                    : "Expo Go obsługuje stoper w aplikacji. Health Connect i widżety wymagają pełnej aplikacji."}</Label>
                    : <Label kind="muted">Kroki zostają na urządzeniu. Widżet pokazuje serie, wodę i włączone kroki na ekranie głównym. Dodaj go z listy widżetów telefonu.</Label>}
                {(Object.keys(options) as (keyof Settings)[]).filter(key => showOption(key, !!account)).map(key =>
                    <Toggle key={key} label={options[key]} value={settings[key]} disabled={busy} change={value => run(() => change(key, value))} />)}
                {account && !expoGo && push.enabled && (project || push.subscribed) && <>
                    <Toggle label="Push po dodaniu treningu do kalendarza" value={push.subscribed} disabled={busy}
                        change={value => run(async () => {
                            if (value) setPush(await client.subscribe(await pushToken()));
                            else {
                                await client.unsubscribe();
                                setPush({ enabled: true, subscribed: false });
                            }
                        })} />
                    <Label kind="muted">Expo i dostawca systemu dostaną identyfikator powiadomień. Opcja dotyczy bieżącej sesji.</Label>
                </>}
            </Section>
            <Documents base={client.base} />
            {!!client.base && <Button label="Otwórz wersję webową" onPress={() => Linking.openURL(client.base).catch(report)} />}
            <Button label={account ? "Wyloguj" : "Wyjdź z dziennika"} disabled={busy} onPress={exit} />
        </Page>}
        {busy && <ActivityIndicator color={c.accent} />}
        <View style={[styles.nav, { borderColor: c.line, backgroundColor: c.paper }]}>
            {tabs.map((name, index) => <View key={name} style={styles.main}>
                <Button small label={index === 3 && guest ? "Gość" : name} primary={tab === index}
                    disabled={busy && index === 3 && guest} onPress={() => {
                        Keyboard.dismiss();
                        if (index === 3 && guest) setBatch(guestBatch(history.current, diary, randomUUID(), workout));
                        setTab(index);
                    }} />
            </View>)}
        </View>
    </>;
}
