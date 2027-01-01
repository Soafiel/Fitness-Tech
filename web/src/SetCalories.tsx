import { approx, blockLabel, clockLabel, setEnergy, type LiveWorkout, type Rates } from "./energy/sets";
import { t } from "./i18n";
import { format, type Entry } from "./domain";

export function SetCalories({ sets, kg, rates, selected, compact, live }: {
    live?: LiveWorkout;
    sets: Entry[]; kg: number | null; rates?: Rates; selected?: Entry[]; compact?: boolean;
}) {
    const energy = setEnergy(sets, kg, rates, selected, live);
    if (!energy) return null;
    const title = <>{t("Cały trening")} · {approx(energy.total)}</>;
    const list = <>
        {energy.items.map(item => <div className="row" key={item.name}>
            <div>{item.name}
                <small>{item.muscles && t(item.muscles) + " · "}{blockLabel(item.blocks, format)}</small>
                {item.maxPercent != null && <small>{t("Maks. obciążenie")} · {item.maxPercent}% 1RM</small>}
                <small>{t("Serie")} · {item.sets} · {t("Powtórzenia")} · {item.reps} · {item.met ? "MET" : "% 1RM"}</small>
            </div>
            <b>{approx(item.kcal, format)}</b>
        </div>)}
        <div className="row"><small>{t("Wykonane serie")} · {clockLabel(energy.workSeconds)}</small><b>{approx(energy.series)}</b></div>
        <div className="row"><small>{t("Przerwy i zmiany ćwiczeń")} · {clockLabel(energy.restSeconds)}</small><b>{approx(energy.rest)}</b></div>
    </>;
    return compact ? <details className="set-calories"><summary>{title}</summary>{list}</details>
        : <div className="set-calories"><strong>{title}</strong>{list}</div>;
}
