import { isRunningInExpoGo, requireNativeModule } from "expo";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { defaults, origin } from "./model";
import type { Settings } from "./model";

export type Snapshot = { day: string; sets: string; water: string; steps: string };
export const blank = { day: "Otwórz dziennik", sets: "", water: "", steps: "" };
const extra = Constants.expoConfig?.extra;
export const expoGo = isRunningInExpoGo();
export const project = expoGo ? undefined : extra?.eas?.projectId as string | undefined;
const widgets = expoGo ? null : require("./widgets") as typeof import("./widgets");
const Store = expoGo ? null : require("expo-secure-store") as typeof import("expo-secure-store");

export function snapshot(value: Snapshot) {
    widgets?.snapshot(value);
}

export const base = (() => {
    try {
        const address = origin(process.env.EXPO_PUBLIC_API_URL || "", !expoGo && __DEV__ && extra?.local === true);
        if (expoGo && ["localhost", "127.0.0.1", "10.0.2.2", "[::1]"].includes(new URL(address).hostname)) return "";
        return address;
    } catch {
        return "";
    }
})();
const sessionKey = "fitness.session";
const preferences = "fitness.preferences";
const access = {
    keychainAccessible: Store?.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    requireAuthentication: true,
    authenticationPrompt: "Odblokuj Fitness-Tech"
};

export async function savedSettings(): Promise<Settings | null> {
    if (!Store) return null;
    const value = await Store.getItemAsync(preferences);
    if (!value) return null;
    const saved = JSON.parse(value);
    return saved.base === base ? { ...defaults, ...saved.settings } : null;
}

export async function saveSettings(settings: Settings) {
    if (!Store) return;
    await Store.setItemAsync(preferences, JSON.stringify({ base, settings }), { keychainAccessible: access.keychainAccessible });
}

export async function forgetSession() {
    if (!Store) return;
    await Store.deleteItemAsync(preferences);
    await Store.deleteItemAsync(sessionKey, { requireAuthentication: true });
}

export async function authenticate() {
    if (expoGo) throw new Error("Biometria wymaga pełnej aplikacji.");
    const LocalAuthentication = require("expo-local-authentication") as typeof import("expo-local-authentication");
    const result = await LocalAuthentication.authenticateAsync({
        promptMessage: access.authenticationPrompt, cancelLabel: "Anuluj",
        disableDeviceFallback: true, biometricsSecurityLevel: "strong"
    });
    if (!result.success) throw new Error("Nie potwierdzono tożsamości.");
}

export async function remember(session: string, settings: Settings) {
    if (!Store || !session || !Store.canUseBiometricAuthentication()) throw new Error("Skonfiguruj biometrię w ustawieniach telefonu.");
    if (Platform.OS === "ios") await authenticate();
    await Store.setItemAsync(sessionKey, JSON.stringify({ base, session }), access);
    await saveSettings(settings);
}

export async function recover() {
    if (!Store) throw new Error("Zaloguj się hasłem.");
    const raw = await Store.getItemAsync(sessionKey, access);
    const saved = raw && JSON.parse(raw);
    if (!saved || saved.base !== base || !/^[\w.-]{16,256}$/.test(saved.session)) {
        throw new Error("Zaloguj się ponownie hasłem.");
    }
    return saved.session as string;
}

export async function countSteps(request: boolean, daysAgo = 0): Promise<number | null> {
    if (!Number.isInteger(daysAgo) || daysAgo < 0 || daysAgo > 6) throw new RangeError();
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
    const until = daysAgo ? new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo + 1) : now;
    if (expoGo) {
        if (Platform.OS !== "ios") return null;
        const { Pedometer } = require("expo-sensors") as typeof import("expo-sensors");
        if (!await Pedometer.isAvailableAsync()) throw new Error("Krokomierz jest niedostępny.");
        const access = request ? await Pedometer.requestPermissionsAsync() : await Pedometer.getPermissionsAsync();
        if (!access.granted) throw new Error("Zezwól Expo Go na dostęp do ruchu i sprawności.");
        return (await Pedometer.getStepCountAsync(midnight, until)).steps;
    }
    if (Platform.OS === "ios") {
        const device = requireNativeModule("FitnessDevice");
        return daysAgo ? device.pastSteps(daysAgo) : device.steps(request);
    }
    const hc = require("react-native-health-connect") as typeof import("react-native-health-connect");
    if (!await hc.initialize()) throw new Error("Sprawdź dostępność Health Connect.");
    if (request) await hc.requestPermission([{ accessType: "read", recordType: "Steps" }]);
    const permissions = await hc.getGrantedPermissions();
    if (!permissions.some(p => p.accessType === "read" && p.recordType === "Steps")) {
        throw new Error("Zezwól na odczyt kroków w Health Connect.");
    }
    const result = await hc.aggregateRecord({
        recordType: "Steps", timeRangeFilter: {
            operator: "between",
            startTime: midnight.toISOString(),
            endTime: until.toISOString()
        }
    });
    return result.COUNT_TOTAL ?? null;
}

const channelId = "fitness-alerts";
const restId = expoGo ? "fitness-tech.rest" : "rest";
let alerts: typeof import("expo-notifications") | undefined;

function notifications() {
    if (!alerts) {
        const module = require("expo-notifications") as typeof import("expo-notifications");
        module.setNotificationHandler({
            handleNotification: async () => ({ shouldPlaySound: true, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true })
        });
        alerts = module;
    }
    return alerts;
}

if (!expoGo) notifications();

export async function allowAlerts() {
    const N = notifications();
    if (Platform.OS === "android") await N.setNotificationChannelAsync(channelId, {
        name: "Przerwy i przypomnienia", importance: N.AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 150, 250], sound: "default"
    });
    if (!(await N.requestPermissionsAsync()).granted) throw new Error("Zezwól na powiadomienia w ustawieniach systemu.");
}

export async function pushToken() {
    if (!project) throw new Error("Brak konfiguracji Expo Push.");
    await allowAlerts();
    const N = notifications();
    const token = await N.getExpoPushTokenAsync({ projectId: project });
    await N.setAutoServerRegistrationEnabledAsync(false);
    return token.data;
}

let sequence = Promise.resolve();
export function queue(action: () => Promise<void>) {
    const next = sequence.then(action);
    sequence = next.catch(() => undefined);
    return next;
}

export async function reminder(kind: "water" | "training", enabled: boolean) {
    if (expoGo) return;
    const N = notifications();
    const hours = kind === "water" ? [10, 14, 18] : [17];
    const body = kind === "water" ? "Pora na szklankę wody." : "Sprawdź plan treningowy na dziś.";
    for (const hour of hours) {
        const identifier = kind + hour;
        await N.cancelScheduledNotificationAsync(identifier);
        if (enabled) await N.scheduleNotificationAsync({
            identifier, content: { title: "Fitness-Tech", body, sound: "default" },
            trigger: { type: N.SchedulableTriggerInputTypes.DAILY, channelId, hour, minute: 0 }
        });
    }
}

export function updateClock(start: number, end: number, enabled: boolean, sound: boolean) {
    return queue(async () => {
        if (expoGo && !alerts && !sound) return;
        const N = notifications();
        await N.cancelScheduledNotificationAsync(restId);
        if (sound && end > Date.now()) await N.scheduleNotificationAsync({
            identifier: restId, content: { title: "Koniec przerwy", body: "Możesz zacząć kolejną serię.", sound: "default" },
            trigger: { type: N.SchedulableTriggerInputTypes.DATE, date: new Date(end), channelId }
        });
        await widgets?.clock(enabled ? start : 0, enabled ? end : 0);
    });
}

export function clearDevice() {
    return queue(async () => {
        if (expoGo) {
            if (alerts) {
                await alerts.cancelScheduledNotificationAsync(restId);
                await alerts.dismissNotificationAsync(restId);
            }
            return;
        }
        const N = notifications();
        const tasks = await Promise.allSettled([
            forgetSession(), N.cancelAllScheduledNotificationsAsync(), N.dismissAllNotificationsAsync(),
            widgets?.clock(0, 0), Promise.resolve().then(() => snapshot(blank)), N.setAutoServerRegistrationEnabledAsync(false)
        ]);
        if (tasks[0].status === "rejected") throw new Error("Nie udało się usunąć zapisanej sesji. Wyczyść pamięć aplikacji.");
    });
}
