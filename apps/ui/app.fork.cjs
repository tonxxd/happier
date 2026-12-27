// Identity of the fork's own build. Select it with EXPO_APP_LOCAL_CONFIG_PATH=./app.fork.cjs.
// It installs beside the official app and never receives the official app's updates.
module.exports = ({ baseConfig }) => {
    // The bundled Firebase project belongs to the official app IDs, so this build has no Android
    // push notifications. Overrides are merged and cannot unset a key, hence the delete.
    delete baseConfig.expo.android.googleServicesFile;

    return {
        name: 'Happier Lite',
        scheme: 'happier-lite',
        updates: { enabled: false, checkAutomatically: 'NEVER' },
        android: {
            package: 'dev.happierlite.app',
            versionCode: Number(process.env.GITHUB_RUN_NUMBER) || 1,
            // Verified https links belong to the official app.
            intentFilters: [],
        },
    };
};
