import { Column, Text } from "@expo/ui/jetpack-compose";
import { background, fillMaxSize, paddingAll } from "@expo/ui/jetpack-compose/modifiers";
import { requireNativeModule } from "expo";
import { createWidget } from "expo-widgets";
import type { Snapshot } from "./device";

const widget = createWidget("FitnessDay", (data: Snapshot) => {
    "widget";
    return <Column modifiers={[fillMaxSize(), background("#102b22"), paddingAll(14)]}>
        <Text color="#a7d6ab" style={{ fontSize: 16 }}>Fitness-Tech</Text>
        <Text color="#fffdf8" style={{ fontSize: 12 }}>{data.day}</Text>
        <Text color="#fffdf8">{data.sets}</Text>
        <Text color="#fffdf8">{data.water}</Text>
        <Text color="#fffdf8">{data.steps}</Text>
    </Column>;
}, { day: "Otwórz dziennik", sets: "", water: "", steps: "" });

export function snapshot(data: Snapshot) {
    widget.updateSnapshot(data);
}

export async function clock(start: number, end: number) {
    await requireNativeModule("FitnessDevice").showClock(start, end);
}
