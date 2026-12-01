import { storage } from "@/platform";

/**
 * Opening the app (`/`, signed in) goes back to where the user last was: the dashboard or
 * one of their logs. Kept per device and per account, so each account signing in on the
 * same device reopens its own page and never another's.
 */
export const lastPageKey = (uid: string) => `ML__last_page_${uid}`;
export const DASHBOARD_PATH = "/dashboard";

/**
 * The page worth reopening for `pathname`, or null when it isn't one. A log's stats
 * reopen the log itself; invites, settings and the rest aren't somewhere to start from.
 */
export const reopenablePath = (pathname: string): string | null => {
  if (/^\/dashboard\/?$/.test(pathname)) return DASHBOARD_PATH;
  const log = pathname.match(/^\/([gl])\/([^/]+)(?:\/stats)?\/?$/);
  if (!log) return null;
  // Stats only exist for financial logs; a social log's /stats isn't a route.
  if (log[1] === "g" && pathname.replace(/\/$/, "").endsWith("/stats")) return null;
  return `/${log[1]}/${log[2]}`;
};

export const rememberLastPage = (uid: string, pathname: string): void => {
  const path = reopenablePath(pathname);
  if (path) storage.set(lastPageKey(uid), path);
};

/** Where `/` sends this user: their last page on this device, or else the dashboard. */
export const startPage = (uid: string | undefined): string => {
  const stored = uid ? storage.get(lastPageKey(uid)) : null;
  return (stored && reopenablePath(stored)) ?? DASHBOARD_PATH;
};

/** A log that's gone or out of reach shouldn't be reopened every time the app starts. */
export const forgetLastPage = (uid: string, pathname: string): void => {
  const key = lastPageKey(uid);
  const stored = storage.get(key);
  if (stored && stored === reopenablePath(pathname)) storage.remove(key);
};
