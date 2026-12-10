/** An in-app path only: "/l/abc", never "//host", a full URL or a backslash trick. */
export const inAppPath = (path: unknown): string | null =>
  typeof path === "string" && /^\/(?!\/)[^\s\\]*$/.test(path) ? path : null;
