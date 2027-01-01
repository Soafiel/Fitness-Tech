import { levels, level } from "./workouts/types";
import type { WorkoutCategory } from "./workouts/types";
import { WorkoutSelect, WorkoutTag } from "./WorkoutSelect";
import { useMemo, useState } from "react";
import { activityDays, durationLabel, monday, repeatPlan, workouts } from "./activity";
import { SetCalories } from "./SetCalories";
import { Load } from "./Load";
import { sessionWeight, type Rates } from "./energy/sets";
import { estimate, inputsFor } from "./energy/estimate";
import { pages, read, workoutPage } from "./pages";
import { Journal } from "./useDiary";
import { Entry, format, localDay, Plan } from "./domain";
import { t } from "./i18n";
import { shiftDay } from "./sample";

type Selection = { filter: string; change: (day: string) => void };
type Counts = { day: string; sets?: number }[];

function Activity({ journal, filter, change }: Selection & { journal: Journal }) {
    const today = localDay();
    const [offset, setOffset] = useState(0);
    const end = shiftDay(monday(today), 6 - offset * 91);

    return <section className="activity">
        <div className="row">
            <h2>{t("Aktywność")}</h2>
            <div className="actions">
                <button aria-label={t("Poprzednie 13 tygodni")} onClick={() => { setOffset(offset + 1); change(""); }}>‹</button>
                <button aria-label={t("Następne 13 tygodni")} disabled={!offset} onClick={() => { setOffset(offset - 1); change(""); }}>›</button>
            </div>
        </div>
        <Load key={end} journal={journal} request={async signal => ({ value: await read<Counts>("activity?end=" + end, signal) })}>
            {counts => <Heatmap counts={counts ?? journal.data.sets} end={end} filter={filter} change={change} />}
        </Load>
    </section>;
}

function Heatmap({ counts, end, filter, change }: Selection & { counts: Counts; end: string }) {
    const today = localDay();
    const days = useMemo(() => activityDays(counts, end), [counts, end]);
    const [focus, setFocus] = useState("");
    const active = days.find(item => item.day === (focus || filter));
    const label = (day: string, count: number) => day + " · " + t("Serie") + " " + count;
    return <>
        <small>{days[0].day} – {end > today ? today : end}</small>
        <div className="heatmap" onMouseLeave={() => setFocus("")}>
            {[t("Pn"), t("Wt"), t("Śr"), t("Cz"), t("Pt"), t("So"), t("Nd")].map(name => <small key={name}>{name}</small>)}
            {days.map(({ day, count, level }) => <button key={day} disabled={day > today}
                aria-label={label(day, count)} title={label(day, count)} data-level={level}
                aria-pressed={filter === day} onMouseEnter={() => setFocus(day)} onFocus={() => setFocus(day)}
                onBlur={() => setFocus("")} onClick={() => change(filter === day ? "" : day)} />)}
        </div>
        <div className="row">
            <small>{active ? label(active.day, active.count) : t("Dni treningowe") + " · " + days.filter(item => item.count && item.day <= today).length}</small>
            <div className="legend"><small>0</small>{[0, 1, 2, 3, 4].map(level => <span key={level} data-level={level} />)}<small>15+</small></div>
        </div>
        <small>{t("Kolor oznacza liczbę serii. Wybierz dzień, aby zobaczyć treningi.")}</small>
    </>;
}

type HistoryProps = { journal: Journal; start: (plan: Plan) => void };

export function History({ journal, start }: HistoryProps) {
    const [type, setType] = useState<WorkoutCategory>(null);
    const [day, select] = useState("");
    return <div className="grid history">
        <Activity journal={journal} filter={day} change={select} />
        <section>
            <div className="row"><h2>{t("Historia treningów")}</h2>
                {day && <button className="link" onClick={() => select("")}>{t("Wszystkie")}</button>}
            </div>
            <WorkoutSelect filter value={type} change={setType} />
            {day && <p>{day}</p>}
            <Load journal={journal} request={async signal => ({ value: await pages("weights", { to: localDay() }, signal, 1) })}>
                {weights => {
                    const kg = (weights ?? journal.data.weights).filter(w => w.day <= localDay()).at(-1)?.kg
                        ?? journal.goals.body?.weightKg;
                    return <WorkoutPage key={day + type} type={type} day={day} end={localDay()} journal={journal} start={start} kg={kg} />;
                }}
            </Load>
        </section>
    </div>;
}

function SessionEnergy({ kg, journal, sets, selected, rates }: {
    kg?: number; journal: Journal; sets: Entry[]; selected: Entry[]; rates?: Rates;
}) {
    const input = { ...inputsFor(localDay(), journal.activityInput), minutes: "" };
    const today = selected[0].day === input.day;
    const fallback = today ? estimate(input, kg, 0).kg
        : journal.data.weights.filter(row => row.day <= selected[0].day).at(-1)?.kg ?? null;
    const weight = sessionWeight(selected, fallback);
    if (weight == null) return <small>{t(today ? "Wpisz wagę na ekranie Dziś, aby oszacować kalorie." : "Brak wagi z dnia treningu.")}</small>;
    return <>
        <small>{t("Waga do obliczeń (kg)")} · {format(weight)}</small>
        <SetCalories sets={sets} selected={selected} rates={rates} kg={weight} compact />
    </>;
}

function WorkoutPage({ journal, start, day, end, kg, type }: HistoryProps & { type: WorkoutCategory; day: string; end: string; kg?: number }) {
    const [limit, setLimit] = useState(8);
    const [more, expand] = useState(false);
    return <Load journal={journal} request={signal => workoutPage(end, day, signal, type)}>
        {page => {
            const groups = workouts(page?.sets ?? journal.data.sets).filter(group =>
                (!day || group.day === day) && (!type || group.workoutType === type));
            return <>
                {!groups.length && <p>{t("Brak treningów w tym okresie.")}</p>}
                {groups.slice(0, limit).map(group => <div className="history-item" key={group.id}>
                    <div className="row">
                        <b>{group.day}</b><WorkoutTag value={group.workoutType} />
                        {group.duration != null && <span className="tag">{durationLabel(group.duration)}</span>}
                    </div>
                    <small>{t("Serie")} · {group.entries.length} &nbsp; {t("Objętość")} · {format(group.volume)} kg</small>
                    <small>{t("Intensywność treningu") + " · " + t(levels[level(group.entries[0])])}</small>
                    <SessionEnergy kg={kg} journal={journal} selected={group.entries}
                        sets={page?.sets ?? journal.data.sets} rates={page?.rates} />
                    <details>
                        <summary>{Array.from(new Set(group.entries.map(item => item.exercise))).join(", ")}</summary>
                        {group.entries.map(item => <div className="row" key={item.id}>
                            <span>{item.exercise}</span><b>{format(item.kg)} kg × {item.reps}</b>
                        </div>)}
                    </details>
                    <button className="outline wide" onClick={() => start(repeatPlan(group.entries, t("Powtórka") + " · " + group.day))}>{t("Powtórz trening")}</button>
                </div>)}
                {groups.length > limit && <button className="link" onClick={() => setLimit(limit + 8)}>{t("Pokaż więcej")}</button>}
                {groups.length <= limit && page?.next && (more ?
                    <WorkoutPage type={type} journal={journal} start={start} day="" end={page.next} kg={kg} /> :
                    <button className="link" onClick={() => expand(true)}>{t("Pokaż więcej")}</button>)}
                {!!groups.length && !more && <small>{t("Powtórka otwiera serie na dziś. Potwierdzasz je kolejno po wykonaniu.")}</small>}
            </>;
        }}
    </Load>;
}
