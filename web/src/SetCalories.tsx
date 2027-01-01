import { approx, setEnergy, type Rates } from "./energy/sets";
import { t } from "./i18n";
import type { Entry } from "./domain";

export function SetCalories({ sets, kg, rates, selected, compact }: {
    sets: Entry[]; kg: number | null; rates?: Rates; selected?: Entry[]; compact?: boolean;
}) {
    const energy = setEnergy(sets, kg, rates, selected);
    if (!energy) return null;
    const title = <>{t("Suma serii")} · {approx(energy.total)}</>;
    const list = <>
        {energy.items.map(item => <div className="row" key={item.name}>
            <div>{item.name}
                <small>{t("Serie")} · {item.sets} · {t("Powtórzenia")} · {item.reps} · {item.met ? "MET" : "% 1RM"}</small>
            </div>
            <b>{approx(item.kcal)}</b>
        </div>)}
        <small>{t("Tylko praca w seriach, bez przerw. Nie dodawaj do wyniku z czasu treningu.")}</small>
    </>;
    return compact ? <details className="set-calories"><summary>{title}</summary>{list}</details>
        : <div className="set-calories"><strong>{title}</strong>{list}</div>;
}
