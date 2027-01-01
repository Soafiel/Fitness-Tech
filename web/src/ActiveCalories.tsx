import { level, effortFields } from "./workouts/types";
import { format, type Entry } from "./domain";
import { checkDuration, approx, blockLabel, clockLabel, dailyCalories, type Rates } from "./energy/sets";
import { estimate, inputsFor, type ActivityInput } from "./energy/estimate";
import { t } from "./i18n";
import { Intensity, WorkoutSelect } from "./WorkoutSelect";
import { useLiveWorkout, type Watch } from "./stopwatch";
import { breakLabels, breakModes, type RestMode, type WorkoutSettings } from "./workouts/types";

type Props = {
    day: string;
    watch?: Watch;
    savedKg?: number;
    sets: Entry[];
    rates?: Rates;
    input?: ActivityInput;
    change: (input: ActivityInput) => void;
    busy: boolean;
    save: (settings: WorkoutSettings) => Promise<void>;
};

export function ActiveCalories({ day, savedKg, sets, rates, input, change, busy, save, watch }: Props) {
    const live = useLiveWorkout(watch);
    const draft = inputsFor(day, input);
    const result = estimate(draft, savedKg, 0);
    const { sessions, training, total } = dailyCalories(sets, draft, result, rates, live);
    const update = (patch: Partial<ActivityInput>) => change({ ...draft, ...patch });
    const error = result.kg === null && draft.kg.trim() ? t("Podaj wagę od 30 do 400 kg.")
        : result.steps === null && draft.steps.trim() ? t("Podaj od 0 do 200 000 pełnych kroków.")
        : result.excluded === null ? t("Liczba kroków z treningu nie może przekraczać dziennej liczby kroków.")
        : !sessions.length && result.minutes === null && draft.minutes.trim() ? t("Podaj od 0 do 1440 pełnych minut.") : "";
    const kcal = (amount: number | null) => amount === null ? "—" : "≈ " + amount + " kcal";

    return <section className="active-energy">
        <h2>{t("Aktywne kalorie")}</h2>
        <div className="energy-grid">
            <label>{t("Kroki dzisiaj")}
                <input inputMode="numeric" placeholder={t("np. 8000")} value={draft.steps}
                    onChange={event => update({ steps: event.target.value })} />
            </label>
            <label>{t("Waga do obliczeń (kg)")}
                <input inputMode="decimal" placeholder={savedKg ? String(savedKg) : t("np. 75")} value={draft.kg}
                    onChange={event => update({ kg: event.target.value })} />
            </label>
            {!sessions.length && <>
                <WorkoutSelect value={draft.workoutType ?? null} change={workoutType => update({ workoutType })} />
                <Intensity value={level(draft)} change={value => update(effortFields(value))} />
            </>}
        </div>
        {error ? <small role="alert">{error}</small> : result.kg == null && <small>{t("Wpisz wagę, aby obliczyć kalorie.")}</small>}
        {!sessions.length && <>
            <small>{t("Zapisz pierwszą serię w zakładce Trening. Tu zobaczysz wykonane ćwiczenia i kalorie.")}</small>
            <details>
                <summary>{t("Trening bez zapisanych serii")}{draft.minutes && " · " + draft.minutes + " min"}</summary>
                <label>{t("Trening siłowy (min)")}
                    <input inputMode="numeric" placeholder={t("np. 60")} value={draft.minutes}
                        onChange={event => update({ minutes: event.target.value })} />
                </label>
            </details>
        </>}
        {sessions.map(({ workoutId, workoutType, intensity, restMode, elapsed, series, rest, workSeconds, restSeconds,
            kcal: energy, items, sets: count, reps, volume }, index) => {
            const settings = { day, workoutId: workoutId ?? "", workoutType, ...effortFields(intensity), restMode };
            const running = live?.id === workoutId;
            return <div key={workoutId ?? "legacy"} className="set-calories">
                <div className="row">
                    <strong>{t("Cały trening")}{sessions.length > 1 && " · " + (index + 1)}</strong>
                    <b>{energy == null ? "—" : approx(energy)}</b>
                </div>
                <div className="workout-options">
                    <WorkoutSelect value={workoutType} disabled={!workoutId || busy}
                        change={value => void save({ ...settings, workoutType: value })} />
                    <Intensity value={intensity} disabled={!workoutId || busy}
                        change={value => void save({ ...settings, ...effortFields(value) })} />
                </div>
                <div className="workout-options">
                    <label>{t("Aktywność w przerwach")}
                        <select value={restMode} disabled={!workoutId || busy}
                            onChange={event => void save({ ...settings, restMode: event.target.value as RestMode })}>
                            {breakModes.map(mode => <option key={mode} value={mode}>{t(breakLabels[mode])}</option>)}
                        </select>
                    </label>
                    <div className="energy-clock">
                        <small>{t("Czas treningu")} · {t("min:s")}</small>
                        <strong>{clockLabel(elapsed)}</strong>
                    </div>
                </div>
                {workoutId && !running && <details>
                    <summary>{t("Popraw czas treningu")}</summary>
                    <form className="row" onSubmit={event => {
                        event.preventDefault();
                        const form = event.currentTarget;
                        void save({ ...settings, seconds: Number(new FormData(form).get("duration")) * 60 });
                    }}>
                        <label>{t("Czas (min)")}<input type="number" min={1} max={1440} required name="duration"
                            key={elapsed} defaultValue={Math.round(elapsed / 60) || ""} /></label>
                        <button className="outline" disabled={busy}>{t("Zapisz czas")}</button>
                    </form>
                </details>}
                {items.some(item => !item.met) && <small>{t("Dla ćwiczeń oznaczonych % 1RM intensywność wynika z ciężaru.")}</small>}
                {items.map(item => <div className="row energy-exercise" key={item.name}>
                    <div>{item.name}
                        {item.muscles && <small>{t(item.muscles)}</small>}
                        <small>{blockLabel(item.blocks, format)} · {item.met ? "MET" : "% 1RM"}</small>
                        {item.maxPercent != null && <small>{t("Maks. obciążenie")} · {item.maxPercent}% 1RM</small>}
                    </div>
                    <b>{energy == null ? "—" : approx(item.kcal, format)}</b>
                </div>)}
                <div className="row"><span>{t("Wykonane serie")} · {clockLabel(workSeconds)}</span><b>{energy == null ? "—" : approx(series)}</b></div>
                <div className="row"><span>{t("Przerwy i zmiany ćwiczeń")} · {clockLabel(restSeconds)}</span><b>{energy == null ? "—" : approx(rest)}</b></div>
                {checkDuration(elapsed, workSeconds) && <small className="duration-hint">{t("Ponad 90% czasu przypada na przerwy. Sprawdź czas treningu i liczbę zapisanych serii.")}</small>}
                {workSeconds > elapsed && <small>{t("Czas serii przekracza czas stopera. Liczymy tylko zapisane serie.")}</small>}
                <small>{t("Serie")} · {count} &nbsp; {t("Powtórzenia")} · {reps} &nbsp; {t("Objętość")} · {format(volume)} kg</small>
            </div>;
        })}
        <div className="energy-grid energy-result" aria-live="polite">
            <div><small>{t("Kroki")}</small><b>{kcal(result.walking)}</b></div>
            <div><small>{sessions.length || live ? t("Trening z przerwami") : draft.minutes.trim() ? t("Trening według czasu") : t("Trening siłowy")}</small><b>{kcal(training)}</b></div>
            <div className="row energy-total"><strong>{t("Łącznie spalone kalorie")}</strong><b>{kcal(total)}</b></div>
        </div>
        <details>
            <summary>{t("Odejmij kroki z treningu")}{result.excluded ? " · " + result.excluded : ""}</summary>
            <label>{t("Kroki z treningu w dziennej sumie")}<input inputMode="numeric" placeholder="0"
                value={draft.workoutSteps ?? ""} onChange={event => update({ workoutSteps: event.target.value })} /></label>
        </details>
        <details>
            <summary>{t("Jak liczymy kalorie?")}</summary>
            <p>{t("Czas przerw to czas ze stopera pomniejszony o szacowany czas serii. Stanie, lekki ruch i wolny marsz to odpowiednio 1,3, 1,8 i 2,3 MET. Liczymy kalorie ponad spoczynek, bez doliczania spalania po treningu.")}</p>
            <p>{t("1RM może być zmierzone lub oszacowane. Partie mięśni wynikają z ćwiczeń. Sam wybór rodzaju treningu nie zwiększa wyniku.")}</p>
            <p>{t("Dla 8 ćwiczeń z dostępnym 1RM wysiłek wynika z obciążenia względem maksimum. W pozostałych przypadkach zakładamy 4 s na powtórzenie i dobieramy MET do ruchu i intensywności. W każdym ćwiczeniu, także własnym, korygujemy kalorie serii według wpisanego ciężaru i masy ciała. Ta orientacyjna korekta nie obejmuje przerw.")}</p>
            <p>{t("Kroki zrobione podczas treningu mogą zawyżać sumę. Możesz je odjąć od kalorii z kroków. Cel diety pozostaje bez zmian.")}</p>
        </details>
    </section>;
}
