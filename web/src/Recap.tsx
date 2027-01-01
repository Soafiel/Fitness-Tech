import { format } from "./domain";
import { approx, clockLabel, setEnergy, type Rates } from "./energy/sets";
import { t } from "./i18n";
import type { Journal } from "./useDiary";
import { level, levels, workoutLabels } from "./workouts/types";

export function Recap({ journal, rates, kg }: { journal: Journal; rates?: Rates; kg: number | null }) {
    const done = journal.completed;
    if (!done) return null;
    const entries = journal.data.sets.filter(row => row.day === done.day);
    const session = entries.filter(row => row.workoutId === done.workoutId);
    const energy = setEnergy(entries, kg ?? 0, rates, session);
    if (!energy) return null;
    const first = session[0];
    const muscles = new Set(energy.items.map(item => item.muscles).filter(Boolean));
    return <section className="recap" aria-label={t("Podsumowanie treningu")}>
        <div className="row">
            <h2>{t("Trening zakończony")}</h2>
            <button type="button" className="link" aria-label={t("Zamknij podsumowanie")} onClick={() => journal.setCompleted(undefined)}>{t("Zamknij")}</button>
        </div>
        <small>{done.day} · {t(first.workoutType ? workoutLabels[first.workoutType] : "Bez kategorii")} · {t(levels[level(first)])}</small>
        <div className="recap-stats">
            <div><small>{t("Czas treningu")}</small><b>{energy.elapsed ? clockLabel(energy.elapsed) : "—"}</b></div>
            <div><small>{t("Objętość")}</small><b>{format(energy.volume)} kg</b></div>
            <div><small>{t("Aktywne kalorie")}</small><b>{kg ? approx(energy.total) : "—"}</b></div>
        </div>
        <div>{t("Serie")} · {energy.sets} &nbsp; {t("Powtórzenia")} · {energy.reps}</div>
        {muscles.size > 0 && <small>{Array.from(muscles, name => t(name!)).join(" · ")}</small>}
        {kg && <div className="recap-split">
            <small>{t("Wykonane serie")} · {approx(energy.series)}</small>
            <small>{t("Przerwy i zmiany ćwiczeń")} · {approx(energy.rest)}</small>
        </div>}
        {energy.workSeconds > energy.elapsed && <small>{t("Czas serii przekracza czas stopera. Liczymy tylko zapisane serie.")}</small>}
        {done.records.map(row => <p key={row.exercise}><b>{t("Rekord ciężaru")} · {row.exercise}</b> {format(row.previous)} → {format(row.kg)} kg</p>)}
    </section>;
}
