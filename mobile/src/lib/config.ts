import Constants from "expo-constants";

/** The Zamil server (same API as the website). */
export const API_BASE: string = (Constants.expoConfig?.extra?.apiBase as string | undefined) ?? "https://zamil-two.vercel.app";

export const APP_VERSION: string = Constants.expoConfig?.version ?? "1.0.0";

/** Where the website's Pi Sign-in page sends the token back to the app. */
export const AUTH_RETURN = "zamil://auth";
