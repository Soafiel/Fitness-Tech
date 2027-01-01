import { t } from "./i18n";
import { useEffect, useMemo, useState } from "react";
import { SeriesChart } from "./SeriesChart";
import { Load, Skeleton } from "./Load";
import { pages, read } from "./pages";
import { Journal } from "./useDiary";
import { Analysis, Entry, format } from "./domain";
import { ProfileSummary } from "./OneRep";
import { usesBodyWeight } from "./energy/sets";
import { historyFor } from "./strength";
import { api, message } from "./api";

function History({ points }: Pick<Analysis, "points">) {
    const [expanded, setExpanded] = useState(false);
    const rows = [...points].reverse();
    const visible = expanded ? rows : rows.slice(0, 7);

    return <section>
        <h2>{t("Ostatnie treningi")}</h2>
        <table>
            <thead>
                <tr><th>{t("Data")}</th><th>1RM (kg)</th><th>{t("Objętość (kg)")}</th></tr>
            </thead>
            <tbody>
                {visible.map(point => <tr key={point.day}>
                    <td>{point.day}</td>
                    <td>{point.max == null ? t("b.d.") : format(point.max)}</td>
                    <td>{format(point.volume)}</td>
                </tr>)}
            </tbody>
        </table>
        {rows.length > 7 && <button className="link" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? t("Pokaż mniej") : t("Pokaż wszystkie treningi")}
        </button>}
    </section>;
}

export function Progress({ journal }: { journal: Journal }) {
    return <Load journal={journal} request={async signal => ({ value: await read<Entry[]>("sets/exercises", signal) })}>
        {rows => <Exercises journal={journal} sets={rows ?? journal.data.sets} />}
    </Load>;
}

function Exercises({ journal, sets }: { journal: Journal; sets: Entry[] }) {
    const names = useMemo(() => Array.from(new Map(sets.map(item => [item.exercise.toLowerCase(), item.exercise])).values()), [sets]);
    const [exercise, setExercise] = useState(names[0]);
    const [permission, setPermission] = useState(!journal.guest);
    if (!exercise) return <section className="empty"><h2>{t("Jak zmienia się Twoja siła?")}</h2><p>{t("Dodaj pierwszą serię w zakładce Trening, żeby zobaczyć historię wyników i proponowane obciążenia.")}</p></section>;
    return <div className="stack">
        <section>
            <label>{t("Ćwiczenie")}<select value={exercise} onChange={event => setExercise(event.target.value)}>{names.map(name => <option key={name}>{name}</option>)}</select></label>
        </section>
        {!permission && !usesBodyWeight(exercise) ? <section className="stack">
            <p>{t("Analiza prześle na nasz serwer daty i parametry serii bez nazwy ćwiczenia. Wyniku nie zapisujemy na koncie. Zgoda działa do zamknięcia tego widoku.")}</p>
            <button className="outline" onClick={() => setPermission(true)}>{t("Zgadzam się na analizę serii")}</button>
        </section> : <Load key={exercise} journal={journal} request={async signal => ({ value: await pages("sets", { exercise }, signal, 5000) })}>
            {rows => <Results sets={rows ?? sets} exercise={exercise} />}
        </Load>}
    </div>;
}

function Results({ sets, exercise }: { sets: Entry[]; exercise: string }) {
    const [analysis, setAnalysis] = useState<Analysis>();
    const [error, setError] = useState("");
    const history = useMemo(() => historyFor(sets, exercise), [sets, exercise]);
    const maxima = analysis?.points.flatMap(point => point.max == null ? [] : [point.max]) ?? [];

    useEffect(() => {
        if (!exercise || usesBodyWeight(exercise)) return;
        const controller = new AbortController();
        setAnalysis(undefined);
        setError("");
        const input = history.map(({ day, kg, reps, fatigue, rir, testedMax }) => ({ day, kg, reps, fatigue, rir, testedMax }));
        if (input.length) api<Analysis>("/engine/analyze", { sets: input }, "POST",
            AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]))
            .then(result => { if (!controller.signal.aborted) setAnalysis(result); })
            .catch(error => { if (!controller.signal.aborted) setError(message(error)); });
        return () => controller.abort();
    }, [history, exercise]);

    if (!history.length) return <p>{t("Brak treningów w tym okresie.")}</p>;

    if (usesBodyWeight(exercise)) {
        const days = new Map<string, number[]>();
        for (const { day, reps } of history) {
            if (!days.has(day)) days.set(day, []);
            days.get(day)!.push(reps);
        }
        return <section>
            <div className="stats">
                <div><small>{t("Najwięcej powtórzeń w serii")}</small><b>{Math.max(...history.map(row => row.reps))}</b></div>
                <div><small>{t("Serie")}</small><b>{history.length}</b></div>
                <div><small>{t("Powtórzenia")}</small><b>{history.reduce((sum, row) => sum + row.reps, 0)}</b></div>
            </div>
            <h2>{t("Ostatnie treningi")}</h2>
            <table>
                <thead><tr><th>{t("Data")}</th><th>{t("Serie")}</th><th>{t("Powtórzenia")}</th></tr></thead>
                <tbody>{Array.from(days).reverse().slice(0, 7).map(([day, reps]) => <tr key={day}>
                    <td>{day}</td><td>{reps.length}</td><td>{reps.reduce((a, b) => a + b, 0)}</td>
                </tr>)}</tbody>
            </table>
        </section>;
    }

    return <div className="stack">
        <section>
            <div className="stats">
                <div><small>{t("Największy ciężar")}</small><b>{format(Math.max(...history.map(item => item.kg)))} kg</b></div>
                <div><small>{t("Szacowane 1RM")}</small><b>{maxima.length ? format(Math.max(...maxima)) + " kg" : t("b.d.")}</b></div>
                <div><small>{t("Suma objętości")}</small><b>{analysis ? format(analysis.volume) + " kg" : t("b.d.")}</b></div>
            </div>
            {!analysis && !error && <Skeleton compact label={t("Obliczam wyniki…")} />}
            {analysis && <ProfileSummary profile={analysis.profile} />}
            <small>{t("Wyniki 1RM obejmują serie do 12 powtórzeń z zapasem. Objętość uwzględnia wszystkie wykonane powtórzenia.")}</small>
        </section>
        {new Set(history.map(item => item.day)).size > 1 && <section className="progress-chart">
            <h2>{t("Najcięższe serie")}</h2>
            <small>{t("Największy ciężar z każdego z ostatnich 10 dni treningowych. Wybierz punkt, żeby zobaczyć serię.")}</small>
            <SeriesChart key={exercise} sets={history} />
        </section>}
        {error && <div role="alert">{error}</div>}
        {analysis && <div className="grid">
            <History key={exercise} points={analysis.points} />
            <section>
                <h2>{analysis.weeks.length ? t("Propozycja na 3 tygodnie") : t("Kolejny trening")}</h2>
                <p className="hint">{analysis.plateau && <b>{t("Możliwa stagnacja.")} </b>}{t(analysis.reason)}</p>
                {analysis.weeks.map((weight, i) => <div key={i} className="row"><span>{t("Tydzień")} {i + 1}</span><b>{format(weight)} kg × {analysis.reps}</b></div>)}
                <p>{t("Uwzględnij też swoje samopoczucie i ciężary dostępne na siłowni.")}</p>
            </section>
        </div>}
    </div>;
}
