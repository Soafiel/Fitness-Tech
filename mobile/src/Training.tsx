import { SetCalories } from "./ActiveCalories";
import { setEnergy, suggestions, type Rates } from "../../web/src/energy/sets";
import { useState } from "react";
import { Keyboard, KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import type { Diary, Exercise, Plan } from "./model";
import { decimal } from "./model";
import { Button, Field, Label, Section, styles, useColors } from "./ui";

type Props = {
    diary: Diary;
    rates?: Rates;
    bodyKg: number | null;
    active: boolean;
    busy: boolean;
    run: (action: () => Promise<void>) => void;
    book: (id: number) => Promise<void>;
    log: (exercise: Exercise, rest: number) => Promise<void>;
    save: (plan: Omit<Plan, "id">) => Promise<void>;
    finish: () => Promise<void>;
};

function readName(value: string) {
    if (!value.trim()) throw new Error("Wpisz nazwę.");
    return value.trim();
}

export function Training({ diary, rates, bodyKg, active, busy, run, log, save, finish, book }: Props) {
    const c = useColors();
    const [creating, setCreating] = useState(false);
    const [title, setTitle] = useState("");
    const [items, setItems] = useState<Exercise[]>([]);
    const [planId, setPlanId] = useState<number>();
    const [exercise, setExercise] = useState("");
    const [kg, setKg] = useState("");
    const [reps, setReps] = useState("");
    const [sets, setSets] = useState("3");
    const [rest, setRest] = useState("90");
    const [picking, setPicking] = useState(true);
    const plan = diary.plans.find(p => p.id === planId);
    const previous = diary.sets.find(entry => entry.exercise === exercise);

    function choose(item?: Exercise) {
        const last = diary.sets.find(entry => entry.exercise === item?.exercise);
        setExercise(item?.exercise || "");
        setKg(String(last?.kg ?? item?.kg ?? "").replace(".", ","));
        setReps(String(last?.reps ?? item?.reps ?? ""));
        setPicking(false);
    }

    function read(): Exercise {
        return {
            exercise: readName(exercise), kg: decimal(kg, 0.1, 1000),
            reps: decimal(reps, 1, 100, true), sets: creating ? decimal(sets, 1, 20, true) : 1
        };
    }

    function submit() {
        Keyboard.dismiss();
        void run(async () => {
            if (creating) {
                if (items.length >= 30) throw new Error("Plan może zawierać do 30 ćwiczeń.");
                setItems([...items, read()]);
                choose();
            } else await log(read(), decimal(rest, 0, 3600, true));
        });
    }

    return <KeyboardAvoidingView style={styles.main} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
            {creating ? <>
                <Label kind="title">Nowy plan</Label>
                <Field label="Nazwa planu" value={title} onChangeText={setTitle} maxLength={80} />
                {items.map((item, index) => <View key={index} style={styles.row}>
                    <View style={styles.main}><Label>{item.exercise} · {item.sets} × {item.reps} · {item.kg} kg</Label></View>
                    <Button small label="Usuń" onPress={() => setItems(items.filter((_, n) => n !== index))} />
                </View>)}
                {items.length > 0 && <Button primary label="Zapisz plan" disabled={busy || !!exercise.trim()} onPress={() => run(async () => {
                    await save({ name: readName(title), exercises: items });
                    setItems([]);
                    setTitle("");
                    setCreating(false);
                    setPicking(true);
                })} />}
                <Button small label="Wróć do treningu" onPress={() => {
                    setCreating(false);
                    choose();
                    setPicking(true);
                }} />
            </> : picking ? <>
                <Label kind="title">Trening</Label>
                {diary.plans.map(item => <Button label={(diary.booked.includes(item.id) ? "Dziś · " : "") + item.name}
                    key={item.id} primary={planId === item.id} onPress={() => setPlanId(item.id === planId ? undefined : item.id)} />)}
                {plan && <Section title={plan.name}>
                    {plan.exercises.map((item, index) => <Button key={index}
                        label={item.exercise + " · " + item.sets + " × " + item.reps + " · " + item.kg + " kg"}
                        onPress={() => choose(item)} />)}
                    {!diary.booked.includes(plan.id) && <Button small label="Zaplanuj na dziś" disabled={busy}
                        onPress={() => run(() => book(plan.id))} />}
                </Section>}
                <Button primary={!diary.plans.length} label="Ćwiczenie spoza planu" onPress={() => {
                    setPlanId(undefined);
                    choose();
                }} />
                <Button label="Ułóż własny plan" small onPress={() => {
                    setCreating(true);
                    setPlanId(undefined);
                    choose();
                }} />
            </> : <View style={styles.row}>
                <View style={styles.main}><Label kind="section">{plan?.name || "Dodaj serię"}</Label></View>
                <Button small label="Zmień ćwiczenie" onPress={() => setPicking(true)} />
            </View>}
            {!picking && <>
                {plan ? <Label kind="bold">{exercise}</Label> :
                    <Field label="Ćwiczenie" value={exercise} onChangeText={setExercise} maxLength={80} />}
                {!plan && suggestions(exercise).map(name =>
                    <Button key={name} small label={name} onPress={() => setExercise(name)} />)}
                {previous && <Label kind="muted">Ostatnio dzisiaj · {previous.kg} kg × {previous.reps}</Label>}
                <View style={styles.row}>
                    <View style={styles.main}>
                        <Field label="Ciężar (kg)" value={kg} placeholder="62,5" onChangeText={setKg} keyboardType="decimal-pad" maxLength={7} />
                    </View>
                    <View style={styles.main}>
                        <Field label="Powtórzenia" value={reps} onChangeText={setReps} keyboardType="number-pad" maxLength={3} />
                    </View>
                </View>
                {creating ? <Field label="Liczba serii" value={sets} onChangeText={setSets} keyboardType="number-pad" maxLength={2} />
                    : <Field label="Przerwa (s)" value={rest} onChangeText={setRest} keyboardType="number-pad" maxLength={4} />}
            </>}
            {active && !creating && <Button label="Zakończ trening" disabled={busy} onPress={() => run(finish)} />}
            {!creating && diary.sets.length > 0 && <Section title="Dzisiejsze serie">
                {bodyKg ? <SetCalories energy={setEnergy(diary.sets, bodyKg, rates)} />
                    : <Label kind="muted">Wpisz wagę na ekranie Dziś, aby oszacować kalorie.</Label>}
                {diary.sets.map((entry, index) => <Label key={index}>{entry.exercise} · {entry.kg} kg × {entry.reps}</Label>)}
            </Section>}
        </ScrollView>
        {!picking && <View style={{ paddingHorizontal: 18, paddingVertical: 8, backgroundColor: c.bg }}>
            <Button label={busy ? "Zapisywanie…" : creating ? "Dodaj ćwiczenie do planu" : "Zapisz serię"}
                disabled={busy || !exercise.trim() || !kg || !reps} primary onPress={submit} />
        </View>}
    </KeyboardAvoidingView>;
}
