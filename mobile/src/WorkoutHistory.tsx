import { useState } from "react";
import { View } from "react-native";
import { level, levels, options, type Level, workoutLabels, workoutTypes, type WorkoutCategory } from "../../web/src/workouts/types";
import { localDay, type Entry } from "./model";
import { Button, Label, Section, styles } from "./ui";

export function IntensityChoice({ value, change, disabled }: { value: Level; change: (key: Level) => void; disabled?: boolean }) {
    return <View style={{ gap: 6 }}>
        <Label kind="muted">Intensywność treningu</Label>
        <View style={[styles.row, { flexWrap: "wrap" }]}>
            {options.map(key => <Button small key={key} label={levels[key]} primary={value === key}
                disabled={disabled} onPress={() => change(key)} />)}
        </View>
    </View>;
}

type Choice = {
    value: WorkoutCategory;
    change: (type: WorkoutCategory) => void;
    disabled?: boolean;
    filter?: boolean;
};

export function WorkoutChoice({ value, change, disabled, filter }: Choice) {
    const [opened, toggle] = useState(false);
    const empty = filter ? "Wszystkie rodzaje" : "Bez kategorii";
    const title = "Rodzaj treningu · " + (value ? workoutLabels[value] : empty);
    if (disabled) return <Label kind="bold">{title}</Label>;
    return <>
        <Button small label={title} onPress={() => toggle(!opened)} />
        {opened && <View style={[styles.row, { flexWrap: "wrap" }]}>
            {[...workoutTypes, null].map(type => <Button small key={type ?? "none"} primary={value === type}
                label={type ? workoutLabels[type] : empty} onPress={() => { toggle(false); change(type); }} />)}
        </View>}
    </>;
}

type Page = { sets: Entry[]; next?: string };
export type HistoryProps = {
    loadHistory: (end: string, type: WorkoutCategory) => Promise<Page>;
    busy: boolean;
    run: (action: () => Promise<void>) => void;
};

export function WorkoutHistory({ loadHistory, busy, run }: HistoryProps) {
    const [type, setType] = useState<WorkoutCategory>(null);
    const [page, setPage] = useState<Page>();
    function show(filter: WorkoutCategory, end?: string) {
        run(async () => {
            const result = await loadHistory(end ?? localDay(), filter);
            setPage({ sets: end && page ? [...page.sets, ...result.sets] : result.sets, next: result.next });
            setType(filter);
        });
    }
    if (!page) return <Button label="Historia treningów" disabled={busy} onPress={() => show(null)} />;
    const groups = new Map<string, Entry[]>();
    for (const row of page.sets) {
        const key = row.day + "/" + (row.workoutId ?? "");
        const group = groups.get(key);
        if (group) group.push(row);
        else groups.set(key, [row]);
    }
    return <Section title="Historia treningów">
        <WorkoutChoice filter value={type} change={value => show(value)} disabled={busy} />
        {!groups.size && <Label kind="muted">Brak treningów w tym okresie.</Label>}
        {Array.from(groups, ([id, entries]) => {
            const first = entries[0];
            return <View key={id}>
                <Label kind="bold">{first.day} · {first.workoutType ? workoutLabels[first.workoutType] : "Bez kategorii"}</Label>
                <Label kind="muted">Intensywność · {levels[level(first)]}</Label>
                {entries.map((row, i) => <Label key={i}>{row.exercise} · {row.kg} kg × {row.reps}</Label>)}
            </View>;
        })}
        {page.next && <Button small label="Pokaż starsze" disabled={busy} onPress={() => show(type, page.next)} />}
        <Button small label="Zwiń historię" disabled={busy} onPress={() => setPage(undefined)} />
    </Section>;
}
