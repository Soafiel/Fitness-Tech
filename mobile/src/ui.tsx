import { useRef, useState, type ReactNode } from "react";
import {
    Alert, KeyboardAvoidingView, Linking, Platform, Pressable, ScrollView, StyleSheet,
    Switch, Text, TextInput, useColorScheme, View, type TextInputProps
} from "react-native";
import { Expired } from "./client";

export function useColors() {
    return useColorScheme() === "dark"
        ? { bg: "#081f18", paper: "#102b22", ink: "#f8f6ea", muted: "#b8cdbf", line: "#547165", accent: "#a7d6ab", inverse: "#092018" }
        : { bg: "#f8f7f2", paper: "#fefdf9", ink: "#272723", muted: "#605f59", line: "#96948b", accent: "#ae2025", inverse: "#fffdf9" };
}

export const styles = StyleSheet.create({
    main: { flex: 1 },
    page: { width: "100%", maxWidth: 620, padding: 20, gap: 18, alignSelf: "center" },
    section: { paddingVertical: 15, borderTopWidth: StyleSheet.hairlineWidth, gap: 12 },
    row: { flexDirection: "row", alignItems: "center", gap: 10 },
    input: { paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderRadius: 5, minHeight: 50, fontSize: 17, fontFamily: "Manrope_500Medium" },
    button: { minHeight: 48, paddingVertical: 10, paddingHorizontal: 12, justifyContent: "center", borderRadius: 5, borderWidth: 1 },
    nav: { paddingVertical: 6, paddingHorizontal: 10, flexDirection: "row", borderTopWidth: StyleSheet.hairlineWidth }
});

export function Label({ children, kind = "normal", center = false }: {
    children: ReactNode; kind?: "title" | "section" | "muted" | "bold" | "accent" | "normal" | "inverse"; center?: boolean;
}) {
    const c = useColors();
    const serif = kind === "title" || kind === "section";
    const color = kind === "muted" || kind === "accent" || kind === "inverse" ? c[kind] : c.ink;
    return <Text accessibilityRole={serif ? "header" : undefined} style={{
        fontFamily: serif ? "SourceSerif4_600SemiBold" : ["normal", "muted"].includes(kind) ? "Manrope_500Medium" : "Manrope_700Bold",
        color, fontSize: kind === "title" ? 32 : serif ? 23 : kind === "muted" ? 14 : 16,
        textAlign: center ? "center" : "left", fontVariant: ["tabular-nums"]
    }}>{children}</Text>;
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
    const c = useColors();
    return <View style={{ gap: 6, flexGrow: 1, flexBasis: "auto" }}>
        <Label kind="bold">{label}</Label>
        <TextInput accessibilityLabel={label} autoCorrect={false} placeholderTextColor={c.muted}
            selectTextOnFocus={props.keyboardType === "decimal-pad" || props.keyboardType === "number-pad"}
            style={[styles.input, { backgroundColor: c.paper, borderColor: c.line, color: c.ink }]} {...props} />
    </View>;
}

export function Button({ label, onPress, disabled, primary, small }: {
    label: string; onPress: () => void; disabled?: boolean; primary?: boolean; small?: boolean;
}) {
    const c = useColors();
    return <Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled: !!disabled }}
        onPress={onPress} style={({ pressed }) => [styles.button, {
            backgroundColor: primary ? c.accent : small ? "transparent" : c.paper,
            opacity: disabled ? 0.5 : pressed ? 0.72 : 1, paddingHorizontal: small ? 4 : 12,
            borderColor: primary || small ? "transparent" : c.line
        }]}>
        <Label center kind={primary ? "inverse" : small ? "accent" : "bold"}>{label}</Label>
    </Pressable>;
}

export function Toggle({ label, value, change, disabled }: {
    label: string; value: boolean; change: (next: boolean) => void; disabled?: boolean;
}) {
    const c = useColors();
    return <View style={[styles.row, { minHeight: 44 }]}>
        <View style={styles.main}><Label>{label}</Label></View>
        <Switch accessibilityLabel={label} trackColor={{ true: c.accent }} disabled={disabled} value={value} onValueChange={change} />
    </View>;
}

export function Section({ title, children }: { title?: string; children: ReactNode }) {
    const c = useColors();
    return <View style={[styles.section, { borderColor: c.line }]}>
        {title && <Label kind="section">{title}</Label>}
        {children}
    </View>;
}

export function Page({ children }: { children: ReactNode }) {
    return <KeyboardAvoidingView style={styles.main} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={styles.page}>
            {children}
        </ScrollView>
    </KeyboardAvoidingView>;
}

export function report(error: unknown) {
    const text = error instanceof Error && /^[A-ZĄĆĘŁŃÓŚŹŻ][^:/\n]{2,120}\.$/.test(error.message) ? error.message : "Spróbuj ponownie lub sprawdź uprawnienia urządzenia.";
    Alert.alert("Fitness-Tech", text);
}

export function useTask(expire?: () => void) {
    const [busy, setBusy] = useState(false);
    const pending = useRef(false);
    async function run(action: () => Promise<void>) {
        if (pending.current) return;
        pending.current = true;
        setBusy(true);
        try {
            await action();
        } catch (error) {
            if (error instanceof Expired && expire) expire();
            else report(error);
        } finally {
            pending.current = false;
            setBusy(false);
        }
    }
    return { run, busy };
}

export function Documents({ base }: { base: string }) {
    if (!base) return null;
    return <View style={[styles.row, { justifyContent: "space-between", flexWrap: "wrap" }]}>
        <Button small label="Prywatność" onPress={() => Linking.openURL(base + "/privacy").catch(report)} />
        <Button small label="Regulamin" onPress={() => Linking.openURL(base + "/terms").catch(report)} />
        <Button small label="Kontakt" onPress={() => Linking.openURL(base + "/contact").catch(report)} />
    </View>;
}
