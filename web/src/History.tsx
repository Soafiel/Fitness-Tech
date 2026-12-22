import { useMemo, useState } from "react";
import { activityDays, durationLabel, monday, repeatPlan, workouts } from "./activity";
import { Load } from "./Load";
import { read, workoutPage } from "./pages";
import { Journal } from "./useDiary";
import { format, localDay, Plan } from "./domain";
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
    const [day, select] = useState("");
    return <div className="grid history">
        <Activity journal={journal} filter={day} change={select} />
        <section>
            <div className="row"><h2>{t("Historia treningów")}</h2>
                {day && <button className="link" onClick={() => select("")}>{t("Wszystkie")}</button>}
            </div>
            {day && <p>{day}</p>}
            <WorkoutPage key={day} day={day} end={localDay()} journal={journal} start={start} />
        </section>
    </div>;
}

function WorkoutPage({ journal, start, day, end }: HistoryProps & { day: string; end: string }) {
    const [limit, setLimit] = useState(8);
    const [more, expand] = useState(false);
    return <Load journal={journal} request={signal => workoutPage(end, day, signal)}>
        {page => {
            const groups = workouts(page?.sets ?? journal.data.sets).filter(group => !day || group.day === day);
            return <>
                {!groups.length && <p>{t("Brak treningów w tym okresie.")}</p>}
                {groups.slice(0, limit).map(group => <div className="history-item" key={group.id}>
                    <div className="row">
                        <b>{group.day}</b>
                        {group.duration != null && <span className="tag">{durationLabel(group.duration)}</span>}
                    </div>
                    <small>{t("Serie")} · {group.entries.length} &nbsp; {t("Objętość")} · {format(group.volume)} kg</small>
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
                    <WorkoutPage journal={journal} start={start} day="" end={page.next} /> :
                    <button className="link" onClick={() => expand(true)}>{t("Pokaż więcej")}</button>)}
                {!!groups.length && !more && <small>{t("Powtórka otwiera serie na dziś. Potwierdzasz je kolejno po wykonaniu.")}</small>}
            </>;
        }}
    </Load>;
}
