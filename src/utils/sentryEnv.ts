// Which Sentry environment this build reports as, and whether it reports at all. Keyed
// on VITE_FIREBASE_ENV, the same switch firebase-config uses: "development" (vp dev, the
// e2e walkthroughs, dev native builds) runs against the emulators, so its errors are
// emulator states (reset personas, reseeds) and would only bury production issues.
// "preview" (PR channels) still reports: those builds use the production backend.

export type SentryEnv = { environment: string; enabled: boolean };

export const sentryEnv = (firebaseEnv: string | undefined): SentryEnv => {
  const environment = firebaseEnv || "unknown";
  return { environment, enabled: environment !== "development" };
};
