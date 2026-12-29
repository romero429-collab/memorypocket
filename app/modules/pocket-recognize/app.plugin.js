const {
  AndroidConfig,
  createRunOncePlugin,
  withAndroidManifest,
  withInfoPlist,
} = require("expo/config-plugins");

const SPEECH = "MemoryPocket reads a recording on this device so you can check the words before saving.";
const CALENDAR_NOTE = "android.speech.RecognitionService";

function withPocketRecognize(config) {
  config = withInfoPlist(config, (mod) => {
    mod.modResults.NSSpeechRecognitionUsageDescription =
      mod.modResults.NSSpeechRecognitionUsageDescription || SPEECH;
    return mod;
  });
  config = AndroidConfig.Permissions.withPermissions(config, [
    "android.permission.RECORD_AUDIO",
  ]);
  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    manifest.queries = manifest.queries || [];
    const hasService = manifest.queries.some((query) =>
      (query.intent || []).some(
        (intent) => intent.action?.[0]?.$?.["android:name"] === CALENDAR_NOTE,
      ),
    );
    if (!hasService) {
      manifest.queries.push({
        intent: [{ action: [{ $: { "android:name": CALENDAR_NOTE } }] }],
      });
    }
    return mod;
  });
  return config;
}

module.exports = createRunOncePlugin(withPocketRecognize, "pocket-recognize", "0.3.0");
