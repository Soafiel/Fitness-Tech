import { macroTargets } from "./activity";
import { format, macroLabels, Nutrition } from "./domain";
import { t } from "./i18n";
import { Nutrient } from "./nutrition";

export function Macros({ kcal, totals, partial }: { kcal: number; totals?: Nutrition; partial?: Set<Nutrient> }) {
    const goals = macroTargets(kcal);
    const keys = ["protein", "carbs", "fat"] as const;
    return <div className="daily-macros">
        {keys.map(key => {
            const value = totals?.[key];
            return <div key={key} className={key}>
                <div className="row">
                    <span>{macroLabels[key]}</span>
                    <b>{totals && (value == null ? t("b.d.") + " / " : format(value) + (partial?.has(key) ? "*" : "") + " / ")}{format(goals[key])} g</b>
                </div>
                {totals && <progress aria-label={macroLabels[key]} max={goals[key]} value={Math.min(goals[key], value ?? 0)} />}
            </div>;
        })}
        {partial && keys.some(key => partial.has(key)) && <small>{t("Skrót b.d. oznacza brak danych, a gwiazdka niepełną sumę.")}</small>}
        {!totals && <small>{t("Orientacyjny podział kalorii. Białko 20%, węglowodany 50%, tłuszcz 30%.")}</small>}
    </div>;
}
