import { t } from "./i18n";
import { localDay } from "./domain";

export function Calendar({ day, change }: { day: string; change: (value: string) => void }) {
    const today = localDay();
    const date = new Date(day + "T12:00:00");
    const label = date.toLocaleDateString(t("pl-PL"), { day: "numeric", month: "long", year: "numeric" });

    const short = date.toLocaleDateString(t("pl-PL"), { day: "numeric", month: "short", year: day.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric" });

    function move(distance: number) {
        const next = new Date(date);
        next.setDate(date.getDate() + distance);
        change(localDay(next));
    }

    return <div className="calendar">
        {day !== today && <button className="link" onClick={() => change(today)}>{t("Dzisiaj")}</button>}
        <div className="picker">
            <button aria-label={t("Poprzedni dzień")} disabled={day <= "1900-01-01"} onClick={() => move(-1)}>‹</button>
            <label>
                <span className="full-date">{label}</span>
                <span className="short-date">{day === today ? t("Dziś, ") : ""}{short}</span>
                <input aria-label={t("Dzień")} type="date" min="1900-01-01" max={today} value={day}
                    onClick={event => event.currentTarget.showPicker?.()}
                    onChange={event => {
                        if (event.target.value && event.target.validity.valid) change(event.target.value);
                    }} />
            </label>
            <button aria-label={t("Następny dzień")} disabled={day >= today} onClick={() => move(1)}>›</button>
        </div>
    </div>;
}
