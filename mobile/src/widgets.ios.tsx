import { Text, VStack } from "@expo/ui/swift-ui";
import { font } from "@expo/ui/swift-ui/modifiers";
import { createLiveActivity, createWidget } from "expo-widgets";
import type { Snapshot } from "./device";

const widget = createWidget("FitnessDay", (data: Snapshot) => {
    "widget";
    return <VStack alignment="leading" spacing={4}>
        <Text modifiers={[font({ size: 17, weight: "bold", design: "serif" })]}>Fitness-Tech</Text>
        <Text modifiers={[font({ size: 12 })]}>{data.day}</Text>
        <Text>{data.sets}</Text>
        <Text>{data.water}</Text>
        <Text>{data.steps}</Text>
    </VStack>;
}, { day: "Otwórz dziennik", sets: "", water: "", steps: "" });

const live = createLiveActivity("FitnessClock", (data: { start: number; end: number }) => {
    "widget";
    const timer = data.end
        ? <Text timerInterval={{ lower: new Date(data.start), upper: new Date(data.end) }} countsDown />
        : <Text date={new Date(data.start)} dateStyle="timer" />;
    return {
        banner: <VStack alignment="leading" spacing={6}>
            <Text>{data.end ? "Fitness-Tech · Przerwa" : "Fitness-Tech · Trening"}</Text>
            {timer}
        </VStack>,
        compactLeading: <Text>{data.end ? "Przerwa" : "Trening"}</Text>,
        compactTrailing: timer,
        expandedCenter: timer
    };
});

export function snapshot(data: Snapshot) {
    widget.updateSnapshot(data);
}

export async function clock(start: number, end: number) {
    const instances = live.getInstances();
    if (!start) {
        await Promise.all(instances.map(item => item.end("immediate")));
        return;
    }
    const stale = new Date(end || start + 8 * 3600000);
    if (instances[0]) await instances[0].update({ start, end }, stale);
    else live.start({ start, end }, undefined, stale);
}
