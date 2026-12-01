import { ReactNode, useId } from "react";
import { useDisclosure } from "@/hooks/useDisclosure";
import "./Disclosure.scss";

type DisclosureProps = {
  /** What's folded away (lowercase copy): "breakdown", "scheduled payments". */
  title: ReactNode;
  /** A muted count or note at the right: "3", "4 categories". */
  note?: ReactNode;
  /**
   * An action at the right, beside the toggle rather than in it (a button can't hold a
   * button): the knick-knack drawer's "8/32 see all ›".
   */
  aside?: ReactNode;
  /** Remembers the open state on this device under this id. */
  id?: string;
  /** Open until the person folds it (a wide screen may start the breakdown open). */
  defaultOpen?: boolean;
  /** Controlled: the open state and its toggle, from the consumer's own useDisclosure. */
  open?: boolean;
  onToggle?: () => void;
  children: ReactNode;
  className?: string;
};

/**
 * A secondary block that starts folded (2026-11 audit: quiet by default, more on
 * request). `[+] title` opens it; opened, it reads `[-] title` and its content hangs off
 * a dotted rule. Unframed: it's a way into more, not a box of its own.
 */
const Disclosure = ({
  title,
  note,
  aside,
  id,
  defaultOpen = false,
  open: controlledOpen,
  onToggle,
  children,
  className,
}: DisclosureProps) => {
  const [ownOpen, ownToggle] = useDisclosure(id, defaultOpen);
  const open = controlledOpen ?? ownOpen;
  const toggle = onToggle ?? ownToggle;
  const contentId = useId();
  const toggleButton = (
    <button
      type="button"
      className="Disclosure__toggle"
      aria-expanded={open}
      aria-controls={contentId}
      onClick={toggle}
    >
      <span className="Disclosure__title">
        <span className="Disclosure__mark" aria-hidden="true">
          {open ? "[-]" : "[+]"}
        </span>{" "}
        {title}
      </span>
      {note !== undefined && note !== null && <span className="Disclosure__note">{note}</span>}
    </button>
  );
  return (
    <div className={["Disclosure", className].filter(Boolean).join(" ")}>
      {aside ? (
        <div className="Disclosure__header">
          {toggleButton}
          <div className="Disclosure__aside">{aside}</div>
        </div>
      ) : (
        toggleButton
      )}
      <div id={contentId} className="Disclosure__content" hidden={!open}>
        {open && children}
      </div>
    </div>
  );
};

export default Disclosure;
