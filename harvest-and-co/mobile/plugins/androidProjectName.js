const { withSettingsGradle } = require('expo/config-plugins');

/** Gradle refuses a project name that ends with a dot, as "Harvest & Co." does. The name on the phone is not changed. */
module.exports = (config) => withSettingsGradle(config, (c) => {
  c.modResults.contents = c.modResults.contents.replace(/^rootProject\.name\s*=.*$/m, "rootProject.name = 'HarvestAndCo'");
  if (!c.modResults.contents.includes("'HarvestAndCo'")) throw new Error('rootProject.name was not found in settings.gradle');
  return c;
});
