import { useEffect, useMemo, useState } from "react";
import { Load } from "./Load";
import { ActiveCalories } from "./ActiveCalories";
import type { Rates } from "./energy/sets";
import { energyRates, intake, pages, read } from "./pages";
import { lastRecord, monday, workouts } from "./activity";
import { Booking, Entry, format, localDay, macroLabels, Plan, Weight } from "./domain";
import { energy } from "./goals";
import { WaterLog } from "./Hydration";
import { t } from "./i18n";
import { Macros } from "./Macros";
import { summary } from "./nutrition";
import { shiftDay } from "./sample";
import { Stopwatch } from "./stopwatch";
import { Journal } from "./useDiary";
import { Elapsed } from "./WatchPanel";

type Props = {
    journal: Journal;
    timer: Stopwatch;
    start: (plan?: Plan) => void;
    food: () => void;
    plans: () => void;
    goals: () => void;
    history: () => void;
    weight: () => void;
    resume: () => void;
};

type Overview = {
    week: { day: string; sets: number; workouts: number }[];
    best: Entry | null;
    schedule: Booking[];
    weights: Weight[];
};

export function Today(props: Props) {
    const [day, setDay] = useState(localDay);
    useEffect(() => {
        const refresh = () => setDay(localDay());
        const id = setInterval(refresh, 30000);
        document.addEventListener("visibilitychange", refresh);
        return () => {
            clearInterval(id);
            document.removeEventListener("visibilitychange", refresh);
        };
    }, []);
    return <Load key={day} journal={props.journal} request={async signal => {
        const [diary, value, sets, rates] = await Promise.all([
            intake(day, signal), read<Overview>("overview?day=" + day, signal),
            pages("sets", { from: day, to: day }, signal), energyRates([day], signal)
        ]);
        return { ...diary, value: { ...value, sets, rates } };
    }}>{overview => <Dashboard {...props} day={day} overview={overview} />}</Load>;
}

function Dashboard({ journal, timer, start, food, plans, goals, history, weight, resume, day, overview }:
    Props & { day: string; overview?: Overview & { sets: Entry[]; rates?: Rates } }) {
    const { sets, meals } = journal.data;
    const { schedule, weights } = overview ?? journal.data;
    const { body } = journal.goals;
    const current = weights.filter(item => item.day <= day).at(-1)?.kg ?? body?.weightKg;
    const target = body ? energy(body).target : null;
    const { totals, partial } = summary(meals.filter(item => item.day === day));
    const selected = schedule.filter(item => item.day === day).map(item => journal.data.plans.find(plan => plan.id === item.planId))
        .filter((plan): plan is Plan => !!plan);
    const first = monday(day);
    const { best, week } = useMemo(() => {
        if (overview) return overview;
        const logged = sets.filter(item => item.day <= day);
        const week = workouts(logged.filter(item => item.day >= first))
            .map(group => ({ day: group.day, workouts: 1, sets: group.entries.length }));
        return { best: lastRecord(logged), week };
    }, [sets, day, first, overview]);
    const days = [t("Pn"), t("Wt"), t("Śr"), t("Cz"), t("Pt"), t("So"), t("Nd")];
    const date = new Date(day + "T12:00:00").toLocaleDateString(t("pl-PL"), { weekday: "long", day: "numeric", month: "long" });

    const workoutsThisWeek = week.reduce((count, item) => count + item.workouts, 0);
    const setsThisWeek = week.reduce((count, item) => count + item.sets, 0);

    return <div className="dashboard">
        <div className="heading">
            <h1>{t("Dzisiaj")}</h1>
            <time dateTime={day}>{date}</time>
        </div>
        <div className="grid">
            <div className="stack">
                <section className="today-plan">
                    <div className="row"><h2>{t("Trening na dziś")}</h2><button className="link" onClick={plans}>{t("Moje plany")}</button></div>
                    {timer.watch && <div className="row">
                        <Elapsed watch={timer.watch} />
                        <button className="primary" onClick={resume}>{t("Wróć do treningu")}</button>
                    </div>}
                    {selected.map(plan => <div key={plan.id} className="scheduled-plan">
                        <h3>{plan.name}</h3>
                        <table>
                            <thead><tr><th>{t("Ćwiczenie")}</th><th>{t("Serie × powt.")}</th><th>{t("Ciężar")}</th></tr></thead>
                            <tbody>{plan.exercises.map((item, i) => <tr key={i}>
                                <td>{item.exercise}</td><td>{item.sets} × {item.reps}</td><td>{format(item.kg)} kg</td>
                            </tr>)}</tbody>
                        </table>
                        {!timer.watch && <button className="primary wide" onClick={() => start(plan)}>{t("Rozpocznij trening")}</button>}
                    </div>)}
                    {!selected.length && !timer.watch && <>
                        <p>{t("Nie masz dziś zaplanowanego treningu.")}</p>
                        <button className="primary wide" onClick={() => start()}>{t("Trening bez planu")}</button>
                    </>}
                </section>
                <ActiveCalories day={day} savedKg={current} sets={overview?.sets ?? sets.filter(row => row.day === day)} rates={overview?.rates}
                    input={journal.activityInput} change={journal.setActivityInput} />
                <section className="week">
                    <div className="row"><h2>{t("Ten tydzień")}</h2><button className="link" onClick={history}>{t("Historia")}</button></div>
                    <div className="week-days">{days.map((label, index) => {
                        const date = shiftDay(first, index);
                        const count = week.filter(group => group.day === date).reduce((sum, group) => sum + group.sets, 0);
                        return <div key={date} data-done={count > 0} aria-current={day === date ? "date" : undefined}>
                            <small>{label}</small><b>{Number(date.slice(-2))}</b>
                            <span className="sr-only">{t("Serie")} {count}</span>
                        </div>;
                    })}</div>
                    <div className="week-total">
                        <span>{t("Treningi")} <b>{workoutsThisWeek}</b></span>
                        <span>{t("Serie")} <b>{setsThisWeek}</b></span>
                    </div>
                </section>
                <section>
                    <h2>{t("Ostatni rekord ciężaru")}</h2>
                    {best ? <div className="row"><div><b>{best.exercise}</b>
                        <small>{new Date(best.day + "T12:00:00").toLocaleDateString(t("pl-PL"), { dateStyle: "long" })}</small></div>
                        <b className="today-value">{format(best.kg)} kg</b></div> : <p>{t("Dodaj serię, aby zapisać pierwszy rekord.")}</p>}
                </section>
            </div>
            <div className="stack">
                <section className="rest day-energy">
                    <div className="row"><h2>{t("Kalorie")}</h2>
                        <button className="link" onClick={food}>{t("Dodaj posiłek")}</button>
                    </div>
                    <strong>{format(totals.calories)} <span>{target ? "/ " + format(target) + " kcal" : "kcal"}</span></strong>
                    {target ? <>
                        <progress aria-label={t("Dzienne kalorie")} value={Math.min(target, totals.calories)} max={target} />
                        <small>{totals.calories > target ? t("Ponad cel") : t("Pozostało")} · {format(Math.abs(target - totals.calories))} kcal</small>
                        <Macros kcal={target} totals={totals} partial={partial} />
                    </> : <>
                        <div className="nutrients">
                            {(["protein", "carbs", "fat"] as const).map(key => <div key={key}>
                                <small>{macroLabels[key]}</small>
                                <b>{totals[key] == null ? t("b.d.") : format(totals[key]) + " g" + (partial.has(key) ? "*" : "")}</b>
                            </div>)}
                        </div>
                        {partial.size > 0 && <small>{t("Skrót b.d. oznacza brak danych, a gwiazdka niepełną sumę.")}</small>}
                        <button className="link" onClick={goals}>{t("Ustaw cel kalorii i makro")}</button>
                    </>}
                </section>
                <WaterLog journal={journal} day={day} />
                <section>
                    <div className="row"><h2>{t("Waga")}</h2><button className="link" onClick={weight}>{t("Pomiary")}</button></div>
                    {current ? <div className="row">
                        <b className="today-value">{format(current)} kg</b>
                        {body && <div><b>{t("Cel")} · {format(body.targetKg)} kg</b>
                            <small>{t("Różnica")} · {format(Math.abs(current - body.targetKg))} kg</small></div>}
                    </div> : <p>{t("Dodaj pomiar wagi lub uzupełnij profil.")}</p>}
                    {body && current && body.weightKg !== body.targetKg && <progress aria-label={t("Droga do celu")} max={1}
                        value={Math.min(1, Math.max(0, (current - body.weightKg) / (body.targetKg - body.weightKg)))} />}
                </section>
            </div>
        </div>
    </div>;
}
