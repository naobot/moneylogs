import {
  createContext,
  KeyboardEvent,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import cx from "classnames";

import Icon, { IconType } from "./Icon";
import { LoadingDots } from "./LoadingDots";
import Popover from "./Popover";
import { Align, Placement } from "./popoverPosition";
import "./Menu.scss";

/** What a trigger spreads onto its button: the open state is on the button itself. */
export type MenuTriggerProps = {
  className: string;
  "aria-haspopup": "menu";
  "aria-expanded": boolean;
  "aria-controls": string;
  onClick: () => void;
};

type MenuContextValue = {
  /** Close the menu and hand focus back to the button that opened it. */
  close: () => void;
};

const MenuContext = createContext<MenuContextValue | null>(null);

type MenuProps = {
  /** The menu's name, read when it opens. */
  "aria-label": string;
  /** The button that opens it, given the props that make it a menu button. */
  trigger: (props: MenuTriggerProps, open: boolean) => ReactNode;
  /** Controlled open state, for a menu something else can close (a route change). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  placement?: Placement;
  align?: Align;
  /** A quiet list (the cheer presets): dotted rules, smaller words. */
  quiet?: boolean;
  className?: string;
  /** MenuItems. */
  children: ReactNode;
};

const items = (menu: HTMLElement | null) =>
  Array.from(menu?.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)") ?? []);

/**
 * A dropdown of a few actions or choices, opened from a button (2026-11 audit): the
 * caret menu, a friend's menu, the cheer presets. It floats on the page without dimming
 * it (paper, 2px frame, shadow-float); the button that opened it inverts while it's
 * open, since open is a state. Arrow keys move between rows; Escape closes it and puts
 * focus back on the button.
 */
export const Menu = ({
  "aria-label": ariaLabel,
  trigger,
  open: controlledOpen,
  onOpenChange,
  placement = "bottom",
  align = "start",
  quiet = false,
  className,
  children,
}: MenuProps) => {
  const id = useId();
  const [anchor, setAnchor] = useState<HTMLSpanElement | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [ownOpen, setOwnOpen] = useState(false);
  const open = controlledOpen ?? ownOpen;

  const setOpen = useCallback(
    (next: boolean) => {
      setOwnOpen(next);
      onOpenChange?.(next);
    },
    [onOpenChange],
  );

  const close = useCallback(() => {
    setOpen(false);
    anchor?.querySelector<HTMLElement>("[aria-haspopup=menu]")?.focus();
  }, [anchor, setOpen]);

  // Keyboard users land on the first row, as in any menu.
  useEffect(() => {
    if (open) items(menuRef.current)[0]?.focus();
  }, [open]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const rows = items(menuRef.current);
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const move = (to: number) => {
      e.preventDefault();
      rows[(to + rows.length) % rows.length]?.focus();
    };
    if (e.key === "ArrowDown") move(at + 1);
    else if (e.key === "ArrowUp") move(at < 0 ? -1 : at - 1);
    else if (e.key === "Home") move(0);
    else if (e.key === "End") move(-1);
    else if (e.key === "Escape") {
      // Only the menu closes: not a sheet it was opened from.
      e.stopPropagation();
      close();
    } else if (e.key === "Tab") setOpen(false);
  };

  return (
    <>
      <span ref={setAnchor} className="MenuAnchor">
        {trigger(
          {
            className: "MenuTrigger",
            "aria-haspopup": "menu",
            "aria-expanded": open,
            "aria-controls": id,
            onClick: () => setOpen(!open),
          },
          open,
        )}
      </span>
      <Popover
        anchor={anchor}
        open={open}
        onClose={() => setOpen(false)}
        placement={placement}
        align={align}
        className={cx("Menu", { "Menu--quiet": quiet }, className)}
      >
        <div ref={menuRef} id={id} role="menu" aria-label={ariaLabel} onKeyDown={onKeyDown}>
          <MenuContext.Provider value={{ close }}>{children}</MenuContext.Provider>
        </div>
      </Popover>
    </>
  );
};

type MenuItemProps = {
  onSelect: () => void;
  /** A row that changes something in place (the theme) leaves the menu open. */
  keepOpen?: boolean;
  /** Leads the row: `eye`, `sun`, `exit`. */
  icon?: IconType;
  disabled?: boolean;
  /** Working on it: disabled, with dots after the words. */
  busy?: boolean;
  "aria-label"?: string;
  className?: string;
  children: ReactNode;
};

/**
 * One row of a Menu: 44px on phones, split from the one above by a rule. Choosing it
 * closes the menu unless it's `keepOpen`. A destructive row opens a confirm sheet; it
 * never acts straight away.
 */
export const MenuItem = ({
  onSelect,
  keepOpen = false,
  icon,
  disabled = false,
  busy = false,
  "aria-label": ariaLabel,
  className,
  children,
}: MenuItemProps) => {
  const menu = useContext(MenuContext);
  return (
    <button
      type="button"
      role="menuitem"
      className={cx("Menu__item", className)}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      aria-label={ariaLabel}
      onClick={() => {
        if (!keepOpen) menu?.close();
        onSelect();
      }}
    >
      {icon && <Icon type={icon} />}
      {children}
      {busy && <LoadingDots label="" />}
    </button>
  );
};

export default Menu;
