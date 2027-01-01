import { useState } from "react";
import { View } from "react-native";
import { chart, metricKeys, metrics, type Metric, type weekStats } from "../../web/src/energy/week";
import { Button, Label, Section, styles, useColors } from "./ui";

export function Weekly({ rows }: { rows: ReturnType<typeof weekStats> }) {
    const [metric, setMetric] = useState<Metric>("kcal");
    const { bars, total } = chart(rows, metric);
    const c = useColors();
    const names = ["Pn", "Wt", "Śr", "Cz", "Pt", "So", "Nd"];
    return <Section title="Ten tydzień">
        <View style={[styles.row, { flexWrap: "wrap" }]}>
            {metricKeys.map(key => <Button small key={key} label={key === "kcal" ? "Kalorie" : metrics[key]}
                primary={key === metric} onPress={() => setMetric(key)} />)}
        </View>
        <Label kind="bold">{metrics[metric]} · {total ?? "—"}{metric === "kcal" ? " kcal" : ""}</Label>
        {bars.map(({ value, percent }, i) => <View key={rows[i].day} style={styles.row}>
            <View style={{ width: 30 }}><Label kind="muted">{names[i]}</Label></View>
            <View style={{ flex: 1, backgroundColor: c.paper }}>
                <View style={{ height: 9, borderRadius: 2, width: `${percent}%`, backgroundColor: c.accent }} />
            </View>
            <View style={{ width: 70 }}><Label>{value ?? "—"}</Label></View>
        </View>)}
        <Label kind="muted">Suma obejmuje dostępne wpisy. Kreska oznacza brak danych.</Label>
    </Section>;
}
