import { level, effortFields, type Level } from "./workouts/types";
import { Intensity, WorkoutSelect, WorkoutTag } from "./WorkoutSelect";
import type { WorkoutCategory } from "./workouts/types";
import { SetCalories } from "./SetCalories";
import { estimate as activity, inputsFor } from "./energy/estimate";
import { approx, breakKcal, setEnergy, usesBodyWeight, type Rates } from "./energy/sets";
import { energyRates } from "./pages";
import { ImportPlan } from "./Transfer";
import { downloadPlan } from "./planTransfer";
import { WatchPanel } from "./WatchPanel";
import { Stopwatch, useLiveWorkout } from "./stopwatch";
import { t } from "./i18n";
import { discardDraft, Draft, lastLoad, readRest, storeWorkout } from "./workout";
import { Schedule } from "./Schedule";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Entry, estimate, Exercise, first, format, localDay, matches, Method, ordered, Plan } from "./domain";
import { Reserve } from "./OneRep";
import { calibrate, historyFor } from "./strength";
import { Remove } from "./Remove";
import { useRestAlert } from "./restAlert";
import { Journal } from "./useDiary";

function kilograms(value: string) {
    return Number(value.replace(",", "."));
}

function fields(data: FormData): Exercise {
    return {
        exercise: String(data.get("exercise")).trim(),
        kg: kilograms(String(data.get("kg"))),
        sets: Number(data.get("sets") || 1),
        reps: Number(data.get("reps"))
    };
}

type CounterProps = {
    name: string;
    title: string;
    initial: number;
    max: number;
    min?: number;
    jump?: number;
};

function Counter({ name, title, initial, max, min = 1, jump = 1 }: CounterProps) {
    const field = useRef<HTMLInputElement>(null);
    const weight = name === "kg";

    function validate(input: HTMLInputElement) {
        const amount = kilograms(input.value);
        const valid = /^[0-9]*([.,][0-9]{1,2})?$/.test(input.value) && amount >= min && amount <= max;
        input.setCustomValidity(valid || !input.value ? "" : t("Podaj ciężar od 0,1 do 1000 kg z maksymalnie dwoma miejscami po przecinku."));
    }

    function adjust(direction: number, step = jump) {
        const input = field.current!;
        const amount = kilograms(input.value) || 0;
        input.value = String(Math.min(max, Math.max(min, Math.round((amount + step * direction) * 100) / 100)));
        input.dispatchEvent(new Event("input", { bubbles: true }));
    }

    return <div className="stepper">
        <span className="label">{title}</span>
        <div className="counter">
            <button type="button" aria-label={t("Zmniejsz ") + title} onClick={() => adjust(-1)}>−</button>
            <input ref={field} name={name} type={weight ? "text" : "number"} aria-label={title} inputMode={weight ? "decimal" : "numeric"}
                min={min} max={max} step={weight ? undefined : 1} required defaultValue={initial} onFocus={event => event.currentTarget.select()}
                onInput={weight ? event => validate(event.currentTarget) : undefined}
                onKeyDown={event => {
                    if (!weight || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
                    event.preventDefault();
                    adjust(event.key === "ArrowUp" ? 1 : -1, 0.01);
                }} />
            <button type="button" aria-label={t("Zwiększ ") + title} onClick={() => adjust(1)}>+</button>
        </div>
    </div>;
}

type InputsProps = {
    value: Exercise;
    plan?: boolean;
    selected?: boolean;
    bodyKg?: number | null;
};

function Inputs({ value, bodyKg, plan = false, selected = false }: InputsProps) {
    const [name, setName] = useState(value.exercise);
    return <>
        {selected ? <input type="hidden" name="exercise" value={value.exercise} /> : <label>{t("Ćwiczenie")}
            <input name="exercise" list="exercises" required pattern=".*\S.*" maxLength={80}
                defaultValue={value.exercise} onChange={event => setName(event.target.value)} onFocus={event => event.target.select()} />
        </label>}
        {usesBodyWeight(selected ? value.exercise : name) && <div>
            <small>{t("Wpisz masę ciała razem z dodatkowym obciążeniem. Jeśli ważysz 80 kg i dodajesz 10 kg, wpisz 90 kg.")}</small>
            {!!bodyKg && <button className="link" type="button" onClick={event => {
                const input = event.currentTarget.form?.elements.namedItem("kg");
                if (input instanceof HTMLInputElement) {
                    input.value = String(bodyKg);
                    input.dispatchEvent(new Event("input", { bubbles: true }));
                }
            }}>{t("Użyj masy ciała")} · {format(bodyKg)} kg</button>}
        </div>}
        <div className="columns measurements">
            <Counter name="kg" title={t("Ciężar (kg)")} min={0.1} max={1000} initial={value.kg} jump={2.5} />
            <Counter name="reps" title={t("Powtórzenia")} max={100} initial={value.reps} />
        </div>
        {plan && <Counter name="sets" title={t("Serie")} max={20} initial={value.sets} />}
    </>;
}

export function Plans({ journal, start }: { journal: Journal; start: (plan: Plan) => void }) {
    const [creating, setCreating] = useState(false);
    const [editing, setEditing] = useState<number>();
    const [position, setPosition] = useState<number>();
    const showForm = creating || !journal.data.plans.length;
    const [items, setItems] = useState<Exercise[]>([]);
    const [name, setName] = useState("");
    const [intensity, setIntensity] = useState<Level>("regular");
    const [workoutType, setWorkoutType] = useState<WorkoutCategory>(null);
    const [filter, setFilter] = useState<WorkoutCategory>(null);
    const visible = journal.data.plans.filter(plan => !filter || plan.workoutType === filter);

    function append(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const item = fields(new FormData(event.currentTarget));
        setItems(position === undefined ? [...items, item] : items.map((old, i) => i === position ? item : old));
        setPosition(undefined);
    }

    function open(plan?: Plan) {
        setEditing(plan?.id);
        setName(plan?.name ?? "");
        setWorkoutType(plan?.workoutType ?? null);
        setIntensity(level(plan));
        setItems(plan?.exercises ?? []);
        setPosition(undefined);
        setCreating(!!plan);
        window.scrollTo(0, 0);
    }

    function move(index: number, step: number) {
        const next = [...items];
        next.splice(index + step, 0, ...next.splice(index, 1));
        setItems(next);
    }

    async function create() {
        const plan = { name: name.trim(), workoutType, ...effortFields(intensity), exercises: items };
        const saved = editing === undefined ? await journal.add("plans", plan) : await journal.edit("plans", { ...plan, id: editing });
        if (saved) { setFilter(null); open(); }
    }

    return <>
        <ImportPlan journal={journal} />
        <div className="grid plans" data-creating={showForm}>
            {!!journal.data.plans.length && <div className="plan-tabs">
                <button aria-pressed={!creating} onClick={() => open()}>{t("Moje plany (")}{journal.data.plans.length})</button>
                <button aria-pressed={creating} onClick={() => setCreating(true)}>{editing ? t("Edytuj plan") : t("Nowy plan")}</button>
            </div>}
            <section>
                <h2>{editing ? t("Edytuj plan") : t("Nowy plan")}</h2>
                <label>{t("Nazwa planu")}<input placeholder={t("np. Góra ciała A")} value={name} onChange={event => setName(event.target.value)} maxLength={80} /></label>
                <div className="workout-options">
                    <WorkoutSelect value={workoutType} change={setWorkoutType} />
                    <Intensity value={intensity} change={setIntensity} />
                </div>
                {items.map((item, index) => <div key={index} className="plan-item">
                    <div className="row"><b>{item.exercise}</b><small>{item.sets} × {item.reps} · {format(item.kg)} kg</small></div>
                    <div className="row">
                        <button className="link" disabled={position !== undefined} onClick={() => setPosition(index)}>{t("Zmień")}</button>
                        <button className="link" disabled={position !== undefined || !index} onClick={() => move(index, -1)}>{t("Wyżej")}</button>
                        <button className="link" disabled={position !== undefined || index === items.length - 1} onClick={() => move(index, 1)}>{t("Niżej")}</button>
                        <Remove label={item.exercise} busy={journal.busy || position !== undefined} action={() => setItems(items.filter((_, i) => index !== i))} />
                    </div>
                </div>)}
                <hr />
                <form key={String(editing) + "-" + position} autoComplete="off" onSubmit={append}>
                    <Inputs value={position === undefined ? first : items[position]} plan />
                    <button className="outline" disabled={(position === undefined && items.length >= 30) || journal.busy}>{position === undefined ? t("Dodaj ćwiczenie") : t("Zapisz ćwiczenie")}</button>
                    {position !== undefined && <button className="link" type="button" onClick={() => setPosition(undefined)}>{t("Anuluj zmianę ćwiczenia")}</button>}
                    <button className="primary" type="button" disabled={!name.trim() || !items.length || journal.busy || position !== undefined} onClick={create}>{editing ? t("Zapisz plan") : t("Dodaj plan")}</button>
                    {editing && <button type="button" className="link" onClick={() => open()}>{t("Anuluj")}</button>}
                </form>
            </section>
            <div className="stack">
                {!journal.data.plans.length && <section className="empty">
                    <h2>{t("Tu znajdziesz swoje plany")}</h2>
                    <p>{t("Dodaj ćwiczenia do planu. Podczas treningu podpowiemy Ci kolejność i liczbę serii.")}</p>
                </section>}
                {!!journal.data.plans.length && <Schedule journal={journal} start={start} />}
                {!!journal.data.plans.length && <WorkoutSelect filter value={filter} change={setFilter} />}
                {filter && !visible.length && <p>{t("Brak planów tego rodzaju.")}</p>}
                {visible.map(plan => <section key={plan.id}>
                    <div className="row"><h2>{plan.name}</h2><Remove label={plan.name} busy={journal.busy || editing === plan.id} action={() => journal.remove("plans", plan.id)} /></div>
                    <WorkoutTag value={plan.workoutType} />
                    {plan.exercises.map((item, i) => <div key={i} className="row"><span>{item.exercise}</span><b>{item.sets} × {item.reps} · {format(item.kg)} kg</b></div>)}
                    <button className="link wide" onClick={() => downloadPlan(plan)}>{t("Eksportuj plan JSON")}</button>
                    <button className="outline wide" onClick={() => open(plan)}>{t("Edytuj plan")}</button>
                    <button className="primary wide" onClick={() => start(plan)}>{t("Rozpocznij trening")}</button>
                </section>)}
            </div>
        </div>
    </>;
}

function EditSet({ item, journal }: { item: Entry; journal: Journal }) {
    const [editing, setEditing] = useState(false);
    const [reserve, setReserve] = useState("");

    async function save(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const { exercise, kg, reps } = fields(new FormData(event.currentTarget));
        const testedMax = reserve === "test";
        const rir = testedMax ? 0 : reserve === "" ? null : +reserve;
        if (testedMax && reps !== 1) {
            alert(t("Pomiar 1RM wymaga jednego powtórzenia."));
            return;
        }
        if (await journal.edit("sets", { ...item, exercise, kg, reps, rir, testedMax })) setEditing(false);
    }

    if (!editing) return <button className="link" onClick={() => {
        setReserve(item.testedMax ? "test" : String(item.rir ?? ""));
        setEditing(true);
    }}>{t("Edytuj serię")}</button>;

    return <form className="edit-set" onSubmit={save}>
        <Inputs value={{ ...item, sets: 1 }} />
        <Reserve value={reserve} change={setReserve} training />
        <button disabled={journal.busy} className="primary">{t("Zapisz serię")}</button>
        <button type="button" className="link" onClick={() => setEditing(false)}>{t("Anuluj")}</button>
    </form>;
}

type RestProps = {
    workoutKey?: string;
    day: string;
    signal: number;
    clock: HTMLSpanElement | null;
    alerts: ReturnType<typeof useRestAlert>;
};

function Rest({ workoutKey, day, signal, clock, alerts }: RestProps) {
    const panel = useRef<HTMLElement>(null);
    const countdown = useRef<HTMLElement>(null);
    const [saved] = useState(() => readRest(workoutKey, day));
    const [duration, setDuration] = useState(saved?.duration ?? 90);
    const [left, setLeft] = useState(saved?.end ? Math.max(0, Math.ceil((saved.end - Date.now()) / 1000)) : saved?.left ?? 90);
    const [end, setEnd] = useState(saved?.end && saved.end > Date.now() ? saved.end : 0);

    useEffect(() => {
        if (workoutKey) storeWorkout({ key: workoutKey, day, duration, left, end });
    }, [workoutKey, day, duration, end, left]);

    useEffect(() => {
        if (signal) {
            if (window.matchMedia("(min-width: 761px)").matches) {
                panel.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
            } else {
                countdown.current?.scrollIntoView({ block: "nearest" });
            }
            alerts.dismiss();
            setLeft(duration);
            setEnd(Date.now() + duration * 1000);
        }
    }, [signal]);

    useEffect(() => {
        if (!end) return;
        let done = false;
        function tick() {
            if (done) return;
            const remaining = Math.max(0, Math.ceil((end - Date.now()) / 1000));
            setLeft(remaining);
            if (!remaining) {
                done = true;
                setEnd(0);
                void alerts.finish();
            }
        }
        const timer = setInterval(tick, 250);
        document.addEventListener("visibilitychange", tick);
        return () => {
            clearInterval(timer);
            document.removeEventListener("visibilitychange", tick);
        };
    }, [end, alerts.enabled, alerts.sound]);

    function toggle() {
        if (end) return setEnd(0);
        alerts.dismiss();
        alerts.prepare();
        setLeft(left || duration);
        setEnd(Date.now() + (left || duration) * 1000);
    }

    function reset(seconds: number) {
        alerts.dismiss();
        setEnd(0);
        setLeft(seconds);
        setDuration(seconds);
    }

    const time = [Math.floor(left / 60), left % 60].map(n => String(n).padStart(2, "0")).join(":");
    const indicator = end ? time : !left ? t("Gotowe") : left < duration ? t("Pauza") : "";

    return <section className="rest timer" ref={panel}>
        {clock && indicator && createPortal(indicator, clock)}
        <div className="row"><b>{left ? t("Przerwa między seriami") : t("Koniec przerwy")}</b>
            <select aria-label={t("Długość przerwy")} value={duration} onChange={event => reset(+event.target.value)}>
                {[30, 60, 90, 120, 150, 180, 240, 300].map(s => <option key={s} value={s}>{s} s</option>)}
            </select>
        </div>
        <div className="row">
            <strong ref={countdown} role="timer">{time}</strong>
            <div className="actions">
                <button aria-label={t("Resetuj")} onClick={() => reset(duration)}>{t("Resetuj")}</button>
                <button className="primary" aria-label={end ? t("Wstrzymaj") : "Start"} onClick={toggle}>{end ? t("Wstrzymaj") : "Start"}</button>
            </div>
        </div>
        <progress aria-label={t("Przerwa między seriami")} value={left} max={duration} />
        <div className="alert-options">
            <button type="button" aria-pressed={alerts.sound} onClick={alerts.toggleSound}>
                {alerts.sound ? t("Wycisz") : t("Włącz dźwięk i wibracje")}
            </button>
            <button type="button" aria-pressed={alerts.enabled} onClick={alerts.toggleNotifications}>
                {alerts.enabled ? t("Wyłącz powiadomienia") : t("Włącz powiadomienia")}
            </button>
        </div>
        {alerts.status && <small role="status">{alerts.status}</small>}
        {alerts.finished && createPortal(<div className="rest-notice">
            <div role="status"><b>{t("Koniec przerwy")}</b><span>{t("Czas na kolejną serię.")}</span></div>
            <button onClick={alerts.dismiss}>OK</button>
        </div>, document.body)}
    </section>;
}

type TrainingProps = {
    timer: Stopwatch;
    end: (kg: number | null, rates?: Rates) => void;
    workoutKey?: string;
    restore?: Draft;
    clock: HTMLSpanElement | null;
    day: string;
    journal: Journal;
    plan?: Plan;
    changePlan: (plan?: Plan) => void;
    openPlans: () => void;
};

export function Training({ timer, end, workoutKey, restore, clock, day, journal, plan, changePlan, openPlans }: TrainingProps) {
    const [saved] = useState(() => restore && JSON.stringify(restore.plan) === JSON.stringify(plan)
        && (!plan || plan.exercises[restore.index]) ? restore : undefined);
    const defaults = inputsFor(day, journal.activityInput);
    const [chosenType, setChosenType] = useState<WorkoutCategory | undefined>(saved?.workoutType);
    const [effort, setEffort] = useState<Level | undefined>(saved && level(saved));
    const firstSet = timer.watch && journal.data.sets.find(row => row.workoutId === timer.watch?.id);
    const workoutType = firstSet ? firstSet.workoutType ?? null : chosenType !== undefined
        ? chosenType : plan?.workoutType ?? defaults.workoutType ?? null;
    const intensity = firstSet ? level(firstSet) : effort ?? level(plan ?? defaults);
    const [index, setIndex] = useState(saved?.index ?? 0);
    const [counts, setCounts] = useState<number[]>(saved?.counts ?? []);
    const done = counts[index] || 0;
    const [reserve, setReserve] = useState(saved?.reserve ?? "");
    const [signal, setSignal] = useState(0);
    const alerts = useRestAlert();
    const [notice, setNotice] = useState(saved ? t("Przywrócono trening po odświeżeniu.") : "");
    const [initial] = useState<Exercise>(() => {
        const previous = ordered(journal.data.sets.filter(item => item.day <= day && !item.testedMax)).at(-1);
        return previous ? { ...previous, sets: 3 } : first;
    });
    const current = plan?.exercises[index] ?? initial;
    const form = useRef<HTMLFormElement>(null);
    const submit = useRef<HTMLButtonElement>(null);
    const [draft, setDraft] = useState(saved?.input);
    const [exercise, setExercise] = useState(draft?.exercise ?? current.exercise);
    const active = useRef(Boolean(saved || plan));
    const selectedName = plan ? current.exercise : exercise;
    const last = useMemo(() => lastLoad(journal.data.sets, selectedName, day), [journal.data.sets, selectedName, day]);

    useEffect(() => {
        const viewport = window.visualViewport ?? window;
        let frame = 0;
        function revealSubmit() {
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
                const input = document.activeElement;
                if (!(input instanceof HTMLInputElement) || input.form !== form.current || !submit.current
                    || !["kg", "reps"].includes(input.name) || !window.matchMedia("(max-width: 760px)").matches) return;
                const visible = window.visualViewport;
                const top = visible?.offsetTop ?? 0;
                const bottom = top + (visible?.height ?? window.innerHeight);
                const inset = parseFloat(getComputedStyle(document.documentElement).scrollPaddingBottom) || 0;
                const limit = Math.min(bottom - 12, window.innerHeight - inset);
                const needed = submit.current.getBoundingClientRect().bottom - limit;
                const room = input.getBoundingClientRect().top - top - 12;
                if (needed > 0 && room > 0) window.scrollBy(0, Math.min(needed, room));
            });
        }
        const element = form.current!;
        element.addEventListener("focusin", revealSubmit);
        viewport.addEventListener("resize", revealSubmit);
        return () => {
            cancelAnimationFrame(frame);
            element.removeEventListener("focusin", revealSubmit);
            viewport.removeEventListener("resize", revealSubmit);
        };
    }, []);

    function persist() {
        if (form.current && workoutKey && active.current) {
            const kg = form.current.elements.namedItem("kg");
            if (kg instanceof HTMLInputElement && !kg.validity.valid) return;
            storeWorkout({ key: workoutKey, day, plan, workoutType, ...effortFields(intensity), index, counts, reserve, input: fields(new FormData(form.current)) });
        }
    }

    useEffect(persist, [workoutKey, day, plan, workoutType, intensity, index, counts, reserve]);

    function applyLoad(kg: number) {
        active.current = true;
        const input = form.current?.elements.namedItem("kg");
        if (input instanceof HTMLInputElement) {
            input.value = String(kg);
            input.setCustomValidity("");
        }
        persist();
    }

    function changed(event: FormEvent<HTMLFormElement>) {
        active.current = true;
        const target = event.target;
        if (target instanceof HTMLInputElement && target.name === "exercise") {
            setExercise(target.value);
            const weight = lastLoad(journal.data.sets, target.value, day);
            if (weight !== undefined) applyLoad(weight);
        }
        persist();
    }

    function switchExercise(i: number) {
        setDraft(undefined);
        setIndex(i);
        setReserve("");
        setNotice("");
    }

    const entries = useMemo(() => ordered(journal.data.sets.filter(item => item.day === day)).reverse(), [journal.data.sets, day]);
    const [rates, setRates] = useState<Rates>();
    const weight = journal.data.weights.filter(row => row.day <= day).at(-1)?.kg ?? (day === localDay() ? journal.goals.body?.weightKg : undefined);
    const { kg: bodyKg } = activity(inputsFor(day, journal.activityInput), weight, 0);
    useEffect(() => {
        if (journal.guest || !entries.length) return;
        const controller = new AbortController();
        setRates(undefined);
        energyRates([day], controller.signal).then(result => {
            if (!controller.signal.aborted) setRates(result);
        });
        return () => controller.abort();
    }, [entries, journal.guest, day]);
    const live = useLiveWorkout(timer.watch);
    const currentEnergy = live && bodyKg != null ? setEnergy(entries, bodyKg, rates,
        entries.filter(row => row.workoutId === live.id), live)?.total ?? breakKcal(bodyKg, live.seconds) : null;
    const volume = entries.reduce((sum, item) => sum + item.kg * item.reps, 0);

    function choosePlan(selected?: Plan) {
        if (selected) timer.start(day);
        active.current = Boolean(selected);
        if (!selected && workoutKey) discardDraft();
        setChosenType(undefined);
        setEffort(undefined);
        changePlan(selected);
        switchExercise(0);
        setExercise(initial.exercise);
        setCounts([]);
        setNotice("");
    }

    async function log(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const { exercise, kg, reps } = fields(new FormData(event.currentTarget));
        const testedMax = reserve === "test";
        if (testedMax && reps !== 1) {
            setNotice(t("Potwierdzone 1RM wymaga jednego powtórzenia. Zmień liczbę powtórzeń albo wybierz zapas."));
            return;
        }
        const rir = testedMax ? 0 : reserve === "" ? null : +reserve;
        const entry = { exercise, kg, reps, day, bodyKg, rir, testedMax, workoutType, ...effortFields(intensity), restMode: firstSet?.restMode ?? "LIGHT" as const, workoutId: timer.start(day).id };
        const focused = document.activeElement;
        if (focused instanceof HTMLInputElement && focused.form === form.current && window.matchMedia("(max-width: 760px)").matches) {
            focused.blur();
        }
        active.current = true;
        persist();
        alerts.prepare();
        let selected: Method | undefined;
        if (!await journal.add("sets", entry, row => { selected = row.method; })) return;
        setReserve("");
        const method = selected ?? calibrate(historyFor([...journal.data.sets, { ...entry, id: Number.MAX_SAFE_INTEGER }], exercise)).method;
        const value = estimate(entry, method);
        setSignal(n => n + 1);
        setNotice(usesBodyWeight(exercise) ? t("Seria dodana · ") + reps + " × " + exercise : testedMax ? t("Zapisano pomiar 1RM · ") + format(kg) + " kg" :
            value == null ? t("Seria dodana. Powyżej 12 powtórzeń z zapasem nie szacujemy 1RM z tej serii.") :
                reps === 1 && !rir ? t("Seria dodana · ") + format(kg) + " kg" :
                    t("Seria dodana · 1RM ≈ ") + format(value) + " kg · " + method);
        if (plan && matches(exercise, current.exercise)) {
            const next = [...counts];
            next[index] = done + 1;
            setCounts(next);
            if (next[index] < current.sets) return;
            const unfinished = plan.exercises.findIndex((item, i) => (next[i] || 0) < item.sets);
            if (unfinished === -1) {
                choosePlan();
                setNotice(t("Gotowe! To była ostatnia seria z planu."));
            } else {
                const following = plan.exercises.findIndex((item, i) => i > index && (next[i] || 0) < item.sets);
                switchExercise(following === -1 ? unfinished : following);
            }
        }
    }

    return <>
        <WatchPanel energy={currentEnergy == null ? undefined : approx(currentEnergy)} timer={timer} day={day} busy={journal.busy} end={() => end(bodyKg, rates)} />
        <div className="grid workout">
            <section>
                <div className="row"><h2>{t("Nowa seria")}</h2>
                    {plan ? <button className="link" disabled={journal.busy} onClick={() => choosePlan()}>{t("Zakończ plan")}</button> :
                        <button className="link" onClick={openPlans}>{t("Moje plany")}</button>}
                </div>
                <form ref={form} autoComplete="off" onInput={changed} onSubmit={log}>
                    {plan?.id === 0 && <b>{plan.name}</b>}
                    {!!journal.data.plans.length && plan?.id !== 0 && <label>{t("Plan treningowy")}
                        <select value={plan?.id ?? ""} disabled={journal.busy}
                            onChange={event => choosePlan(journal.data.plans.find(item => String(item.id) === event.target.value))}>
                            <option value="">{t("Bez planu")}</option>
                            {journal.data.plans.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                        </select>
                    </label>}
                    <div className="workout-options">
                        <WorkoutSelect value={workoutType} change={value => {
                            active.current = true;
                            setChosenType(value);
                        }} disabled={journal.busy || !!firstSet} />
                        <Intensity value={intensity} change={value => {
                            active.current = true;
                            setEffort(value);
                        }} disabled={journal.busy || !!firstSet} />
                    </div>
                    {firstSet && day === localDay() && <small>{t("Rodzaj i intensywność zmienisz na ekranie Dziś.")}</small>}
                    {plan && <>
                        <label>{t("Ćwiczenie z planu")}
                            <select value={index} disabled={journal.busy} onChange={event => {
                                switchExercise(Number(event.target.value));
                            }}>
                                {plan.exercises.map((item, i) => <option key={i} value={i}>
                                    {item.exercise} · {counts[i] || 0}/{item.sets}
                                </option>)}
                            </select>
                        </label>
                        <p className="hint">{done < current.sets ? t("Seria ") + (done + 1) + "/" + current.sets : t("Dodatkowa seria")} · {format(current.kg)} kg × {current.reps}</p>
                    </>}
                    <Inputs bodyKg={bodyKg} key={plan ? plan.id + "-" + index : "free"} value={draft ?? current} selected={!!plan} />
                    {last !== undefined && <div className="row">
                        <small>{t("Ostatni ciężar ·")} {format(last)} kg</small>
                        <button type="button" className="link" onClick={() => applyLoad(last)}>{t("Użyj ciężaru")}</button>
                    </div>}
                    <details className="reserve" key={plan?.id + "-" + index + "-" + day}>
                        <summary>{reserve === "test" ? t("Potwierdzone 1RM") : reserve ? t("Zapas · RIR ") + reserve : t("Zapas (RIR) i pomiar 1RM")}</summary>
                        <Reserve value={reserve} change={setReserve} training />
                        <small>{reserve === "test" ? t("Zapisz w ten sposób wyłącznie swój rzeczywisty maks na jedno powtórzenie.") :
                            t("Opcjonalnie podaj, ile powtórzeń zostało w zapasie. RIR 0 oznacza brak zapasu.")}</small>
                    </details>
                    <button ref={submit} className="primary" disabled={journal.busy}>{t("Dodaj serię")}</button>
                    {notice && <small role="status">{notice}</small>}
                </form>
            </section>
            <div className="stack">
                <Rest workoutKey={workoutKey} day={day} signal={signal} clock={clock} alerts={alerts} />
                <section>
                    <div className="row"><h2>{t("Wykonane serie")}</h2><span className="tag">{entries.length}</span></div>
                    {entries.length ? <>
                        <div className="totals"><span>{t("Łączna objętość")}</span><b>{format(volume)} kg</b></div>
                        {bodyKg ? <SetCalories live={live} sets={entries} kg={bodyKg} rates={rates} />
                            : <small>{t("Wpisz wagę na ekranie Dziś, aby oszacować kalorie.")}</small>}
                        {entries.map((item, i) => <div key={item.id} className="set-row"><div className="row entry">
                            <span className="number">{entries.length - i}</span>
                            <div><b>{item.exercise}</b><small>{format(item.kg)} kg × {item.reps}
                                {item.testedMax ? t(" · pomiar 1RM") : item.rir != null ? " · RIR " + item.rir : ""}</small></div>
                            <Remove label={item.exercise + " · " + (entries.length - i)} busy={journal.busy} action={() => { setNotice(""); journal.remove("sets", item.id); }} />
                        </div><EditSet item={item} journal={journal} />
                        </div>)}
                    </> : <div className="empty"><p>{t("Dodaj pierwszą serię w tym dniu.")}</p><small>{t("Tutaj zobaczysz ciężar i liczbę powtórzeń.")}</small></div>}
                </section>
            </div>
        </div>
    </>;
}
