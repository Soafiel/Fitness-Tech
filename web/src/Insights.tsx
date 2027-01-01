import { usesBodyWeight } from "./energy/sets";
import { Circumferences } from "./Circumferences";
import { History } from "./History";
import { t } from "./i18n";
import { FormEvent, useMemo, useState } from "react";
import { Diary, Entry, format, localDay, Plan } from "./domain";
import { Load } from "./Load";
import { pages, read, reportPeriod } from "./pages";
import { measuredPace, weightPlan } from "./goals";
import { Journal } from "./useDiary";
import { Progress } from "./Progress";
import { Remove } from "./Remove";
import { csv, period, report } from "./reports";
import { shiftDay } from "./sample";

function Measurements({ journal }: { journal: Journal }) {
    const { weights } = journal.data;
    const [day, select] = useState(localDay());
    const [kg, change] = useState(journal.goals.body?.weightKg.toString() ?? "");
    const [saved, setSaved] = useState(false);
    const target = journal.goals.body?.targetKg;
    const plan = journal.goals.body && weightPlan(journal.goals.body);
    const trend = measuredPace(weights);
    const latest = weights.at(-1)?.kg;
    const points = weights.slice(-12);
    const min = Math.min(...points.map(point => point.kg), target ?? Infinity) - 0.5;
    const max = Math.max(...points.map(point => point.kg), target ?? -Infinity) + 0.5;
    const position = (value: number) => (value - min) / (max - min) * 100 + "%";
    const exists = weights.some(entry => entry.day === day);

    async function add(event: FormEvent) {
        event.preventDefault();
        if (await journal.add("weights", { day, kg: +kg })) setSaved(true);
    }

    return <div className="grid">
        <section>
            <h2>{t("Pomiar wagi")}</h2>
            <form onSubmit={add} onChange={() => setSaved(false)}>
                <label>{t("Data pomiaru")}<input type="date" max={localDay()} required value={day} onChange={event => {
                    select(event.target.value);
                    change(weights.find(row => row.day === event.target.value)?.kg.toString() ?? "");
                }} /></label>
                <label>{t("Wynik (kg)")}<input type="number" step="0.1" min="30" max="400" value={kg} required
                    inputMode="decimal" onChange={event => change(event.target.value)} /></label>
                <button className="primary" disabled={journal.busy}>{exists ? t("Zaktualizuj pomiar") : t("Dodaj pomiar")}</button>
                {saved && <small role="status">{t("Zapisano pomiar.")}</small>}
                <small>{t("Jeden pomiar dziennie. Wagę do kalkulatorów zmieniasz oddzielnie w danych profilu.")}</small>
            </form>
            {!!weights.length && <details>
                <summary>{t("Historia pomiarów (")}{weights.length})</summary>
                {[...weights].reverse().map(row => <div key={row.id} className="row">
                    <button className="link" onClick={() => { select(row.day); change(String(row.kg)); setSaved(false); }}>{row.day}</button>
                    <b>{format(row.kg)} kg</b>
                    <Remove label={row.day + " · " + format(row.kg) + " kg"} busy={journal.busy} action={() => { setSaved(false); journal.remove("weights", row.id); }} />
                </div>)}
            </details>}
        </section>
        <section>
            <h2>{t("Droga do celu")}</h2>
            {plan && <>
                <div className="row"><span>{t("Plan tygodniowy")}</span><b>{plan.pace}</b></div>
                <div className="row"><span>{t("Termin w planie")}</span><b>{new Date(plan.end + "T12:00:00").toLocaleDateString(t("pl-PL"))}</b></div>
            </>}
            {trend ? <div className="row">
                <span>{t("Zmiana na tydzień")}<small>{t("Między pomiarami z")} {trend.days} {t("dni")}</small></span>
                <b>{trend.kg > 0 ? "+" : ""}{format(trend.kg)} {t("kg/tydz.")}</b>
            </div> : plan && <small>{t("Porównamy tempo, gdy zapiszesz dwa pomiary w odstępie od 7 do 28 dni.")}</small>}
            {!latest ? <p>{t("Dodaj pierwszy pomiar, żeby zobaczyć wykres.")}</p> : <>
                <div className="row"><b>{t("Ostatni wynik")}</b><b>{format(latest)} kg</b></div>
                <div className="row"><span>{t("Zmiana od początku")}</span><b>{latest > weights[0].kg ? "+" : ""}{format(latest - weights[0].kg)} kg</b></div>
                {target ? <div className="row"><span>{t("Cel")} {format(target)} kg</span><b>{latest === target ? t("Cel osiągnięty") : t("Różnica ") + format(Math.abs(target - latest)) + " kg"}</b></div> :
                    <small>{t("Wybierz wagę docelową w kalkulatorze kalorii.")}</small>}
                <div className="weight-chart" aria-label={t("Ostatnie pomiary w kilogramach")}>
                    {target && <div className="target-line" style={{ bottom: position(target) }} />}
                    {points.map(point => <div key={point.day} title={point.day + " · " + format(point.kg) + " kg"}
                        style={{ height: position(point.kg) }}><span>{format(point.kg)}</span></div>)}
                </div>
                <div className="row"><small>{points[0].day}</small><small>{points.at(-1)?.day}</small></div>
                <small>{t("Ostatnie")} {points.length} {t("pomiarów w kg. Skala od")} {format(min)} {t("do")} {format(max)} kg.{target && t(" Linia oznacza cel.")}</small>
            </>}
        </section>
    </div>;
}

function Summary({ journal }: { journal: Journal }) {
    const [monthly, setMonthly] = useState(false);
    const [anchor, select] = useState(localDay());
    const { start, end } = period(anchor, monthly);

    return <div className="stack reporting">
        <section className="report-controls">
            <div className="columns tools">
                <button aria-pressed={!monthly} onClick={() => setMonthly(false)}>{t("Tydzień")}</button>
                <button aria-pressed={monthly} onClick={() => setMonthly(true)}>{t("Miesiąc")}</button>
            </div>
            <div className="row">
                <button aria-label={t("Poprzedni okres")} onClick={() => select(shiftDay(start, -1))}>‹</button>
                <button className="link" onClick={() => select(localDay())}>{t("Bieżący okres")}</button>
                <button aria-label={t("Następny okres")} disabled={end >= localDay()} onClick={() => select(shiftDay(end, 1))}>›</button>
            </div>
        </section>
        <Load key={start + end} journal={journal} request={signal => reportPeriod(start, end, signal)}>
            {rows => <Period data={rows ?? journal.data} start={start} end={end} monthly={monthly} />}
        </Load>
    </div>;
}

function Period({ data, start, end, monthly }: {
    data: Pick<Diary, "sets" | "meals" | "water" | "weights">; start: string; end: string; monthly: boolean;
}) {
    const result = useMemo(() => report(data, start, end), [data, start, end]);
    const { sets, meals, days, water, weights, workouts, volume, ml, average, nutrients } = result;

    function download() {
        const url = URL.createObjectURL(new Blob([csv(result)], { type: "text/csv;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = "Fitness-Tech_" + start + "_" + end + ".csv";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    return <>
        <section>
            <h2>{monthly ? t("Raport miesięczny") : t("Raport tygodniowy")}</h2>
            <p>{start} – {end}</p>
            <div className="row"><span>{t("Treningi")}</span><b>{workouts}</b></div>
            <div className="row"><span>{t("Serie")}</span><b>{sets.length}</b></div>
            <div className="row"><span>{t("Objętość")}</span><b>{format(volume)} kg</b></div>
            <div className="row"><span>{t("Posiłki")}</span><b>{meals.length}</b></div>
            <div className="row"><span>{t("Średnio na dzień z wpisami (")}{days})</span><b>{average === null ? t("b.d.") : format(average) + " kcal"}</b></div>
            <div className="row"><span>{t("Woda")}</span><b>{format(ml / 1000)} l</b></div>
            <div className="row"><span>{t("Pomiary wagi")}</span><b>{weights.length}</b></div>
            {!!meals.length && <p>{t("Łącznie")} {format(nutrients.totals.calories)} {t("kcal. Średnia obejmuje wyłącznie dni, w których zapisano posiłki.")}</p>}
            <div className="columns report-controls">
                <button className="outline" onClick={download}>{t("Pobierz CSV")}</button>
                <button className="primary" onClick={() => window.print()}>{t("Drukuj / PDF")}</button>
            </div>
            <small className="report-controls">{t("W oknie drukowania wybierz „Zapisz jako PDF”. Raport zawiera dane z wybranego okresu.")}</small>
        </section>
        <section className="print-entries">
            <h2>{t("Fitness-Tech · Wpisy")}</h2>
            {sets.map(row => <p key={row.id}>{row.day} · {row.exercise} · {format(row.kg)} kg × {row.reps}</p>)}
            {meals.map(row => <p key={row.id}>{row.day} · {row.name} · {format(row.grams)} {row.unit} · {format(row.calories)} kcal</p>)}
            {water.map(row => <p key={row.id}>{row.day} {t("· Woda ·")} {row.ml} ml</p>)}
            {weights.map(row => <p key={row.id}>{row.day} {t("· Waga ·")} {format(row.kg)} kg</p>)}
        </section>
    </>;
}

type Stats = { records: Entry[]; sets: number; days: number; mealDays: number; weights: number };

function Records({ journal, stats }: { journal: Journal; stats?: Stats }) {
    const { sets, meals, weights } = journal.data;
    const records = new Map<string, typeof sets[number]>();
    for (const row of stats?.records ?? sets) {
        if (usesBodyWeight(row.exercise)) continue;
        const key = row.exercise.trim().toLowerCase();
        if ((records.get(key)?.kg ?? 0) < row.kg) records.set(key, row);
    }
    const achievements: [string, number, number][] = [
        [t("Pierwszy trening"), stats?.sets ?? sets.length, 1],
        [t("10 dni treningowych"), stats?.days ?? new Set(sets.map(row => row.day)).size, 10],
        [t("100 serii"), stats?.sets ?? sets.length, 100],
        [t("7 dni z posiłkami"), stats?.mealDays ?? new Set(meals.map(row => row.day)).size, 7],
        [t("5 pomiarów wagi"), stats?.weights ?? weights.length, 5]
    ];
    return <div className="grid">
        <section><h2>{t("Rekordy ciężaru")}</h2>
            {!records.size && <p>{t("Dodaj serię, aby zapisać pierwszy rekord.")}</p>}
            {Array.from(records.values()).map(row => <div className="row" key={row.id}>
                <div><b>{row.exercise}</b><small>{row.day}</small></div><b>{format(row.kg)} kg × {row.reps}</b>
            </div>)}
        </section>
        <section><h2>{t("Osiągnięcia")}</h2>
            {achievements.map(([name, count, goal]) => <div key={name} className="row">
                <span>{name}</span><b>{count >= goal ? t("Zdobyte") : count + " / " + goal}</b>
            </div>)}
        </section>
    </div>;
}

export function Insights({ journal, initial, start }: { journal: Journal; initial: number; start: (plan: Plan) => void }) {
    const [tab, select] = useState(initial);
    return <div className="stack insights">
        <div className="columns tools insight-tabs">
            {[t("Siła"), t("Waga"), t("Raporty"), t("Rekordy"), t("Historia"), t("Obwody")].map((item, index) =>
                <button key={item} aria-pressed={tab === index} onClick={() => select(index)}>{item}</button>)}
        </div>
        {tab === 0 && <Progress journal={journal} />}
        {tab === 1 && <Load journal={journal} request={async signal => ({ data: { weights: await pages("weights", {}, signal) } })}>
            {() => <Measurements journal={journal} />}
        </Load>}
        {tab === 2 && <Summary journal={journal} />}
        {tab === 3 && <Load journal={journal} request={async signal => ({ value: await read<Stats>("achievements", signal) })}>
            {stats => <Records journal={journal} stats={stats} />}
        </Load>}
        {tab === 4 && <History journal={journal} start={start} />}
        {tab === 5 && <Load journal={journal} request={async signal => ({ data: { measurements: await pages("measurements", {}, signal) } })}>
            {() => <Circumferences journal={journal} />}
        </Load>}
    </div>;
}
