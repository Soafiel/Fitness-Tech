import { SetCalories } from "./SetCalories";
import type { Entry } from "./domain";
import type { Rates } from "./energy/sets";
import { loggedSeconds, estimate, inputsFor, type ActivityInput } from "./energy/estimate";
import { t } from "./i18n";

type Props = {
    day: string;
    savedKg?: number;
    sets: Entry[];
    rates?: Rates;
    input?: ActivityInput;
    change: (input: ActivityInput) => void;
};

export function ActiveCalories({ day, savedKg, sets, rates, input, change }: Props) {
    const recorded = loggedSeconds(sets, day);
    const draft = inputsFor(day, input);
    const result = estimate(draft, savedKg, recorded);
    const update = (patch: Partial<ActivityInput>) => change({ ...draft, ...patch });
    const error = result.kg === null && draft.kg.trim() ? t("Podaj wagę od 30 do 400 kg.")
        : result.steps === null && draft.steps.trim() ? t("Podaj od 0 do 200 000 pełnych kroków.")
        : result.minutes === null && draft.minutes.trim() ? t("Podaj od 0 do 1440 pełnych minut.") : "";
    const kcal = (amount: number | null) => amount === null ? "—" : "≈ " + amount + " kcal";

    return <section className="active-energy">
        <h2>{t("Aktywne kalorie")}</h2>
        <div className="energy-grid">
            <label>{t("Kroki dzisiaj")}
                <input inputMode="numeric" placeholder={t("np. 8000")} value={draft.steps}
                    onChange={event => update({ steps: event.target.value })} />
            </label>
            <label>{t("Trening siłowy (min)")}
                <input inputMode="numeric" placeholder={recorded ? String(Math.max(1, Math.round(recorded / 60))) : t("np. 60")}
                    value={draft.minutes} onChange={event => update({ minutes: event.target.value })} />
            </label>
            <label>{t("Waga do obliczeń (kg)")}
                <input inputMode="decimal" placeholder={savedKg ? String(savedKg) : t("np. 75")} value={draft.kg}
                    onChange={event => update({ kg: event.target.value })} />
            </label>
            <label>{t("Intensywność treningu")}
                <select value={draft.vigorous ? "high" : "regular"} onChange={event => update({ vigorous: event.target.value === "high" })}>
                    <option value="regular">{t("Umiarkowana")}</option>
                    <option value="high">{t("Wysoka")}</option>
                </select>
            </label>
        </div>
        {error ? <small role="alert">{error}</small> : result.kg == null && <small>{t("Wpisz wagę, aby obliczyć kalorie.")}</small>}
        <div className="energy-grid energy-result" aria-live="polite">
            <div><small>{t("Chodzenie")}</small><b>{kcal(result.walking)}</b></div>
            <div><small>{t("Trening według czasu")}</small><b>{kcal(result.lifting)}</b></div>
        </div>
        {recorded > 0 && <small>{draft.minutes.trim() ? t("Wpisany czas zastępuje czas z dziennika.") : t("Czas z zakończonych treningów.")}</small>}
        <SetCalories sets={sets} kg={result.kg} rates={rates} />
        <details>
            <summary>{t("Jak liczymy kalorie?")}</summary>
            <p>{t("Szacujemy wydatek ponad spoczynek. Przyjmujemy marsz 100 kroków/min (3 MET) i trening 3,5 lub 6 MET. Tempo, przerwy i teren wpływają na wynik.")}</p>
            <p>{t("Serie liczymy z liczby powtórzeń, masy ciała i szacowanego tempa. Dla 8 ćwiczeń dopasowujemy koszt do procentu 1RM, maksymalnie 80%. Przy braku danych korzystamy z MET i zakładamy 4 sekundy na powtórzenie.")}</p>
            <p>{t("Kroki mogą obejmować trening, dlatego wyników nie sumujemy i nie zmieniamy celu diety. Ręczne wpisy działają tylko w tej sesji.")}</p>
        </details>
    </section>;
}
