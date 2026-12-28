// Adds automatic updates to app.json once expo-project.json holds the project's id from expo.dev.
// An installed app takes only updates with its own runtimeVersion. Raise that number in app.json, and give people
// a new APK, whenever something native changes: a new native package, a permission, the Expo version.
const { projectId } = require('./expo-project.json');

module.exports = ({ config }) => (projectId ? {
  ...config,
  updates: { url: `https://u.expo.dev/${projectId}`, requestHeaders: { 'expo-channel-name': 'production' }, checkAutomatically: 'ON_LOAD', fallbackToCacheTimeout: 0 },
  extra: { ...config.extra, eas: { projectId } },
} : config);
