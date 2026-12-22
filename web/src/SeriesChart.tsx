import { useMemo, useState } from "react";
import { Entry, format } from "./domain";
import { t } from "./i18n";
import { dailyBests } from "./strength";

function date(day: string, full = false) {
    return new Date(day + "T12:00:00").toLocaleDateString(t("pl-PL"), {
        day: "numeric", month: full ? "long" : "short", year: full ? "numeric" : undefined
    });
}

export function SeriesChart({ sets }: { sets: Entry[] }) {
    const points = useMemo(() => dailyBests(sets).slice(-10), [sets]);
    const [day, select] = useState("");
    if (points.length < 2) return null;

    const last = points.length - 1;
    const picked = points.findIndex(entry => entry.day === day);
    const index = picked < 0 ? last : picked;
    const current = points[index];
    const weights = points.map(item => item.kg);
    const low = Math.min(...weights);
    const high = Math.max(...weights);
    const step = Math.max((high - low) / 3, 0.1);
    const floor = Math.max(0, low - (3 * step - high + low) / 2);
    const ticks = Array.from({ length: 4 }, (_, i) => floor + i * step);
    const x = (n: number) => 100 * n / last;
    const y = (kg: number) => 100 - 100 * (kg - floor) / (3 * step);
    const label = date(current.day, true) + " · " + format(current.kg) + " kg × " + current.reps;
    const dates = new Set(last < 6 ? [0, Math.round(last / 2), last] : [0, Math.round(last / 3), Math.round(2 * last / 3), last]);

    return <figure className="series">
        <figcaption className="row">
            <strong>{format(current.kg)} <span>kg × {current.reps}</span></strong>
            <time dateTime={current.day}>{date(current.day, true)}</time>
        </figcaption>
        <div className="plot">
            {ticks.map((tick, i) => <span className="axis" key={i} style={{ bottom: 100 * i / 3 + "%" }}>{format(tick)}</span>)}
            <div className="trace">
                <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
                    <polyline fill="none" stroke="currentColor" strokeWidth="2.5" vectorEffect="non-scaling-stroke"
                        points={points.map((point, i) => x(i) + "," + y(point.kg)).join(" ")} />
                </svg>
                {points.map((point, i) => <span key={point.day} className={index === i ? "point selected" : "point"}
                    style={{ left: x(i) + "%", top: y(point.kg) + "%" }} />)}
                {points.map((point, i) => dates.has(i) && <span key={point.day} className="tick"
                    style={{ left: x(i) + "%" }}>{date(point.day)}</span>)}
                <input type="range" min="0" max={last} step="1" value={index} aria-label={t("Wybierz dzień treningu")}
                    aria-valuetext={label} onChange={event => select(points[event.currentTarget.valueAsNumber].day)} />
            </div>
        </div>
    </figure>;
}
