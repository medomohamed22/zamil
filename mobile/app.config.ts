import fs from "node:fs";
import path from "node:path";
import type { ExpoConfig } from "expo/config";

/** Firebase (push notifications): added later as google-services.json (never committed). */
const googleServices = path.join(__dirname, "google-services.json");
const hasFirebase = fs.existsSync(googleServices);

/** Test builds talk to a mock server on the same machine (scripts/mock-server.mjs). */
const apiBase = process.env.ZAMIL_API_BASE ?? "https://zamil-two.vercel.app";

const config: ExpoConfig = {
  name: "Zamil",
  slug: "zamil",
  scheme: "zamil",
  version: "1.5.0",
  orientation: "default",
  icon: "./assets/icon.png",
  userInterfaceStyle: "automatic",
  backgroundColor: "#000000",
  platforms: ["android"],
  android: {
    package: "app.zamil.android",
    versionCode: 11,
    predictiveBackGestureEnabled: true,
    softwareKeyboardLayoutMode: "resize",
    adaptiveIcon: {
      foregroundImage: "./assets/adaptive-foreground.png",
      backgroundImage: "./assets/adaptive-background.png",
      monochromeImage: "./assets/adaptive-monochrome.png",
      backgroundColor: "#000000",
    },
    ...(hasFirebase ? { googleServicesFile: "./google-services.json" } : {}),
    // Only what the app uses; each is asked for when first needed.
    permissions: [
      "android.permission.RECORD_AUDIO",
      "android.permission.CAMERA",
      "android.permission.POST_NOTIFICATIONS",
      "android.permission.USE_BIOMETRIC",
      "android.permission.VIBRATE",
      "android.permission.INTERNET",
    ],
    blockedPermissions: [
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
      "android.permission.READ_MEDIA_IMAGES",
      "android.permission.READ_MEDIA_VIDEO",
      "android.permission.READ_MEDIA_AUDIO",
      "android.permission.SYSTEM_ALERT_WINDOW",
    ],
    intentFilters: [
      // Shared chat links open in the app.
      {
        action: "VIEW",
        autoVerify: true,
        data: [{ scheme: "https", host: "zamil-two.vercel.app", pathPrefix: "/s/" }],
        category: ["BROWSABLE", "DEFAULT"],
      },
    ],
  },
  plugins: [
    "expo-router",
    [
      "expo-share-intent",
      { androidIntentFilters: ["text/*", "image/*", "*/*"], androidMultiIntentFilters: ["image/*", "*/*"], disableIOS: true },
    ],
    [
      "expo-quick-actions",
      {
        androidIcons: {
          compose: { foregroundImage: "./assets/shortcut-compose.png", backgroundColor: "#000000" },
          voice: { foregroundImage: "./assets/shortcut-voice.png", backgroundColor: "#000000" },
          image: { foregroundImage: "./assets/shortcut-image.png", backgroundColor: "#000000" },
        },
      },
    ],
    [
      "expo-splash-screen",
      {
        image: "./assets/splash-icon.png",
        imageWidth: 120,
        resizeMode: "contain",
        backgroundColor: "#ffffff",
        dark: { image: "./assets/splash-icon.png", backgroundColor: "#000000" },
      },
    ],
    "expo-font",
    "expo-secure-store",
    "expo-web-browser",
    "expo-localization",
    "expo-sqlite",
    [
      "expo-notifications",
      { icon: "./assets/notification-icon.png", color: "#000000", defaultChannel: "replies" },
    ],
    [
      "expo-image-picker",
      { cameraPermission: "Zamil uses the camera when you take a photo to send in a chat.", photosPermission: false },
    ],
    [
      "expo-media-library",
      { savePhotosPermission: "Zamil saves images you download to your gallery.", isAccessMediaLocationEnabled: false },
    ],
    ["expo-location", { locationWhenInUsePermission: "Zamil uses your location only when you tap Share my location." }],
    ["expo-local-authentication", { faceIDPermission: "Unlock Zamil with your face." }],
    [
      "expo-speech-recognition",
      {
        microphonePermission: "Zamil uses the microphone when you talk to it.",
        speechRecognitionPermission: "Zamil turns your voice into text.",
        androidSpeechServicePackages: ["com.google.android.googlequicksearchbox", "com.google.android.as", "com.google.android.tts", "com.samsung.android.bixby.agent"],
      },
    ],
    [
      "expo-build-properties",
      { android: { ...(apiBase.startsWith("http://") ? { usesCleartextTraffic: true } : {}), minSdkVersion: 26, targetSdkVersion: 36, compileSdkVersion: 37, enableProguardInReleaseBuilds: true, enableShrinkResourcesInReleaseBuilds: true } },
    ],
  ],
  extra: {
    apiBase,
  },
};

export default config;
