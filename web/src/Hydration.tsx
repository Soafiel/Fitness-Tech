import { t } from "./i18n";
import { FormEvent, useState } from "react";
import { format } from "./domain";
import { waterEstimate } from "./goals";
import { Remove } from "./Remove";
import { Journal } from "./useDiary";

export function liters(ml: number) {
    return (ml / 1000).toLocaleString(t("pl-PL"), { maximumFractionDigits: 3 }) + " l";
}

export function WaterLog({ journal, day }: { journal: Journal; day: string }) {
    const [amount, setAmount] = useState("");
    const [custom, setCustom] = useState(false);
    const entries = journal.data.water.filter(item => item.day === day);
    const total = entries.reduce((sum, item) => sum + item.ml, 0);
    const goal = journal.goals.waterMl;

    async function add(event: FormEvent) {
        event.preventDefault();
        if (await journal.add("water", { day, ml: +amount })) {
            setAmount("");
            setCustom(false);
        }
    }

    return <section className="water">
        <div className="row">
            <h2>{t("Woda")}</h2>
            <b aria-live="polite">{liters(total)} / {liters(goal)}</b>
        </div>
        <progress aria-label={t("Wypita woda")} value={Math.min(total, goal)} max={goal} />
        <div className="columns additions">
            {[200, 250, 500].map(ml => <button key={ml} disabled={journal.busy}
                onClick={() => journal.add("water", { day, ml })}>+{ml} ml</button>)}
            <button aria-expanded={custom} onClick={() => setCustom(!custom)}>{t("Inna")}</button>
        </div>
        {custom && <form className="row" onSubmit={add}>
            <label>{t("Ilość wody (ml)")}<input type="number" inputMode="numeric" min="1" max="3000" required
                value={amount} onChange={event => setAmount(event.target.value)} /></label>
            <button className="primary" disabled={journal.busy}>{t("Dodaj wodę")}</button>
        </form>}
        {entries.length > 0 && <details>
            <summary>{total >= goal ? t("Cel osiągnięty") : t("Do celu ") + liters(goal - total)} {t("· Wpisy (")}{entries.length})</summary>
            {entries.slice().reverse().map(entry => <div key={entry.id} className="row">
                <b>{format(entry.ml)} ml</b>
                <Remove label={format(entry.ml) + " ml"} busy={journal.busy} action={() => journal.remove("water", entry.id)} />
            </div>)}
        </details>}
    </section>;
}

export function WaterGoal({ journal }: { journal: Journal }) {
    const [goal, setGoal] = useState(String(journal.goals.waterMl / 1000));
    const [weight, setWeight] = useState(journal.goals.body?.weightKg.toString() ?? "");
    const estimate = +weight >= 30 && +weight <= 400 ? waterEstimate(+weight) : null;
    const [saved, setSaved] = useState(false);

    async function save(event: FormEvent) {
        event.preventDefault();
        setSaved(await journal.saveGoals({ ...journal.goals, waterMl: Math.round(+goal * 1000) }));
    }

    return <section>
        <h2>{t("Dzienny cel wody")}</h2>
        <form onSubmit={save}>
            <p>{t("Dla zdrowych dorosłych punktem odniesienia jest 1,5–2 l wody dziennie. Potrzeby zmieniają się m.in. z temperaturą i wysiłkiem.")}</p>
            <label>{t("Waga do oszacowania (kg)")}<input type="number" placeholder={t("Opcjonalnie")} min="30" max="400" step="0.1" inputMode="decimal"
                value={weight} onChange={event => setWeight(event.target.value)} /></label>
            {estimate && <div className="hint">
                <small>{t("Przyjmujemy około 20 ml/kg i ograniczamy propozycję do 1,5–2 l w zwykły dzień. Waga wpisana tutaj nie zmienia profilu.")}</small>
                <button type="button" className="link" onClick={() => { setGoal(String(estimate / 1000)); setSaved(false); }}>{t("Użyj propozycji ·")} {liters(estimate)}</button>
            </div>}
            <label>{t("Woda dziennie (l)")}<input type="number" inputMode="decimal" min="0.1" max="6" step="0.01"
                value={goal} onChange={event => { setGoal(event.target.value); setSaved(false); }} required /></label>
            <small>{t("Wpisy dodasz w zakładce Dieta. Jeśli masz zalecone ograniczenie płynów, trzymaj się wskazań lekarza.")}</small>
            <button className="primary" disabled={journal.busy}>{journal.guest ? t("Ustaw na tę sesję") : t("Zapisz cel wody")}</button>
            {saved && <small role="status">{t("Ustawiono")} {liters(journal.goals.waterMl)} {t("na dzień.")}</small>}
        </form>
    </section>;
}
