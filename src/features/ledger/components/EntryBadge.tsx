import { ReactNode } from "react";
import cx from "classnames";

import HelpTip, { HoverTipPanel } from "@/components/HelpTip";
import Icon from "@/components/Icon";
import { useHoverTip } from "@/hooks/useHoverTip";
import type { EntryBadgeKind } from "@/utils/ledgerEntries";

import "./EntryBadge.scss";

const BADGES: Record<
  EntryBadgeKind,
  { icon: ReactNode; name: string; question: string; help: string }
> = {
  oneOff: {
    icon: "1×",
    name: "one-off",
    question: "What's a one-off?",
    help: "A one-off still counts in your totals, but not in your budget or its alerts: for a truly exceptional buy that says nothing about your habits. Use it wisely.",
  },
  fixed: {
    icon: <Icon type="pin" size={12} />,
    name: "fixed cost",
    question: "What's a fixed cost?",
    help: "Fixed costs like rent and bills still count toward the budget, but the buddy won't fuss over them or judge the month's pace by them.",
  },
  scheduled: {
    icon: "↻",
    name: "scheduled",
    question: "What's a scheduled payment?",
    help: "Logged by a scheduled payment: a fixed cost that logs itself. Change or stop it in its category's scheduled payments.",
  },
};

/**
 * What sets an entry apart from everyday spending: a one-off, a fixed cost, or one a
 * scheduled payment logged. In the form, words and a "?" beside the date; in the list,
 * just its icon after the note, which explains itself on hover, focus or tap.
 */
export const EntryBadge = ({ kind, iconOnly }: { kind: EntryBadgeKind; iconOnly?: boolean }) => {
  const badge = BADGES[kind];
  const tip = useHoverTip();
  if (!iconOnly) {
    return (
      <span className={cx("EntryBadge", `EntryBadge--${kind}`)}>
        {badge.name}
        <HelpTip label={badge.question}>{badge.help}</HelpTip>
      </span>
    );
  }
  return (
    <>
      <button
        type="button"
        className={cx("EntryBadge", "EntryBadge--icon", `EntryBadge--${kind}`)}
        aria-label={badge.name}
        {...tip.triggerProps}
      >
        {badge.icon}
      </button>
      <HoverTipPanel tip={tip}>
        <strong>{badge.name}.</strong> {badge.help}
      </HoverTipPanel>
    </>
  );
};

export default EntryBadge;
