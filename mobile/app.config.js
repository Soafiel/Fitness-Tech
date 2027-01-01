const identifier = process.env.MOBILE_APP_ID || "pl.fitnesstech.journal";
const projectId = process.env.EXPO_PUBLIC_PROJECT_ID;
const googleServicesFile = process.env.GOOGLE_SERVICES_FILE;
const local = process.env.MOBILE_LOCAL === "1";

module.exports = {
    name: "Fitness-Tech",
    slug: "fitness-tech",
    version: "1.0.0",
    icon: "./assets/icon.png",
    scheme: "fitnesstech",
    orientation: "portrait",
    userInterfaceStyle: "automatic",
    extra: { ...(projectId && { eas: { projectId } }), local },
    ios: {
        bundleIdentifier: identifier,
        entitlements: { "com.apple.developer.healthkit": true },
        infoPlist: {
            NSHealthShareUsageDescription: "Fitness-Tech odczytuje liczbę kroków z bieżącego tygodnia, aby pokazać ją na urządzeniu.",
            NSFaceIDUsageDescription: "Otwórz swoją sesję Fitness-Tech za pomocą Face ID.",
            NSSupportsLiveActivities: true,
            ...(local && { NSAppTransportSecurity: { NSAllowsLocalNetworking: true } })
        }
    },
    android: {
        package: identifier,
        allowBackup: false,
        ...(googleServicesFile && { googleServicesFile }),
        permissions: ["android.permission.health.READ_STEPS", "android.permission.VIBRATE", "android.permission.POST_NOTIFICATIONS"],
        blockedPermissions: ["android.permission.ACTIVITY_RECOGNITION", "android.permission.RECORD_AUDIO", "android.permission.READ_EXTERNAL_STORAGE", "android.permission.WRITE_EXTERNAL_STORAGE"]
    },
    plugins: [
        "expo-dev-client",
        "expo-font",
        ["expo-build-properties", { android: { minSdkVersion: 26, usesCleartextTraffic: local } }],
        ["expo-camera", {
            cameraPermission: "Zeskanuj kod kreskowy lub zrób zdjęcie posiłku.",
            recordAudioAndroid: false,
            microphonePermission: false
        }],
        ["expo-secure-store", { faceIDPermission: "Otwórz sesję Fitness-Tech za pomocą Face ID." }],
        ["expo-local-authentication", { faceIDPermission: "Otwórz sesję Fitness-Tech za pomocą Face ID." }],
        ["expo-sensors", { motionPermission: false }],
        "expo-notifications",
        "./healthPrivacy",
        ["expo-widgets", {
            enableAndroid: true,
            bundleIdentifier: identifier + ".ExpoWidgetsTarget",
            groupIdentifier: "group." + identifier,
            widgets: [{
                name: "FitnessDay",
                displayName: "Fitness-Tech",
                description: "Dzisiejsze serie, woda i kroki po włączeniu w aplikacji.",
                ios: { initialLayout: "./src/widgets.ios.tsx", supportedFamilies: ["systemSmall", "systemMedium"] },
                android: { initialLayout: "./src/widgets.android.tsx", minWidth: 146, minHeight: 132, resizeMode: "both" }
            }]
        }]
    ]
};
