import { IconType } from "@/components/Icon";
import {
  isColourTheme,
  nextToggleTheme,
  Theme,
  THEME_LABELS,
  useLastColourTheme,
  useTheme,
} from "@/utils/theme";

/** The icon for a theme: sun for Paper, moon for Night shift, star for any colour theme. */
export const themeIcon = (theme: Theme): IconType =>
  theme === "paper" ? "sun" : theme === "night" ? "moon" : "star";

/**
 * The theme toggle's cycle: Paper → ★ last colour theme → Night shift, the star only once
 * a colour theme has been picked in /me, and only when signed in. Shared by the nav's
 * ThemeToggle (wide screens) and the nav menu's theme item (phones).
 */
export const useThemeToggle = (isLoggedIn: boolean) => {
  const theme = useTheme();
  const lastColour = useLastColourTheme();
  const includeStar = isLoggedIn && isColourTheme(lastColour);
  const next = nextToggleTheme(theme, { includeStar, lastColour });
  const action = `Switch to ${THEME_LABELS[next]}`;
  // Where this theme sits in the cycle ("2/3"); none for a colour theme that isn't in it.
  const cycle = includeStar ? ["paper", "colour", "night"] : ["paper", "night"];
  const at = cycle.indexOf(isColourTheme(theme) ? "colour" : theme);
  const step = at < 0 ? null : `${at + 1}/${cycle.length}`;
  return { theme, next, action, step, label: `Theme: ${THEME_LABELS[theme]}. ${action}` };
};
