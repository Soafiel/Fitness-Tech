import { useState } from "react";
import { View } from "react-native";
import { approx, setEnergy, type Rates } from "../../web/src/energy/sets";
import { estimate, loggedSeconds, type ActivityInput } from "../../web/src/energy/estimate";
import type { Diary } from "./model";
import { Button, Field, Label, Section, Toggle, styles } from "./ui";

type Props = {
    diary: Diary;
    rates?: Rates;
    draft: ActivityInput;
    change: (next: ActivityInput) => void;
    sensor: number | null;
    source: string;
    enabled: boolean;
    enable?: () => void;
    busy: boolean;
};

export function ActiveCalories({ diary, rates, draft, change, sensor, source, enabled, enable, busy }: Props) {
    const [expanded, setExpanded] = useState(() => !(draft.kg || diary.weightKg) || (!enabled && !draft.steps));
    const recorded = loggedSeconds(diary.sets, draft.day);
    const result = estimate(draft, diary.weightKg, recorded, sensor);
    const energy = setEnergy(diary.sets.filter(row => row.day === draft.day), result.kg, rates);
    const update = (patch: Partial<ActivityInput>) => change({ ...draft, ...patch });
    const kcal = (amount: number | null) => amount === null ? "—" : "≈ " + amount + " kcal";

    return <Section title="Aktywne kalorie">
        <View style={styles.row}>
            <View style={styles.main}>
                <Label kind="bold">Kroki · {result.steps ?? "—"}</Label>
                <Label kind="accent">{kcal(result.walking)}</Label>
            </View>
            <View style={styles.main}>
                <Label kind="bold">Siłownia · {result.minutes == null ? "—" : Math.round(result.minutes) + " min"}</Label>
                <Label kind="accent">{kcal(result.lifting)}</Label>
            </View>
        </View>
        <SetCalories energy={energy} />
        {enabled && <Label kind="muted">{sensor === null ? "Brak odczytu. Sprawdź uprawnienia lub wpisz kroki ręcznie."
            : source + " · " + sensor + (draft.steps.trim() ? " (używasz wpisu ręcznego)" : "")}</Label>}
        {!!enable && !enabled && <Button label={"Włącz: " + source} disabled={busy} onPress={enable} />}
        {!enable && <Label kind="muted">W Expo Go na Androidzie wpisz kroki ręcznie. Pełna aplikacja obsługuje Health Connect.</Label>}
        {expanded && <>
            <Field label="Kroki dzisiaj" keyboardType="number-pad" value={draft.steps}
                placeholder={sensor == null ? "np. 8000" : String(sensor)} onChangeText={steps => update({ steps })} />
            {!!draft.steps.trim() && result.steps === null && <Label>Podaj od 0 do 200 000 pełnych kroków.</Label>}
            <Field label="Waga do obliczeń (kg)" keyboardType="decimal-pad" value={draft.kg}
                placeholder={diary.weightKg ? String(diary.weightKg) : "np. 75"} onChangeText={kg => update({ kg })} />
            {result.kg == null && <Label kind="muted">Podaj wagę od 30 do 400 kg.</Label>}
            <Field label="Trening siłowy (min)" keyboardType="number-pad" value={draft.minutes}
                placeholder={recorded ? String(Math.round(recorded / 60)) : "np. 60"} onChangeText={minutes => update({ minutes })} />
            {!!draft.minutes.trim() && result.minutes === null && <Label>Podaj od 0 do 1440 pełnych minut.</Label>}
            <Toggle label="Wysoka intensywność treningu" value={draft.vigorous} change={vigorous => update({ vigorous })} />
            <Label kind="muted">Serie liczymy z liczby powtórzeń, masy ciała i szacowanego tempa. Dla 8 ćwiczeń dopasowujemy koszt do procentu 1RM, maksymalnie 80%. Przy braku danych korzystamy z MET i zakładamy 4 sekundy na powtórzenie.</Label>
            <Label kind="muted">Puste pola korzystają z odczytu kroków, ostatniej wagi i czasu zakończonych treningów. Ręczne wpisy zastępują te wartości tylko w tej sesji.</Label>
            <Label kind="muted">Szacunek ponad spoczynek dla marszu 100 kroków/min i treningu o umiarkowanej lub wysokiej intensywności. Kroki mogą obejmować trening, więc nie sumujemy wyników ani nie zmieniamy celu diety.</Label>
        </>}
        <Button small label={expanded ? "Zwiń obliczenia" : "Edytuj obliczenia"} onPress={() => setExpanded(!expanded)} />
    </Section>;
}

export function SetCalories({ energy }: { energy: ReturnType<typeof setEnergy> }) {
    if (!energy) return null;
    return <>
        <Label kind="bold">Suma serii · {approx(energy.total)}</Label>
        {energy.items.map(item => <View style={styles.row} key={item.name}>
            <View style={styles.main}>
                <Label>{item.name}</Label>
                <Label kind="muted">Serie · {item.sets} · Powtórzenia · {item.reps} · {item.met ? "MET" : "% 1RM"}</Label>
            </View>
            <Label kind="accent">{approx(item.kcal)}</Label>
        </View>)}
        <Label kind="muted">Tylko praca w seriach, bez przerw. Nie dodawaj do wyniku z czasu treningu.</Label>
    </>;
}
