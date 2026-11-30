import { useState } from "react";

import Menu, { MenuItem } from "@/components/Menu";
import ActionPair, { ActionPairButton } from "@/components/ActionPair";
import { useToastContext } from "@/hooks/useToastContext";

import { CHEERS } from "./cheers";
import { useSendNudge } from "./useSendNudge";

import "./Nudges.scss";

type NudgeActionsProps = {
  userDocId: string;
  /** The friend's auth uid (from useFriendships().uidOf); null hides the actions. */
  toUid: string | null;
  name: string;
  /** Called once a cheer has been picked (e.g. to close a surrounding menu). */
  onCheered?: () => void;
  /**
   * List the cheers in place rather than in a popover: for when the actions already sit
   * in one (a popover inside a popover would close the outer one on every tap).
   */
  inline?: boolean;
};

/**
 * Poke a friend (mash away: taps are sent together) or pick some words of encouragement
 * from the presets, as one joined pair (ActionPair). One tap sends; nothing to confirm.
 */
export const NudgeActions = ({
  userDocId,
  toUid,
  name,
  onCheered,
  inline = false,
}: NudgeActionsProps) => {
  const { poke, cheer, sent, canSend } = useSendNudge(userDocId, toUid);
  const { showToast } = useToastContext();
  const [cheersOpen, setCheersOpen] = useState(false);

  if (!canSend) return null;

  const cheerList = CHEERS.map((c) => (
    <MenuItem
      key={c.key}
      onSelect={() => {
        setCheersOpen(false);
        void cheer(c.key);
        showToast(`Sent to ${name}: “${c.text}”`, "success");
        onCheered?.();
      }}
    >
      {c.text}
    </MenuItem>
  ));

  return (
    <div className="NudgeActions">
      <ActionPair aria-label={`Nudge ${name}`}>
        <ActionPairButton onClick={poke} aria-label={`Poke ${name}`}>
          {sent > 0 ? `poked ×${sent}` : "poke"}
        </ActionPairButton>
        {inline ? (
          <ActionPairButton
            className="MenuTrigger"
            aria-haspopup="menu"
            aria-expanded={cheersOpen}
            onClick={() => setCheersOpen((open) => !open)}
          >
            cheer {cheersOpen ? "▴" : "▾"}
          </ActionPairButton>
        ) : (
          <Menu
            aria-label={`Cheer ${name} on`}
            quiet
            open={cheersOpen}
            onOpenChange={setCheersOpen}
            trigger={({ className, ...trigger }, open) => (
              <ActionPairButton className={className} {...trigger}>
                cheer {open ? "▴" : "▾"}
              </ActionPairButton>
            )}
          >
            {cheerList}
          </Menu>
        )}
      </ActionPair>
      {/* Already inside a menu (a popover in a popover would close the outer one on
          every tap): the cheers list in place. */}
      {inline && cheersOpen && (
        <div
          role="menu"
          aria-label={`Cheer ${name} on`}
          className="Menu Menu--quiet NudgeActions__cheers"
        >
          {cheerList}
        </div>
      )}
    </div>
  );
};

export default NudgeActions;
