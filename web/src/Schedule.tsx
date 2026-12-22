import { t } from "./i18n";
import { useState } from "react";
import { localDay, Plan } from "./domain";
import { shiftDay } from "./sample";
import { Journal } from "./useDiary";
import { Remove } from "./Remove";

export function Schedule({ journal, start }: { journal: Journal; start: (plan: Plan) => void }) {
    const { plans, schedule } = journal.data;
    const [day, select] = useState(localDay());
    const [selected, setSelected] = useState(0);
    const planId = plans.find(plan => plan.id === selected)?.id ?? plans[0]?.id;
    const bookings = schedule.filter(entry => entry.day === day);
    const first = day.slice(0, 7) + "-01";
    const offset = (new Date(first + "T12:00:00").getDay() + 6) % 7;
    const label = new Date(first + "T12:00:00").toLocaleString(t("pl-PL"), { month: "long", year: "numeric" });

    return <section className="agenda">
        <h2>{t("Kalendarz treningów")}</h2>
        <div className="row">
            <button aria-label={t("Poprzedni miesiąc")} onClick={() => select(shiftDay(first, -1))}>‹</button>
            <b>{label}</b>
            <button aria-label={t("Następny miesiąc")} onClick={() => select(shiftDay(first, 31).slice(0, 7) + "-01")}>›</button>
        </div>
        <div className="month-grid">
            {[t("Pn"), t("Wt"), t("Śr"), t("Cz"), t("Pt"), t("So"), t("Nd")].map(name => <small key={name}>{name}</small>)}
            {Array.from({ length: 31 }, (_, i) => shiftDay(first, i)).filter(date => date.slice(0, 7) === day.slice(0, 7)).map((date, i) => {
                const count = schedule.filter(entry => entry.day === date).length;
                return <button key={date} style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
                    aria-label={(i + 1) + " " + label + t(" · treningi ") + count} aria-pressed={day === date}
                    className={count ? "booked" : ""} onClick={() => select(date)}>{i + 1}</button>;
            })}
        </div>
        <div className="row"><b>{day}</b><button className="link" onClick={() => select(localDay())}>{t("Dzisiaj")}</button></div>
        {bookings.map(entry => {
            const plan = plans.find(item => item.id === entry.planId);
            return plan && <div className="row" key={entry.id}>
                <b>{plan.name}</b>
                {day === localDay() && <button className="link" onClick={() => start(plan)}>{t("Zacznij")}</button>}
                <Remove label={plan.name + " · " + day} busy={journal.busy} action={() => journal.remove("schedule", entry.id)} />
            </div>;
        })}
        <label>{t("Wybierz plan")}<select value={planId} onChange={event => setSelected(+event.target.value)}>
            {plans.map(plan => <option key={plan.id} value={plan.id}>{plan.name}</option>)}
        </select></label>
        <button className="outline wide" disabled={journal.busy || day < localDay() || bookings.some(item => item.planId === planId)}
            onClick={() => journal.add("schedule", { day, planId })}>{t("Zaplanuj trening")}</button>
    </section>;
}
