// Identity of the fork's own build. Select it with EXPO_APP_LOCAL_CONFIG_PATH=./app.fork.cjs.
// It installs beside the official app and never receives the official app's updates.
module.exports = ({ baseConfig }) => {
    // Updates and push notifications need the fork's own Expo project; the default ID is the official one.
    const hasOwnExpoProject = Boolean(process.env.EAS_PROJECT_ID);
    // The bundled Firebase project belongs to the official app IDs, so the fork brings its own or has
    // no Android push notifications. Overrides are merged and cannot unset a key, hence the delete.
    const googleServicesFile = process.env.GOOGLE_SERVICES_JSON || undefined;
    if (!googleServicesFile) delete baseConfig.expo.android.googleServicesFile;

    return {
        name: 'Happier Lite',
        // Expo refuses updates unless this matches the slug of the project behind EAS_PROJECT_ID.
        slug: process.env.EXPO_APP_SLUG || 'happier-lite',
        scheme: 'happier-lite',
        icon: './sources/assets/images/fork/icon.png',
        ...(hasOwnExpoProject ? {} : { updates: { enabled: false, checkAutomatically: 'NEVER' } }),
        android: {
            package: 'dev.happierlite.app',
            versionCode: Number(process.env.GITHUB_RUN_NUMBER) || 1,
            googleServicesFile,
            adaptiveIcon: { backgroundImage: './sources/assets/images/fork/icon-adaptive-background.png' },
            // Verified https links belong to the official app.
            intentFilters: [],
        },
    };
};
