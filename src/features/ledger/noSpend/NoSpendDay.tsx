import type { NoSpendOffer } from "./useNoSpendToday";

import "./NoSpendDay.scss";

/**
 * Under today's header in the entry list (S14): an unticked "[ ] nothing spent today"
 * (solid: you choose), settling into a dotted "✓ no-spend day" once confirmed.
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
      className="NoSpendDay NoSpendDay--ask"
      onClick={() => void offer.confirm()}
      disabled={offer.saving}
    >
      <span className="NoSpendDay__mark" aria-hidden="true">
        [ ]
      </span>
      <span className="NoSpendDay__label">nothing spent today</span>
    </button>
  );
};

export default NoSpendDay;
