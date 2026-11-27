/**
 * Firebase setup: app, App Check, AI Logic. Every config value is read on its own: aliasing `import.meta.env` makes
 * Vite inline every VITE_ variable, including the App Check debug token, into production bundles.
 */
import { getAI, GoogleAIBackend, type AI } from "firebase/ai";
import { initializeApp, type FirebaseApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { getAuth, signInAnonymously } from "firebase/auth";

export class ConfigError extends Error {
  override name = "ConfigError";
}

export interface FirebaseHandles {
  app: FirebaseApp;
  ai: AI;
  appCheckDebug: boolean;
}

let handles: FirebaseHandles | undefined;

export function initFirebase(): FirebaseHandles {
  if (handles) return handles;
  const config = {
    apiKey: import.meta.env.VITE_FB_API_KEY as string | undefined,
    authDomain: import.meta.env.VITE_FB_AUTH_DOMAIN as string | undefined,
    projectId: import.meta.env.VITE_FB_PROJECT_ID as string | undefined,
    appId: import.meta.env.VITE_FB_APP_ID as string | undefined,
  };
  const missing = Object.entries(config).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length > 0) throw new ConfigError(`Missing Firebase config: ${missing.join(", ")} (see .env.example)`);

  // Debug mode follows the dev server, never the hostname. Vite replaces import.meta.env.DEV with false in
  // production builds, so this branch and the token are removed from the bundle.
  const appCheckDebug = import.meta.env.DEV;
  if (import.meta.env.DEV) {
    (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN =
      import.meta.env.VITE_APPCHECK_DEBUG_TOKEN || true;
  }
  const siteKey = import.meta.env.VITE_RECAPTCHA_ENTERPRISE_KEY as string | undefined;
  if (!appCheckDebug && !siteKey) throw new ConfigError("Missing VITE_RECAPTCHA_ENTERPRISE_KEY (App Check)");

  const app = initializeApp(config);
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(siteKey || "unused-in-dev"),
    isTokenAutoRefreshEnabled: true,
  });
  // Auth must exist before getAI: the AI SDK looks for it once, when the instance is created, and only then sends
  // the signed-in user's token with each Gemini call. Created later, it is never attached, and AI Logic's
  // "authenticated users only" setting would refuse every call.
  getAuth(app);
  // Limited-use tokens make each App Check token single-use, which blunts replay of a captured token.
  const ai = getAI(app, { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens: true });
  handles = { app, ai, appCheckDebug };
  return handles;
}

/**
 * Anonymous sign-in, so the hosted app needs no account (the judge path). Each Gemini call then carries the
 * signed-in user's token, so AI Logic can be set to refuse calls from anything that isn't this app's signed-in
 * visitor, on top of App Check. Nothing in Subrosa is keyed to the user and no note data is stored server-side.
 * It never blocks: if sign-in fails, it reports why and the app carries on.
 */
export async function signInAnonymouslyIfPossible(app: FirebaseApp, timeoutMs = 5000): Promise<{ uid?: string; error?: string }> {
  try {
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`no answer in ${timeoutMs} ms`)), timeoutMs));
    const cred = await Promise.race([signInAnonymously(getAuth(app)), timeout]);
    return { uid: cred.user.uid };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
