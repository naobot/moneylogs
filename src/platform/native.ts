import { Capacitor } from "@capacitor/core";

export type NativePlatform = "ios" | "android";

/** True inside the Capacitor shell (iOS or Android app), false in any browser. */
export const isNative = (): boolean => Capacitor.isNativePlatform();

/** Which app this is, or null on the web. */
export const nativePlatform = (): NativePlatform | null => {
  if (!isNative()) return null;
  const platform = Capacitor.getPlatform();
  return platform === "ios" || platform === "android" ? platform : null;
};

/**
 * Whether text boxes keep the web view's spell-check. Off in the Android app: tapping
 * an underlined word opens Android's suggestions popup, and the next key press closes
 * it and the keyboard with it instead of typing. The keyboard still autocorrects.
 */
export const fieldSpellCheck = (): boolean => nativePlatform() !== "android";
