const { withAndroidManifest, AndroidConfig } = require("expo/config-plugins");

module.exports = config => withAndroidManifest(config, result => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(result.modResults);
    const name = "pl.fitnesstech.device.PrivacyActivity";
    const item = name => [{ $: { "android:name": name } }];
    app.activity.push({
        $: { "android:name": name, "android:exported": "true" },
        "intent-filter": [{ action: item("androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE") }]
    });
    app["activity-alias"] ??= [];
    app["activity-alias"].push({
        $: {
            "android:name": "ViewPermissionUsageActivity",
            "android:targetActivity": name,
            "android:exported": "true",
            "android:permission": "android.permission.START_VIEW_PERMISSION_USAGE"
        },
        "intent-filter": [{
            action: item("android.intent.action.VIEW_PERMISSION_USAGE"),
            category: item("android.intent.category.HEALTH_PERMISSIONS")
        }]
    });
    return result;
});
