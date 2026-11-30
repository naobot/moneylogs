import { useState } from "react";
import { Link, useLocation } from "react-router-dom";

import Button from "@/components/Button";
import Menu, { MenuItem } from "@/components/Menu";
import Modal from "@/components/Modal";
import { SettingRow, SizeRows, ThemeRow } from "@/features/account/DisplaySection";
import { useSignOut } from "@/features/auth/hooks/useSignOut";
import { track } from "@/utils/analytics";
import { setTheme, THEME_LABELS } from "@/utils/theme";
import { themeIcon, useThemeToggle } from "./useThemeToggle";

/**
 * Display settings that matter from any screen: theme, text size, UI size and entry text.
 * The rest (colour theme, charts, dates) stays in /me Display, linked at the bottom.
 */
export const QuickDisplay = ({
  isOpen,
  onClose,
  isLoggedIn,
}: {
  isOpen: boolean;
  onClose: () => void;
  isLoggedIn: boolean;
}) => (
  <Modal isOpen={isOpen} onClose={onClose} className="QuickDisplay">
    <Modal.Header title="display" showCloseButton />
    <Modal.Body>
      <SettingRow label="theme">
        <ThemeRow short />
      </SettingRow>
      <h3 className="QuickDisplay__group">sizes</h3>
      <SizeRows from="nav" weight="primary" />
    </Modal.Body>
    <p className="QuickDisplay__hint">
      Saved on this device only.
      {isLoggedIn && (
        <>
          {" "}
          <Link to="/me#display" onClick={onClose}>
            all display settings ›
          </Link>
        </>
      )}
    </p>
  </Modal>
);

/**
 * The nav's dropdown (a caret), far right: display settings (the eye) for everyone, the
 * theme toggle on phones (wide screens keep it in the nav, beside the caret), and sign out
 * when signed in. Display opens QuickDisplay over whatever page you're on.
 */
export const NavMenu = ({ isLoggedIn }: { isLoggedIn: boolean }) => {
  const { pathname } = useLocation();
  const { signOut, isPending: signOutPending } = useSignOut();
  const [open, setOpen] = useState(false);
  // Any navigation closes it, back and forward included: reset during render when the
  // path changes (no effect, so it never paints open on the new page). Remembering the
  // path it was opened on instead would reopen it on returning there.
  const [path, setPath] = useState(pathname);
  if (path !== pathname) {
    setPath(pathname);
    setOpen(false);
  }
  const [displayOpen, setDisplayOpen] = useState(false);
  const themeToggle = useThemeToggle(isLoggedIn);

  const openDisplay = () => {
    setDisplayOpen(true);
    track("quick_display", { signed_in: isLoggedIn });
  };

  return (
    <>
      <Menu
        aria-label="Menu"
        open={open}
        onOpenChange={setOpen}
        align="end"
        className="NavMenu__panel"
        trigger={({ className, ...trigger }) => (
          <span className="NavMenu">
            <Button
              variant="icon"
              className={`NavMenu__trigger ${className}`}
              title="Menu"
              aria-label={
                isLoggedIn ? "Menu: display, theme and sign out" : "Menu: display and theme"
              }
              icon="caret"
              {...trigger}
            />
          </span>
        )}
      >
        <MenuItem icon="eye" onSelect={openDisplay}>
          display
          <span className="NavMenu__aside" aria-hidden="true">
            ›
          </span>
        </MenuItem>
        {/* Phones only (see App.scss): it stays open, so the next tap cycles on. */}
        <MenuItem
          icon={themeIcon(themeToggle.theme)}
          className="NavMenu__item--theme"
          aria-label={themeToggle.label}
          keepOpen
          onSelect={() => setTheme(themeToggle.next)}
        >
          {`theme · ${THEME_LABELS[themeToggle.theme].toLowerCase()}`}
          {themeToggle.step && (
            <span className="NavMenu__aside NavMenu__step" aria-hidden="true">
              {themeToggle.step}
            </span>
          )}
        </MenuItem>
        {isLoggedIn && (
          // Stays open while it works, so the dots show it hasn't stuck.
          <MenuItem icon="exit" busy={signOutPending} keepOpen onSelect={signOut}>
            sign out
          </MenuItem>
        )}
      </Menu>
      <QuickDisplay
        isOpen={displayOpen}
        onClose={() => setDisplayOpen(false)}
        isLoggedIn={isLoggedIn}
      />
    </>
  );
};

export default NavMenu;
