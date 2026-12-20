import { LoadingDots } from "@/components/LoadingDots";

import { noSpendDayLabel } from "./noSpendDays";
import type { NoSpendOffer } from "./useNoSpendMonth";

import "./NoSpendDay.scss";

/**
 * Under a day's header in the entry list (S14): an unticked "[ ] nothing spent today" (or
 * "on thu 26" for an earlier day this month; solid: you choose), settling into a dotted
 * "✓ no-spend day" once confirmed. While the server answers, the words type out a "…"
 * so the tap reads as taken, not ignored. Under a day whose only entries don't count (a
 * fixed cost, a cost someone else paid), "nothing else spent".
 */
export const NoSpendDay = ({ offer }: { offer: NoSpendOffer }) => {
  if (offer.status === "confirmed") {
    return (
      <p className="NoSpendDay NoSpendDay--confirmed">
        <span className="NoSpendDay__mark" aria-hidden="true">
          ✓
        </span>
        no-spend day
      </p>
    );
  }
  if (offer.status !== "ask") return null;
  return (
    <button
      type="button"
      className={`NoSpendDay NoSpendDay--ask${offer.saving ? " NoSpendDay--saving" : ""}`}
      onClick={() => void offer.confirm()}
      disabled={offer.saving}
      aria-busy={offer.saving}
    >
      <span className="NoSpendDay__mark" aria-hidden="true">
        [ ]
      </span>
      <span className="NoSpendDay__label">
        nothing {offer.besidesEntries ? "else " : ""}spent{" "}
        {offer.isToday ? "today" : `on ${noSpendDayLabel(offer.day)}`}
        {offer.saving && <LoadingDots label="saving" />}
      </span>
    </button>
  );
};

export default NoSpendDay;
