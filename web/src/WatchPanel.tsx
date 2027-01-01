import { useEffect, useState } from "react";
import { durationLabel } from "./activity";
import { t } from "./i18n";
import { elapsedMs, Stopwatch, Watch } from "./stopwatch";

export function Elapsed({ watch }: { watch: Watch }) {
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        setNow(Date.now());
        if (watch.started === null) return;
        const interval = setInterval(() => setNow(Date.now()), 500);
        return () => clearInterval(interval);
    }, [watch]);
    return <b className="elapsed">{durationLabel(Math.floor(elapsedMs(watch, now) / 1000))}</b>;
}

export function WatchPanel({ timer, day, busy, end, energy }: {
    energy?: string;
    timer: Stopwatch;
    day: string;
    busy: boolean;
    end: () => void;
}) {
    const { watch } = timer;
    return <div className="watch-panel">
        <div>
            <small>{t("Czas treningu")}</small>
            {watch ? <Elapsed watch={watch} /> : <b className="elapsed">00:00:00</b>}
        </div>
        {energy && <b className="live-kcal">{energy}</b>}
        {watch ? <div className="actions">
            <button type="button" disabled={busy} onClick={timer.toggle}>{watch.started === null ? t("Wznów") : t("Pauza")}</button>
            <button type="button" className="outline" disabled={busy} onClick={end}>{t("Zakończ trening")}</button>
        </div> : <button className="outline" disabled={busy} onClick={() => timer.start(day)}>{t("Włącz stoper")}</button>}
    </div>;
}
