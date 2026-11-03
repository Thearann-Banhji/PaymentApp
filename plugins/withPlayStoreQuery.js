const { withAndroidManifest } = require("expo/config-plugins");

/**
 * Lets the app see the Play Store package on Android 11+. expo-camera checks
 * for it before QR scanning and reports "MLKit is not available" without it.
 */
module.exports = function withPlayStoreQuery(config) {
  return withAndroidManifest(config, (config) => {
    const manifest = config.modResults.manifest;
    manifest.queries = manifest.queries ?? [{}];
    const queries = manifest.queries[0];
    queries.package = queries.package ?? [];
    const exists = queries.package.some(
      (entry) => entry.$["android:name"] === "com.android.vending",
    );
    if (!exists) queries.package.push({ $: { "android:name": "com.android.vending" } });
    return config;
  });
};
