import { useMemo, useState } from "react";

import { useCurrentUser } from "@/contexts";
import { FACES } from "@/features/ledger/buddy/faces";
import { ART } from "@/features/ledger/buddy/knickknacks/art";
import { useKnickKnackFinds } from "@/features/ledger/buddy/knickknacks/useUnseenFinds";
import { FiguresOption, NamesOption, ShareCardFrame } from "@/features/share/ShareCardModal";
import { PieFigures, pickShareKnickKnack } from "@/features/share/shareLines";
import type { YearReview } from "@/types/yearReview";
import { initialAvatarGrid, normaliseAvatar } from "@/utils/avatar";

import { PIE_CARDS, YEAR_CARD_NAMES, YearCardKind, yearCardSpec } from "./yearCards";

type YearShareModalProps = {
  review: YearReview;
  card: YearCardKind;
  onBack: () => void;
  onClose: () => void;
};

/** The year's finds that have art, for the card's corner. */
const artItems = (review: YearReview) =>
  review.knickKnacks.items.filter((item): item is keyof typeof ART => item in ART);

/**
 * One of the year's cards in the usual share sheet: preview, story or square, the pie's
 * options where there's a pie, share or save. The corner's knick-knack is one of the
 * year's finds (re-rollable), else one the person keeps.
 */
export const YearShareModal = ({ review, card, onBack, onClose }: YearShareModalProps) => {
  const { user } = useCurrentUser();
  const { data: finds, isLoading } = useKnickKnackFinds(user?.id);
  const [showNames, setShowNames] = useState(true);
  const [figures, setFigures] = useState<PieFigures>("percent");
  const [roll, setRoll] = useState(() => Math.random());

  const items = useMemo(() => artItems(review), [review]);
  const item = items.length
    ? items[Math.floor(roll * items.length) % items.length]
    : pickShareKnickKnack(finds, () => roll);
  const pie = PIE_CARDS.has(card);

  const spec = yearCardSpec(
    card,
    review,
    {
      face: FACES.happy.resting[0],
      avatar: normaliseAvatar(user?.avatar) ?? initialAvatarGrid(user?.displayName),
      name: user?.displayName ?? "",
      location: user?.displayLocation?.trim() || null,
      knickKnack: item ? { grid: ART[item] } : null,
    },
    { showNames, figures },
  );
  const label = [spec.heading, ...spec.lines, ...(spec.extras?.notes ?? [])].join(". ");

  return (
    <ShareCardFrame
      card={`year_${card}`}
      title={`share: ${YEAR_CARD_NAMES[card]}`}
      label={label}
      filename={`moneylogs-${review.year}-${card}.png`}
      spec={spec}
      isLoading={!items.length && isLoading}
      isError={false}
      amounts={pie && figures === "amounts"}
      empty=""
      onBack={onBack}
      onClose={onClose}
      reroll={
        items.length > 1
          ? () => {
              let next = Math.random();
              while (items[Math.floor(next * items.length) % items.length] === item)
                next = Math.random();
              setRoll(next);
            }
          : null
      }
      options={
        pie ? (
          <>
            <NamesOption checked={showNames} onChange={setShowNames} />
            <FiguresOption value={figures} onChange={setFigures} />
          </>
        ) : null
      }
    />
  );
};

export default YearShareModal;
