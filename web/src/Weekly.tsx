import { useState } from "react";
import { chart, metricKeys, metrics, type Metric, type weekStats } from "./energy/week";
import { t } from "./i18n";

export function Weekly({ rows }: { rows: ReturnType<typeof weekStats> }) {
    const [metric, select] = useState<Metric>("kcal");
    const { bars } = chart(rows, metric);
    return <div className="weekly">
        <div className="week-controls">
            {metricKeys.map(key => <button key={key} type="button" aria-pressed={metric === key} onClick={() => select(key)}>
                <small>{t(key === "kcal" ? "Aktywne kcal" : metrics[key])}</small><b>{chart(rows, key).total ?? "—"}</b>
            </button>)}
        </div>
        <div className="week-bars" role="group" aria-label={t(metrics[metric])}>
            {bars.map(({ value, percent }, i) => <div key={rows[i].day} title={rows[i].day}>
                <span>{value ?? "—"}</span>
                <div><i style={{ height: percent + "%" }} /></div>
                <small className="sr-only">{rows[i].day}</small>
            </div>)}
        </div>
        <small>{t("Suma obejmuje dostępne wpisy. Kreska oznacza brak danych.")}</small>
    </div>;
}
