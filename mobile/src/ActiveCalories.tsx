import { level, effortFields } from "../../web/src/workouts/types";
import { useState } from "react";
import { View } from "react-native";
import { IntensityChoice, WorkoutChoice } from "./WorkoutHistory";
import { breakLabels, breakModes, type WorkoutSettings } from "../../web/src/workouts/types";
import { checkDuration, approx, blockLabel, clockLabel, dailyCalories, setEnergy, type LiveWorkout, type Rates } from "../../web/src/energy/sets";
import { estimate, type ActivityInput } from "../../web/src/energy/estimate";
import type { Diary } from "./model";
import { Button, Field, Label, Section, styles } from "./ui";

type Props = {
    live?: LiveWorkout;
    diary: Diary;
    rates?: Rates;
    draft: ActivityInput;
    change: (next: ActivityInput) => void;
    sensor: number | null;
    source: string;
    enabled: boolean;
    enable?: () => void;
    save: (settings: WorkoutSettings) => void;
    busy: boolean;
};

export function ActiveCalories({ diary, live, rates, draft, change, sensor, source, enabled, enable, save, busy }: Props) {
    const [expanded, setExpanded] = useState(() => !(draft.kg || diary.weightKg) || (!enabled && !draft.steps));
    const result = estimate(draft, diary.weightKg, 0, sensor);
    const summary = dailyCalories(diary.sets, draft, result, rates, live);
    const hasSets = summary.sessions.length > 0;
    const update = (patch: Partial<ActivityInput>) => change({ ...draft, ...patch });
    const kcal = (amount: number | null) => amount === null ? "—" : "≈ " + amount + " kcal";

    return <Section title="Aktywne kalorie">
        <View style={styles.row}>
            <View style={styles.main}>
                <Label kind="bold">Kroki · {result.steps ?? "—"}</Label>
                <Label kind="accent">{kcal(result.walking)}</Label>
            </View>
            <View style={styles.main}>
                <Label kind="bold">{hasSets || live ? "Trening z przerwami" : "Trening siłowy"}</Label>
                <Label kind="accent">{kcal(summary.training)}</Label>
            </View>
        </View>
        <View style={styles.row}>
            <View style={styles.main}><Label kind="bold">Łącznie spalone kalorie</Label></View>
            <Label kind="accent">{kcal(summary.total)}</Label>
        </View>
        {summary.sessions.map(session => {
            const { workoutId, workoutType, intensity, restMode } = session;
            const settings = { day: draft.day, workoutId: workoutId ?? "", workoutType, ...effortFields(intensity), restMode };
            return <View style={{ gap: 8 }} key={workoutId ?? "legacy"}>
                <WorkoutChoice value={workoutType} disabled={!workoutId || busy}
                    change={value => save({ ...settings, workoutType: value })} />
                <IntensityChoice value={intensity} disabled={!workoutId || busy}
                    change={value => save({ ...settings, ...effortFields(value) })} />
                <Label kind="muted">Aktywność w przerwach</Label>
                <View style={[styles.row, { flexWrap: "wrap" }]}>
                    {breakModes.map(mode => <Button small key={mode} primary={restMode === mode}
                        label={breakLabels[mode]} disabled={!workoutId || busy} onPress={() => save({ ...settings, restMode: mode })} />)}
                </View>
                <Label>Czas treningu · {clockLabel(session.elapsed)} min:s</Label>
                {workoutId && workoutId !== live?.id && <AdjustTime key={session.elapsed} seconds={session.elapsed}
                    busy={busy} save={seconds => save({ ...settings, seconds })} />}
                <SetCalories energy={session} hasWeight={session.kcal != null} />
                <Label kind="muted">Serie · {session.sets} · Powtórzenia · {session.reps} · Objętość · {Number(session.volume.toFixed(2))} kg</Label>
            </View>;
        })}
        {!hasSets && <>
            <WorkoutChoice value={draft.workoutType ?? null} change={workoutType => update({ workoutType })} />
            <IntensityChoice value={level(draft)} change={value => update(effortFields(value))} />
            <Label kind="muted">Zapisz serię w zakładce Trening, aby zobaczyć ćwiczenia i kalorie.</Label>
        </>}
        {enabled && <Label kind="muted">{sensor === null ? "Brak odczytu. Sprawdź uprawnienia lub wpisz kroki ręcznie."
            : source + " · " + sensor + (draft.steps.trim() ? " (używasz wpisu ręcznego)" : "")}</Label>}
        {!!enable && !enabled && <Button label={"Włącz: " + source} disabled={busy} onPress={enable} />}
        {!enable && <Label kind="muted">W Expo Go na Androidzie wpisz kroki ręcznie. Pełna aplikacja obsługuje Health Connect.</Label>}
        {expanded && <>
            <Field label="Kroki dzisiaj" keyboardType="number-pad" value={draft.steps}
                placeholder={sensor == null ? "np. 8000" : String(sensor)} onChangeText={steps => update({ steps })} />
            {!!draft.steps.trim() && result.steps === null && <Label>Podaj od 0 do 200 000 pełnych kroków.</Label>}
            <Field label="Kroki z treningu w dziennej sumie" keyboardType="number-pad" placeholder="0"
                value={draft.workoutSteps ?? ""} onChangeText={workoutSteps => update({ workoutSteps })} />
            {result.excluded == null && <Label>Podaj liczbę kroków od zera do dziennej sumy.</Label>}
            <Field label="Waga do obliczeń (kg)" keyboardType="decimal-pad" value={draft.kg}
                placeholder={diary.weightKg ? String(diary.weightKg) : "np. 75"} onChangeText={kg => update({ kg })} />
            {result.kg == null && <Label kind="muted">Podaj wagę od 30 do 400 kg.</Label>}
            {!hasSets && !live && <>
                <Field label="Trening siłowy (min)" keyboardType="number-pad" value={draft.minutes}
                    placeholder="Bez serii · np. 60" onChangeText={minutes => update({ minutes })} />
                {!!draft.minutes.trim() && result.minutes === null && <Label>Podaj od 0 do 1440 pełnych minut.</Label>}
            </>}
            <Label kind="muted">Od czasu stopera odejmujemy szacowany czas serii. Stanie, lekki ruch i wolny marsz to 1,3, 1,8 i 2,3 MET. Wynik obejmuje aktywne kalorie do zakończenia treningu.</Label>
            <Label kind="muted">1RM może być zmierzone lub oszacowane. Partie mięśni wynikają z ćwiczeń. Sam wybór rodzaju treningu nie zwiększa wyniku.</Label>
            <Label kind="muted">Dla 8 ćwiczeń z dostępnym 1RM wysiłek wynika z obciążenia względem maksimum. W pozostałych przypadkach zakładamy 4 s na powtórzenie i dobieramy MET do ruchu i intensywności. W każdym ćwiczeniu, także własnym, korygujemy kalorie serii według wpisanego ciężaru i masy ciała. Ta orientacyjna korekta nie obejmuje przerw.</Label>
            <Label kind="muted">Kroki zrobione podczas treningu mogą zawyżać sumę. Wynik nie zmienia celu diety.</Label>
        </>}
        <Button small label={expanded ? "Zwiń obliczenia" : "Edytuj obliczenia"} onPress={() => setExpanded(!expanded)} />
    </Section>;
}

export function SetCalories({ energy, hasWeight = true }: { energy: ReturnType<typeof setEnergy>; hasWeight?: boolean }) {
    if (!energy) return null;
    return <>
        <Label kind="bold">Cały trening · {hasWeight ? approx(energy.total) : "—"}</Label>
        <Label>Suma serii · {hasWeight ? approx(energy.series) : "—"} · {clockLabel(energy.workSeconds)}</Label>
        <Label>Przerwy i zmiany ćwiczeń · {hasWeight ? approx(energy.rest) : "—"} · {clockLabel(energy.restSeconds)}</Label>
        {checkDuration(energy.elapsed, energy.workSeconds) && <Label kind="accent">Ponad 90% czasu przypada na przerwy. Sprawdź czas treningu i liczbę zapisanych serii.</Label>}
        {energy.workSeconds > energy.elapsed && <Label kind="muted">Czas serii przekracza czas stopera. Liczymy tylko zapisane serie.</Label>}
        {energy.items.map(item => <View style={styles.row} key={item.name}>
            <View style={styles.main}>
                <Label>{item.name}</Label>
                {!!item.muscles && <Label kind="muted">{item.muscles}</Label>}
                {item.maxPercent != null && <Label kind="muted">Maks. obciążenie · {item.maxPercent}% 1RM</Label>}
                <Label kind="muted">{blockLabel(item.blocks)}</Label>
                <Label kind="muted">Serie · {item.sets} · Powtórzenia · {item.reps} · {item.met ? "MET" : "% 1RM"}</Label>
            </View>
            <Label kind="accent">{hasWeight ? approx(item.kcal, n => String(n).replace(".", ",")) : "—"}</Label>
        </View>)}

    </>;
}

function AdjustTime({ seconds, busy, save }: { seconds: number; busy: boolean; save: (seconds: number) => void }) {
    const [opened, toggle] = useState(false);
    const [minutes, setMinutes] = useState(String(Math.round(seconds / 60) || ""));
    if (!opened) return <Button small label="Popraw czas treningu" onPress={() => toggle(true)} />;
    return <>
        <Field label="Czas (min)" keyboardType="number-pad" value={minutes} onChangeText={setMinutes} />
        <View style={styles.row}>
            <Button small label="Zapisz czas" disabled={busy || !/^\d+$/.test(minutes) || +minutes < 1 || +minutes > 1440}
                onPress={() => { save(+minutes * 60); toggle(false); }} />
            <Button small label="Anuluj" onPress={() => toggle(false)} />
        </View>
    </>;
}
