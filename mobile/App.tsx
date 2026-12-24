import { Manrope_500Medium } from "@expo-google-fonts/manrope/500Medium";
import { Manrope_700Bold } from "@expo-google-fonts/manrope/700Bold";
import { SourceSerif4_600SemiBold } from "@expo-google-fonts/source-serif-4/600SemiBold";
import { useFonts } from "expo-font";
import { usePreventScreenCapture } from "expo-screen-capture";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { ActivityIndicator } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { clearDevice, savedSettings } from "./src/device";
import { Journal } from "./src/Journal";
import { Login, type Session, useChallenge } from "./src/Login";
import type { Settings } from "./src/model";
import { report, useColors } from "./src/ui";

function Root() {
    const c = useColors();
    const [ready, fontError] = useFonts({ Manrope_500Medium, Manrope_700Bold, SourceSerif4_600SemiBold });
    const [session, setSession] = useState<Session>();
    const [saved, setSaved] = useState<Settings | null>();
    const [attempt, setAttempt] = useState(0);
    const { modal, prompt } = useChallenge();
    usePreventScreenCapture();

    useEffect(() => {
        savedSettings().then(async value => {
            if (!value) await clearDevice();
            setSaved(value);
        }).catch(error => {
            report(error);
            setSaved(null);
        });
    }, []);

    function forget() {
        setSaved(undefined);
        if (session) void session.client.close();
        setSession(undefined);
        setAttempt(n => n + 1);
        clearDevice().catch(report).finally(() => setSaved(null));
    }

    return <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
        <StatusBar style="auto" />
        {(!ready && !fontError) || saved === undefined ? <ActivityIndicator style={{ flex: 1 }} color={c.accent} />
            : session ? <Journal key={session.account?.workoutKey || "guest"} session={session} exit={forget}
                enter={next => {
                    void session.client.close();
                    void clearDevice().catch(report);
                    setSession(next);
                }} />
                : <Login key={attempt} enter={setSession} prompt={prompt} saved={saved} forget={forget} />}
        {modal}
    </SafeAreaView>;
}

export default function App() {
    return <SafeAreaProvider><Root /></SafeAreaProvider>;
}
