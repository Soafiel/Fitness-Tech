import { t } from "./i18n";
import { useMemo, useState } from "react";
import { effective, Entry, estimate, exercises, format, methods, ordered, StrengthProfile } from "./domain";
import { calibrate, historyFor } from "./strength";
import { Journal } from "./useDiary";
import { Load } from "./Load";
import { pages, read } from "./pages";

export function ProfileSummary({ profile }: { profile: StrengthProfile }) {
    return <div className="strength-summary">
        <b>{profile.samples ? t("Dopasowanie") : t("Wzór startowy")} · {profile.method}</b>
        {profile.samples ? <small>{t("Liczba porównań z pomiarem ·")} {profile.samples}. {t("Średni błąd na tych danych wyniósł")} {format(profile.error!)}%.
            {profile.samples < 3 && t(" To wstępne dopasowanie.")}</small> :
            <small>{t("Aby dopasować wynik, oznacz w treningu zmierzone 1RM. Porównamy je z serią tego ćwiczenia z tego samego dnia lub z poprzednich 7 dni.")}</small>}
        {profile.tested !== null && <small>{t("Najlepsze potwierdzone 1RM ·")} {format(profile.tested)} kg</small>}
    </div>;
}

export function Reserve({ value, change, training = false }: { value: string; change: (value: string) => void; training?: boolean }) {
    return <label>{training ? t("Zapas lub pomiar") : t("Zapas (RIR)")}
        <select aria-label={t("Zapas (RIR)")} value={value} onChange={event => change(event.target.value)}>
            <option value="">{t("Bez RIR")}</option>
            {[0, 1, 2, 3, 4, 5].map(count => <option value={count} key={count}>RIR {count}</option>)}
            {training && <option value="test">{t("Potwierdzone 1RM")}</option>}
        </select>
    </label>;
}

export function OneRep({ journal }: { journal: Journal }) {
    return <Load journal={journal} request={async signal => ({ value: await read<Entry[]>("sets/exercises", signal) })}>
        {rows => <ExercisePicker journal={journal} sets={rows ?? journal.data.sets} />}
    </Load>;
}

function ExercisePicker({ journal, sets }: { journal: Journal; sets: Entry[] }) {
    const { plans } = journal.data;
    const names = [...exercises.map(t), ...plans.flatMap(plan => plan.exercises.map(item => item.exercise)), ...sets.map(item => item.exercise)];
    const options = Array.from(new Map(names.map(name => [name.trim().toLowerCase(), name.trim()])).values());
    const [exercise, setExercise] = useState(() => ordered(sets).at(-1)?.exercise.trim().toLowerCase() || options[0].toLowerCase());
    return <Load key={exercise} journal={journal} request={async signal => ({ value: await pages("sets", { exercise }, signal, 5000) })}>
        {rows => <Calculator sets={rows ?? sets} exercise={exercise} options={options} setExercise={setExercise} />}
    </Load>;
}

function Calculator({ sets, exercise, options, setExercise }: {
    sets: Entry[]; exercise: string; options: string[]; setExercise: (value: string) => void;
}) {
    const history = useMemo(() => historyFor(sets, exercise), [sets, exercise]);
    const profile = useMemo(() => calibrate(history), [history]);
    const recent = history.slice().reverse().filter(item => effective(item) <= 12).slice(0, 10);
    const initial = recent.find(item => effective(item) > 1) ?? recent[0];
    const [weight, setWeight] = useState(initial?.kg.toString() ?? "");
    const [reps, setReps] = useState(initial?.reps.toString() ?? "");
    const [reserve, setReserve] = useState(initial?.rir?.toString() ?? "");
    const entry = { kg: +weight, reps: +reps, rir: reserve === "" ? null : +reserve };
    const valid = +weight >= 0.1 && +weight <= 1000 && +reps >= 1 && Number.isInteger(+reps);
    const max = valid ? estimate(entry, profile.method) : null;

    function load(item?: Entry) {
        setWeight(item?.kg.toString() ?? "");
        setReps(item?.reps.toString() ?? "");
        setReserve(item?.rir?.toString() ?? "");
    }

    return <div className="grid one-rep">
        <section>
            <h2>{t("Jedno powtórzenie")}</h2>
            <label>{t("Ćwiczenie")}<select aria-label={t("Wybierz ćwiczenie")} value={exercise} onChange={event => {
                setExercise(event.target.value);
            }}>
                {options.map(name => <option key={name} value={name.toLowerCase()}>{name}</option>)}
            </select></label>
            {!!recent.length && <label>{t("Ostatnie serie")}<select aria-label={t("Ostatnie serie")} value="" onChange={event => load(recent[+event.target.value])}>
                <option value="" disabled>{t("Wczytaj z treningu")}</option>
                {recent.map((item, i) => <option key={item.id} value={i}>{item.day} · {format(item.kg)} kg × {item.reps}
                    {item.testedMax ? t(" · pomiar") : item.rir != null ? " · RIR " + item.rir : ""}</option>)}
            </select></label>}
            <div className="columns">
                <label>{t("Ciężar (kg)")}<input type="number" inputMode="decimal" min="0.1" max="1000" step="0.01"
                    value={weight} onChange={event => setWeight(event.target.value)} /></label>
                <label>{t("Powtórzenia")}<input type="number" inputMode="numeric" min="1" max="12"
                    value={reps} onChange={event => setReps(event.target.value)} /></label>
            </div>
            <Reserve value={reserve} change={setReserve} />
            <small>{t("RIR to liczba powtórzeń, które jeszcze dasz radę wykonać. Jeśli nie wiesz, zostaw „Bez RIR”.")}</small>
            {effective(entry) > 12 && <p role="alert">{t("Do oszacowania 1RM użyj serii do 12 powtórzeń łącznie z zapasem.")}</p>}
        </section>
        <div className="stack">
            <section className="rest result-card">
                <b>{max && effective(entry) === 1 ? t("Ciężar jednego powtórzenia") : t("Szacowane 1RM")}</b>
                {max ? <strong>{format(max)} <span>kg</span></strong> : <p>{t("Uzupełnij ciężar i powtórzenia, żeby zobaczyć wynik.")}</p>}
                {max && effective(entry) > 1 && <div className="method-list">
                    {methods.map(method => <div className="row" key={method}>
                        <span>{method}{profile.method === method && <em>Auto</em>}</span>
                        <b>{format(estimate(entry, method)!)} kg</b>
                    </div>)}
                </div>}
                {max && <details>
                    <summary>{t("Procenty 1RM")}</summary>
                    {[60, 70, 80, 90].map(percent => <div className="row" key={percent}>
                        <span>{percent}% 1RM</span><b>{format(max * percent / 100)} kg</b>
                    </div>)}
                </details>}
            </section>
            <section><ProfileSummary profile={profile} /></section>
        </div>
    </div>;
}
