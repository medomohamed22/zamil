import * as Crypto from "expo-crypto";
import * as WebBrowser from "expo-web-browser";
import { api } from "./api";
import { API_BASE, AUTH_RETURN } from "./config";
import { loginWithAccessToken, type Account } from "./session";

/**
 * Pi Sign-in: opens Pi's page in a Custom Tab. Pi sends the token to the
 * website's /signin/callback, which hands it back to the app (zamil://auth)
 * because the state starts with "app_". The app checks the state itself.
 */
export async function signInWithPi(): Promise<Account | "cancelled"> {
  const { piClientId } = await api<{ piClientId?: string }>("/api/app/config");
  if (!piClientId) throw new Error("not_configured");
  const state = `app_${Crypto.randomUUID().replace(/-/g, "")}`;
  const url = new URL("https://accounts.pinet.com/oauth/authorize");
  url.searchParams.set("response_type", "token");
  url.searchParams.set("client_id", piClientId);
  url.searchParams.set("redirect_uri", `${API_BASE}/signin/callback`);
  url.searchParams.set("scope", "username");
  url.searchParams.set("state", state);
  const result = await WebBrowser.openAuthSessionAsync(url.toString(), AUTH_RETURN, { showInRecents: false });
  if (result.type !== "success") return "cancelled";
  const hash = result.url.split("#")[1] ?? result.url.split("?")[1] ?? "";
  const params = new URLSearchParams(hash);
  if (params.get("state") !== state) throw new Error("state_mismatch");
  const error = params.get("error");
  if (error) return error === "access_denied" ? "cancelled" : Promise.reject(new Error(error));
  const token = params.get("access_token");
  if (!token) throw new Error("no_token");
  return loginWithAccessToken(token);
}
