import { storage } from "@/platform";

/**
 * Opening the app (`/`, signed in) goes back to where the user last was: the dashboard or
 * one of their logs. Kept per device, with the uid, so someone else signing in on the same
 * device starts on their own dashboard.
 */
export const LAST_PAGE_KEY = "ML__last_page";
export const DASHBOARD_PATH = "/dashboard";

type Stored = { uid: string; path: string };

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
  if (path) storage.setJSON(LAST_PAGE_KEY, { uid, path } satisfies Stored);
};

/** Where `/` sends this user: their last page on this device, or else the dashboard. */
export const startPage = (uid: string | undefined): string => {
  const stored = storage.getJSON<Partial<Stored>>(LAST_PAGE_KEY);
  if (!uid || stored?.uid !== uid || typeof stored.path !== "string") return DASHBOARD_PATH;
  return reopenablePath(stored.path) ?? DASHBOARD_PATH;
};

/** A log that's gone or out of reach shouldn't be reopened every time the app starts. */
export const forgetLastPage = (pathname: string): void => {
  const stored = storage.getJSON<Partial<Stored>>(LAST_PAGE_KEY);
  if (stored?.path && stored.path === reopenablePath(pathname)) storage.remove(LAST_PAGE_KEY);
};
