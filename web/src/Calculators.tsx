import { Macros } from "./Macros";
import { t } from "./i18n";
import { FormEvent, useState } from "react";
import { format, localDay } from "./domain";
import { OneRep } from "./OneRep";
import { activities, bmi, bmiCategory, BodyData, energy, paceOptions, weightPlan } from "./goals";
import { WaterGoal, WaterLog } from "./Hydration";
import { summary } from "./nutrition";
import { Journal } from "./useDiary";


type Props = { journal: Journal };

export function Calories({ journal, profile = false }: Props & { profile?: boolean }) {
    const modes = [t("Redukcja"), t("Utrzymanie"), t("Masa")];
    const saved = journal.goals.body;
    const [sex, setSex] = useState(saved?.sex ?? "");
    const [age, setAge] = useState(saved?.age.toString() ?? "");
    const [height, setHeight] = useState(saved?.heightCm.toString() ?? "");
    const [weight, setWeight] = useState(saved?.weightKg.toString() ?? "");
    const [target, setTarget] = useState(saved?.targetKg.toString() ?? "");
    const [pace, setPace] = useState(saved?.weeklyGrams ?? 0);
    const [activity, setActivity] = useState(saved?.activity ?? 1.4);
    const [mode, setMode] = useState(saved ? Math.sign(saved.targetKg - saved.weightKg) + 1 : 1);
    const [notice, setNotice] = useState("");
    const desired = mode === 1 ? +weight : +target;
    const mismatch = mode !== 1 && !!target && !!weight && Math.sign(desired - +weight) !== mode - 1;
    const valid = sex && Number.isInteger(+age) && +age >= 19 && +age <= 78 && +height >= 100 && +height <= 250
        && +weight >= 30 && +weight <= 400 && desired >= 30 && desired <= 400 && !mismatch;
    const weeklyGrams = mode === 1 || !pace ? null : pace;
    const samePlan = saved?.weeklyGrams === weeklyGrams && saved?.targetKg === desired && saved?.weightKg === +weight;
    const paceStart = weeklyGrams ? (samePlan && saved?.paceStart ? saved.paceStart : localDay()) : null;
    const body: BodyData = {
        sex: sex as BodyData["sex"], age: +age, heightCm: +height, weightKg: +weight,
        targetKg: desired, activity, weeklyGrams, paceStart
    };
    const result = valid ? energy(body) : null;
    const plan = result?.target ? weightPlan(body) : null;
    const eaten = summary(journal.data.meals.filter(meal => meal.day === localDay())).totals.calories;

    async function save(event: FormEvent) {
        event.preventDefault();
        if (!result?.target) return;
        if (await journal.saveGoals({ ...journal.goals, body })) {
            setNotice(journal.guest ? t("Cel ustawiony na tę sesję.") : t("Dane i cel zapisane na koncie."));
        }
    }

    async function clear() {
        if (!confirm(t("Usunąć dane ciała i cel kalorii? Wpisy w dzienniku i cel wody zostaną."))) return;
        if (await journal.saveGoals({ ...journal.goals, body: null })) {
            setAge("");
            setHeight("");
            setWeight("");
            setSex("");
            setTarget("");
            setMode(1);
            setPace(0);
            setActivity(1.4);
            setNotice(t("Usunięto dane i cel kalorii."));
        }
    }

    return <div className="grid calculator">
        <section>
            <h2>{t("Dane i cel")}</h2>
            <form autoComplete="off" onSubmit={save} onChange={() => setNotice("")}>
                <div className="columns">
                    <label>{t("Płeć")}<select required value={sex} onChange={event => setSex(event.target.value)}>
                        <option value="">{t("Wybierz")}</option><option value="female">{t("Kobieta")}</option><option value="male">{t("Mężczyzna")}</option>
                    </select></label>
                    <label>{t("Wiek (lata)")}<input type="number" placeholder="19–78" inputMode="numeric" min="19" max="78"
                        required value={age} onChange={event => setAge(event.target.value)} /></label>
                </div>
                <div className="columns">
                    <label>{t("Wzrost (cm)")}<input type="number" inputMode="decimal" min="100" max="250" step="0.1" required
                        value={height} onChange={event => setHeight(event.target.value)} /></label>
                    <label>{t("Waga (kg)")}<input type="number" inputMode="decimal" min="30" max="400" step="0.1" required
                        value={weight} onChange={event => setWeight(event.target.value)} /></label>
                </div>
                <label>{t("Aktywność w typowym tygodniu")}<select value={activity} onChange={event => setActivity(+event.target.value)}>
                    {activities.map(([value, name]) => <option key={value} value={value}>{t(name)}</option>)}
                </select></label>
                <div className="columns choices">
                    {modes.map((name, i) => <button key={name} type="button" aria-pressed={mode === i}
                        onClick={() => {
                            if (i !== mode) {
                                setMode(i);
                                setTarget("");
                                setPace(0);
                                setNotice("");
                            }
                        }}>{name}</button>)}
                </div>
                {mode !== 1 && <label>{t("Waga docelowa (kg)")}<input type="number" inputMode="decimal" min="30" max="400"
                    step="0.1" required value={target} onChange={event => setTarget(event.target.value)} /></label>}
                {mode !== 1 && <label>{t("Tempo zmiany wagi")}
                    <select value={pace} onChange={event => setPace(+event.target.value)}>
                        <option value={0}>{t("Bez tempa ·")} {mode === 0 ? "−" : "+"}{t("300 kcal dziennie")}</option>
                        {paceOptions(mode === 2).map(grams => <option key={grams} value={grams}>
                            {mode === 0 ? "−" : "+"}{format(grams / 1000)} {t("kg na tydzień")}
                        </option>)}
                    </select>
                </label>}
                {mismatch && <small role="alert">{mode === 0 ? t("Przy redukcji podaj niższą wagę docelową.") : t("Przy budowaniu masy podaj wyższą wagę docelową.")}</small>}
                {age && (+age < 19 || +age > 78) && <small>{t("Ten kalkulator obejmuje wiek 19–78 lat.")}</small>}
                {result && !result.target && <small role="alert">{t("Wynik wykracza poza zakres kalkulatora. Ustal bezpieczny cel z dietetykiem.")}</small>}
                {result?.target && <div className="hint" role="status"><b>{modes[mode]} · {format(result.target)} {t("kcal dziennie")}</b>
                    {mode !== 1 && <small>{t("Do zmiany o")} {format(Math.abs(desired - +weight))} {t("kg · cel")} {format(desired)} kg</small>}
                    {plan && <>
                        <small className="goal-pace">{plan.pace} · {plan.duration}</small>
                        <small>{t("Planowany termin przy stałym tempie ·")} {new Date(plan.end + "T12:00:00").toLocaleDateString(t("pl-PL"), { dateStyle: "long" })}</small>
                    </>}
                </div>}
                {plan && <small>{t("Korekta kalorii to przybliżenie. Rzeczywiste tempo zależy m.in. od składu ciała i aktywności. Porównuj plan z pomiarami w zakładce Postępy.")}</small>}
                <button className="primary" disabled={!result?.target || journal.busy}>{journal.guest ? t("Ustaw na tę sesję") : t("Zapisz dane i cel")}</button>
                {notice && <small role="status">{notice}</small>}
                {saved && <button type="button" className="link" disabled={journal.busy} onClick={clear}>{t("Usuń dane i cel kalorii")}</button>}
            </form>
        </section>
        <div className="stack">
            {!profile && !result?.target && <section className="rest result-card">
                <b>{t("Dziś w dzienniku")}</b>
                <strong>{format(eaten)} <span>kcal</span></strong>
                <p>{t("Uzupełnij dane i wybierz cel, żeby porównać go z sumą posiłków.")}</p>
            </section>}
            {result?.target && <section className="rest result-card">
                <b>{modes[mode]} {t("· szacunek na dzień")}</b>
                <strong>{format(result.target)} <span>kcal</span></strong>
                <Macros kcal={result.target} />
                <div className="row"><span>{t("Spoczynkowo")}</span><b>{format(result.resting)} kcal</b></div>
                <div className="row"><span>{t("Utrzymanie wagi")}</span><b>{format(result.maintenance)} kcal</b></div>
                <div className="row"><span>{t("Korekta")}</span><b>{result.adjustment > 0 ? "+" : ""}{result.adjustment} kcal</b></div>
                <div className="row"><span>{t("Dziś w dzienniku")}</span><b>{format(eaten)} kcal</b></div>
            </section>}
            {profile && <WaterGoal key={saved?.weightKg} journal={journal} />}
        </div>
    </div>;
}

function Bmi({ journal }: Props) {
    const [height, setHeight] = useState(journal.goals.body?.heightCm.toString() ?? "");
    const [weight, setWeight] = useState(journal.goals.body?.weightKg.toString() ?? "");
    const valid = +height >= 100 && +height <= 250 && +weight >= 30 && +weight <= 400;
    const value = bmi(+height, +weight);
    const category = valid ? bmiCategory(value) : null;
    const label = category && +value.toFixed(2) >= category.limit ? "< " + format(category.limit) : format(value);
    return <div className="grid">
        <section>
            <h2>{t("Wskaźnik BMI")}</h2>
            <div className="columns">
                <label>{t("Wzrost (cm)")}<input type="number" inputMode="decimal" min="100" max="250" step="0.1"
                    value={height} onChange={event => setHeight(event.target.value)} /></label>
                <label>{t("Waga (kg)")}<input type="number" inputMode="decimal" min="30" max="400" step="0.1"
                    value={weight} onChange={event => setWeight(event.target.value)} /></label>
            </div>
            <p>{t("BMI to masa w kg podzielona przez kwadrat wzrostu w metrach. U dorosłych wzór i progi są takie same dla kobiet i mężczyzn.")}</p>
        </section>
        <section className="rest result-card" role="status" aria-atomic="true">
            <b>{t("BMI dla dorosłych")}</b>
            {category && <strong>{label}</strong>}
            {category ? <>
                <p className="bmi-category">{category.label}</p>
                <p>{t("Przedział dla tej kategorii obejmuje BMI")} {category.range}.{category.limit !== 25 && t(" Norma zaczyna się od 18,5 i kończy poniżej 25.")}</p>
                <p>{t("BMI nie odróżnia mięśni od tkanki tłuszczowej. Przy dużej masie mięśniowej wynik może być wysoki. Traktuj wynik orientacyjnie.")}</p>
            </> : <p>{height && weight ? t("Wpisz wzrost 100–250 cm i wagę 30–400 kg.") : t("Podaj wzrost i wagę, żeby zobaczyć wynik.")}</p>}
        </section>
    </div>;
}

export function Calculators({ journal }: Props) {
    const tools = [t("Kalorie"), "BMI", "1RM", t("Woda")];
    const [tab, setTab] = useState(0);
    const Tool = [Calories, Bmi, OneRep, WaterGoal][tab];
    return <div className="stack">
        <div className="columns tools">
            {tools.map((label, index) => <button key={label} aria-pressed={index === tab} onClick={() => setTab(index)}>{label}</button>)}
        </div>
        {tab === 3 ? <div className="grid"><WaterGoal journal={journal} /><WaterLog journal={journal} day={localDay()} /></div> :
            <Tool journal={journal} />}
    </div>;
}
