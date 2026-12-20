import cx from "classnames";
import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { LoadingDots } from "@/components/LoadingDots";

import dayjs from "@/utils/configuredDayjs";
import Button from "@/components/Button";
import Modal from "@/components/Modal";
import Check from "@/components/Check";
import Segmented from "@/components/Segmented";
import TextButton from "@/components/TextButton";
import { useCurrentUser } from "@/contexts";
import { useSnowSeason } from "@/components/useSnowSeason";
import { useDisplayPrefs } from "@/utils/displayPrefs";
import { useGetLedgerEntries } from "@/hooks/useGetLedgerEntries";
import { useLedgerRollups } from "@/hooks/useLedgerRollups";
import { useNoSpendDays } from "@/hooks/useNoSpendDays";
import { useToastContext } from "@/hooks/useToastContext";
import { canShareImages, downloadBlob, shareImage } from "@/platform";
import { Ledger } from "@/types/ledger";
import { Currency } from "@/types/user";
import { ShareCardName, ShareCardResult, track } from "@/utils/analytics";
import { initialAvatarGrid, normaliseAvatar } from "@/utils/avatar";
import { hourInTz } from "@/utils/ledger";
import { formatAmount } from "@/utils/ledgerEntries";
import { reportError } from "@/utils/reportError";
import { restingFace } from "@/features/ledger/buddy/buddyMood";
import { useBuddyMood } from "@/features/ledger/buddy/useBuddyMood";
import { monthName } from "@/features/ledger/buddy/monthReview";
import { ART } from "@/features/ledger/buddy/knickknacks/art";
import { useKnickKnackFinds } from "@/features/ledger/buddy/knickknacks/useUnseenFinds";

import { CardFormat, CardSpec, drawCard, encodeCard, MAX_CARD_PHOTOS } from "./renderCard";
import { isSantaHatDay } from "@/utils/santaHat";
import { SharePhoto, useSharePhotos } from "./sharePhotos";
import { useSublogShareEntries } from "./useSublogShareEntries";
import {
  BreakdownSlice,
  breakdownSlices,
  percentLabels,
  PieFigures,
  pickShareKnickKnack,
  ShareDayWord,
  shareDayOf,
  shareCurrency,
  shareLines,
  shareMonths,
} from "./shareLines";

import "./ShareCardModal.scss";

export type ShareCardKind = "daily" | "breakdown";

type ShareCardModalProps = {
  ledger: Pick<
    Ledger,
    "id" | "categories" | "monthlyBudget" | "defaultCurrency" | "memberUids" | "hasRollups"
  >;
  today: string;
  onClose: () => void;
} & ({ card: "daily" } | { card: "breakdown"; month: string });

/**
 * Make an image card to post elsewhere (stories, timelines): today's brags or a month's
 * spending by category. Percentages, never an amount unless asked for; only the sharer's own entries
 * in this log and its sublogs (what the parent counts as theirs). Render
 * it only while open, so each opening rolls a fresh knick-knack.
 */
export const ShareCardModal = (props: ShareCardModalProps) =>
  props.card === "daily" ? <DailyShare {...props} /> : <BreakdownShare {...props} />;

/** The sharer's ID (avatar, name, place) and a random kept knick-knack, with a re-roll. */
const useKeepsakes = (ledger: ShareCardModalProps["ledger"]) => {
  // The buddy as the log shows it right now (mood, sleep and all).
  const buddy = useBuddyMood(ledger);
  const { user } = useCurrentUser();
  const { data: finds, isLoading } = useKnickKnackFinds(user?.id);
  const [roll, setRoll] = useState(() => Math.random());
  const item = pickShareKnickKnack(finds, () => roll);
  const keptItems = new Set(finds.filter((f) => f.seenAt).map((f) => f.item)).size;
  return {
    isLoading: isLoading || !buddy.isSuccess,
    face: restingFace(buddy.state),
    avatar: normaliseAvatar(user?.avatar) ?? initialAvatarGrid(user?.displayName),
    name: user?.displayName ?? "",
    location: user?.displayLocation?.trim() || null,
    knickKnack: item ? { grid: ART[item] } : null,
    // A different item, if there is one to change to.
    reroll:
      keptItems > 1
        ? () => {
            let next = Math.random();
            while (pickShareKnickKnack(finds, () => next) === item) next = Math.random();
            setRoll(next);
          }
        : null,
  };
};

const DailyShare = ({
  ledger,
  today: calendarToday,
  onClose,
}: Omit<ShareCardModalProps, "card"> & { card: "daily" }) => {
  const { user } = useCurrentUser();
  // After midnight, until the buddy wakes, the card is still about the evening before;
  // in those hours either day can be picked.
  const [early] = useState(() => shareDayOf(calendarToday, hourInTz(user?.timezone)));
  const [dayWord, setDayWord] = useState<ShareDayWord>(early.word);
  const today = dayWord === "yesterday" ? early.day : calendarToday;
  // A fixed three months (hooks can't loop): this one and the two before.
  const months = useMemo(() => shareMonths(today), [today]);
  const [m0, m1, m2] = months;
  const q0 = useGetLedgerEntries({ ledgerId: ledger.id, month: m0 });
  const q1 = useGetLedgerEntries({ ledgerId: ledger.id, month: m1 });
  const q2 = useGetLedgerEntries({ ledgerId: ledger.id, month: m2 });
  const noSpend = useNoSpendDays();
  const keepsakes = useKeepsakes(ledger);
  const [showPie, setShowPie] = useState(true);
  const [showNames, setShowNames] = useState(true);
  // Percentages unless asked for: by default a card never shows an amount.
  const [figures, setFigures] = useState<PieFigures>("percent");
  const photos = useSharePhotos();

  const myUid = user?.userId ?? "";
  // My spending in this log's sublogs counts here too, under their linked lines.
  const sublogs = useSublogShareEntries({ ledger, months, myUid });
  const entries = useMemo(
    () => [...q0.entries, ...q1.entries, ...q2.entries, ...sublogs.entries],
    [q0.entries, q1.entries, q2.entries, sublogs.entries],
  );
  const mine = useMemo(() => entries.filter((e) => e.authorUid === myUid), [entries, myUid]);
  const currency = shareCurrency(mine, ledger.defaultCurrency);
  const categories = ledger.categories ?? [];
  const lines = shareLines({
    entries,
    myUid,
    today,
    currency,
    categories,
    totals: ledger.monthlyBudget,
    noSpendDays: noSpend.days,
    isSoleMember: (ledger.memberUids?.length ?? 0) <= 1,
    dayWord,
  });
  const todaySlices = breakdownSlices({
    entries,
    myUid,
    period: { day: today },
    currency,
    categories,
  });
  const pieShown = showPie && todaySlices.length > 0;
  const amountsShown = pieShown && figures === "amounts";
  const isLoading =
    q0.isLoading ||
    q1.isLoading ||
    q2.isLoading ||
    sublogs.isLoading ||
    !noSpend.isSuccess ||
    keepsakes.isLoading;
  const isError = q0.isError || q1.isError || q2.isError || sublogs.isError || noSpend.isError;

  const spec: CardSpec | null = lines.length
    ? {
        heading: dayWord,
        date: dayjs(today).format("ddd D MMM").toLowerCase(),
        face: keepsakes.face,
        lines: lines.map((l) => l.text),
        pieTitle: "where my money went",
        ...(pieShown ? pieOf(todaySlices, figures, currency) : { slices: [], total: null }),
        showNames,
        photos: photos.photos.map(({ id, width, height }) => ({ id, width, height })),
        avatar: keepsakes.avatar,
        name: keepsakes.name,
        location: keepsakes.location,
        knickKnack: keepsakes.knickKnack,
      }
    : null;

  return (
    <ShareCardFrame
      card="daily"
      title={`share ${dayWord}`}
      filename={`moneylogs-${today}.png`}
      spec={spec}
      isLoading={isLoading}
      isError={isError}
      photos={photos.photos}
      amounts={amountsShown}
      empty={
        dayWord === "yesterday"
          ? "Nothing to share from yesterday."
          : "Nothing to share yet. Log today's spending, or confirm a no-spend day, and your buddy will find something to cheer about."
      }
      onClose={onClose}
      picker={
        early.word === "yesterday" && (
          <Segmented
            aria-label="Which day"
            weight="sub"
            className="ShareCardModal__day"
            options={DAY_WORDS}
            value={dayWord}
            onChange={setDayWord}
          />
        )
      }
      reroll={keepsakes.reroll}
      options={
        <>
          {todaySlices.length > 0 && (
            <Check checked={showPie} onChange={setShowPie}>
              Show {dayWord}'s spending pie (no fixed costs)
            </Check>
          )}
          {/* Names and figures only mean anything with the pie: they tuck under it. */}
          {pieShown && (
            <div className="ShareCardModal__nested">
              <NamesOption checked={showNames} onChange={setShowNames} />
              <FiguresOption value={figures} onChange={setFigures} />
            </div>
          )}
          <PhotoPicker {...photos} />
        </>
      }
    />
  );
};

const BreakdownShare = ({
  ledger,
  today,
  month,
  onClose,
}: Omit<ShareCardModalProps, "card"> & { card: "breakdown"; month: string }) => {
  const { user } = useCurrentUser();
  const entriesQuery = useGetLedgerEntries({ ledgerId: ledger.id, month });
  // My part of the month's sublog roll-ups (frozen ones too), as the stats page counts it.
  const rollupsQuery = useLedgerRollups({ ledger, month });
  const { entries } = entriesQuery;
  const isLoading = entriesQuery.isLoading || rollupsQuery.isLoading;
  const isError = entriesQuery.isError || rollupsQuery.isError;
  const keepsakes = useKeepsakes(ledger);
  const [showNames, setShowNames] = useState(true);
  const [figures, setFigures] = useState<PieFigures>("percent");

  const myUid = user?.userId ?? "";
  const mine = useMemo(() => entries.filter((e) => e.authorUid === myUid), [entries, myUid]);
  const currency = shareCurrency(mine, ledger.defaultCurrency, rollupsQuery.rollups, myUid);
  const slices = breakdownSlices({
    entries,
    myUid,
    period: { month },
    currency,
    categories: ledger.categories ?? [],
    rollups: rollupsQuery.rollups,
  });
  const name = monthName(month);

  const spec: CardSpec | null = slices.length
    ? {
        heading: name,
        date: dayjs(`${month}-01`).format("MMM YYYY").toLowerCase(),
        face: keepsakes.face,
        lines: [],
        pieTitle: month === today.slice(0, 7) ? "where my money's going" : "where my money went",
        ...pieOf(slices, figures, currency),
        showNames,
        avatar: keepsakes.avatar,
        name: keepsakes.name,
        location: keepsakes.location,
        knickKnack: keepsakes.knickKnack,
      }
    : null;

  return (
    <ShareCardFrame
      card="breakdown"
      title={`share ${name}`}
      filename={`moneylogs-${month}.png`}
      spec={spec}
      isLoading={isLoading || keepsakes.isLoading}
      isError={isError}
      amounts={figures === "amounts"}
      empty={`Nothing of yours spent in ${name} yet.`}
      onClose={onClose}
      reroll={keepsakes.reroll}
      options={
        <>
          <NamesOption checked={showNames} onChange={setShowNames} />
          <FiguresOption value={figures} onChange={setFigures} />
        </>
      }
    />
  );
};

export const NamesOption = ({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) => (
  <Check checked={checked} onChange={onChange}>
    Show category names
  </Check>
);

const FIGURES: { id: PieFigures; label: string; ariaLabel: string }[] = [
  { id: "percent", label: "%", ariaLabel: "percentages" },
  { id: "amounts", label: "amounts", ariaLabel: "amounts" },
];

/** What the pie's key shows beside each category: percentages or amounts. */
export const FiguresOption = ({
  value,
  onChange,
}: {
  value: PieFigures;
  onChange: (figures: PieFigures) => void;
}) => (
  <Segmented
    aria-label="Pie shows"
    weight="sub"
    className="ShareCardModal__figures"
    options={FIGURES}
    value={value}
    onChange={onChange}
  />
);

/**
 * The pie as the card draws it: each slice with its percentage or amount, and with amounts
 * the total by the pie's title.
 */
const pieOf = (
  slices: ReadonlyArray<BreakdownSlice>,
  figures: PieFigures,
  currency: Currency,
): Pick<CardSpec, "slices" | "total"> => {
  const percents = percentLabels(slices.map((sl) => sl.share));
  return {
    slices: slices.map(({ id, name, share, amount }, i) => ({
      id,
      name,
      share,
      figure: figures === "amounts" ? formatAmount(amount, currency) : percents[i],
    })),
    total:
      figures === "amounts"
        ? formatAmount(
            slices.reduce((sum, sl) => sum + sl.amount, 0),
            currency,
          )
        : null,
  };
};

/**
 * Up to three photos from the device for the card: thumbnails, each with a remove button
 * in its corner, and after them a button that opens the photo picker until
 * the card is full.
 */
const PhotoPicker = ({
  photos,
  loading,
  isFull,
  add,
  remove,
}: ReturnType<typeof useSharePhotos>) => {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="ShareCardModal__photos">
      {photos.map((photo, i) => (
        <span key={photo.id} className="ShareCardModal__thumb">
          <img src={photo.thumb} alt={`photo ${i + 1}`} />
          <button
            type="button"
            className="ShareCardModal__removePhoto"
            aria-label={`remove photo ${i + 1}`}
            onClick={() => remove(photo.id)}
          >
            ×
          </button>
        </span>
      ))}
      {!isFull && (
        <button
          type="button"
          className="ShareCardModal__addPhoto"
          disabled={loading}
          aria-label={loading ? "adding a photo" : `add a photo (up to ${MAX_CARD_PHOTOS})`}
          onClick={() => input.current?.click()}
        >
          {loading ? <LoadingDots label="" /> : "[+] photo"}
        </button>
      )}
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          // Cleared, so picking the same photo again still counts as a change.
          e.target.value = "";
          void add(files);
        }}
      />
    </div>
  );
};

const NO_PHOTOS: ReadonlyArray<SharePhoto> = [];

/** A drawn card (its canvas, or that canvas as a PNG) and what it was drawn for. */
type Drawn<T> = { value: T; format: CardFormat; specKey: string };

/** The drawn card itself as the preview: no waiting for it to be encoded. */
const CardCanvas = ({
  canvas,
  label,
  redrawing,
}: {
  canvas: HTMLCanvasElement;
  label: string;
  /** An option changed and this card is out of date: dimmed, with dots over it. */
  redrawing: boolean;
}) => {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", label);
    host.current?.replaceChildren(canvas);
  }, [canvas, label]);
  return (
    <div className={cx("ShareCardModal__card", { "ShareCardModal__card--redrawing": redrawing })}>
      <div ref={host} className="ShareCardModal__canvas" />
      {redrawing && (
        <span className="ShareCardModal__redrawing">
          <LoadingDots label="redrawing" />
        </span>
      )}
    </div>
  );
};

const DAY_WORDS: { id: ShareDayWord; label: string }[] = [
  { id: "yesterday", label: "yesterday" },
  { id: "today", label: "today" },
];

const FORMATS: { id: CardFormat; label: string }[] = [
  { id: "story", label: "story" },
  { id: "square", label: "square" },
];

/**
 * The modal around a card: a live preview, story/square, the card's own options, and
 * SHARE (or SAVE IMAGE where the device has no share sheet for files).
 */
export const ShareCardFrame = ({
  card,
  title,
  label,
  onBack,
  filename,
  spec,
  isLoading,
  isError,
  empty,
  picker,
  options,
  reroll,
  photos = NO_PHOTOS,
  amounts = false,
  onClose,
}: {
  card: ShareCardName;
  title: string;
  /** What the card says, for screen readers (default: its lines). */
  label?: string;
  /** A ‹ back before the title, to the year in review where the card was picked. */
  onBack?: () => void;
  filename: string;
  spec: CardSpec | null;
  isLoading: boolean;
  isError: boolean;
  empty: string;
  /** Above everything, whatever the state: what the card is about (e.g. which day). */
  picker?: ReactNode;
  options: ReactNode;
  /** Swap the card's knick-knack for another (null when there's nothing to swap to). */
  reroll?: (() => void) | null;
  /** Photos drawn into the card (spec.photos describes the same ones, in order). */
  photos?: ReadonlyArray<SharePhoto>;
  /** The card shows amounts (the sharer turned them on). */
  amounts?: boolean;
  onClose: () => void;
}) => {
  const { showToast } = useToastContext();
  const [format, setFormat] = useState<CardFormat>("story");
  // What was drawn and then encoded, each for which shape and spec: both lag behind a
  // change, and the other shape's card mustn't stand in for it meanwhile.
  const [drawn, setDrawn] = useState<Drawn<HTMLCanvasElement> | null>(null);
  const [image, setImage] = useState<Drawn<Blob> | null>(null);
  const [renderFailed, setRenderFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const canShareFiles = useMemo(() => canShareImages(), []);

  // Winter snow behind the card while it's falling in the app (and switched on there).
  const snowSeason = useSnowSeason();
  const snow = useDisplayPrefs().snow === "on" && snowSeason;
  // A Santa hat on the photo from 1 to 26 December (read once a visit, like the snow).
  const santaHat = useMemo(() => isSantaHatDay(dayjs()), []);
  // Re-render only when what's on the card changes, not on every snapshot.
  const specKey =
    spec && !isLoading
      ? JSON.stringify({
          ...spec,
          ...(snow ? { snow } : {}),
          ...(santaHat ? { santaHat } : {}),
        })
      : null;
  // The pixels for spec.photos (which names the same photos by id, so the key follows them).
  const sources = useMemo(() => photos.map((p) => p.source), [photos]);
  useEffect(() => {
    if (!specKey) return;
    let cancelled = false;
    // The preview shows the canvas as soon as it's painted; the PNG that SHARE sends
    // follows, since encoding it takes seconds on a phone (worse with photos).
    drawCard(JSON.parse(specKey) as CardSpec, format, undefined, sources)
      .then((canvas) => {
        if (cancelled) return;
        setDrawn({ value: canvas, format, specKey });
        setRenderFailed(false);
        return encodeCard(canvas);
      })
      .then((blob) => {
        if (cancelled || !blob) return;
        setImage({ value: blob, format, specKey });
      })
      .catch((err) => {
        if (cancelled) return;
        reportError(err, { feature: "share_card", action: "render_card" });
        setRenderFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [specKey, format, sources]);

  // The current shape's card; after an option change the previous one stays up until
  // the redraw lands (milliseconds), but only a fully current image can be shared.
  const shapeCard = drawn?.format === format ? drawn : null;
  const current = image?.format === format && image.specKey === specKey ? image : null;

  const share = async () => {
    if (!current || pending) return;
    const blob = current.value;
    setPending(true);
    try {
      const shared = canShareFiles
        ? await shareImage({ blob, filename, title: "moneylogs" })
        : "unavailable";
      // No share sheet for files here (or it failed to open): save the image instead.
      if (shared === "unavailable") downloadBlob(blob, filename);
      const result: ShareCardResult = shared === "unavailable" ? "downloaded" : shared;
      track("share_card", { card, format, result, photos: photos.length, amounts });
      if (result === "shared") onClose();
    } catch (err) {
      reportError(err, { feature: "share_card", action: "share_card" });
      showToast("Couldn't share the card. Please try again.");
    } finally {
      setPending(false);
    }
  };

  const ready = !!spec && !isLoading && !isError;
  const shown = ready && shapeCard;

  return (
    <Modal
      isOpen
      onClose={pending ? undefined : onClose}
      disabled={pending}
      className="ShareCardModal"
    >
      <Modal.Header
        title={title}
        back={onBack && !pending ? { label: "your year", onClick: onBack } : undefined}
      />
      <Modal.Body className="ShareCardModal__body">
        {picker}
        {isError ? (
          <p className="error-message">Couldn't load your entries. Please try again.</p>
        ) : isLoading ? (
          <p>
            <LoadingDots />
          </p>
        ) : !spec ? (
          <p>{empty}</p>
        ) : (
          <>
            {/* Wide screens: the card on the left, what goes on it on the right. */}
            <div className="ShareCardModal__look">
              <Segmented
                aria-label="Image shape"
                options={FORMATS}
                value={format}
                onChange={setFormat}
              />
              <div className="ShareCardModal__stage">
                <div className={`ShareCardModal__preview ShareCardModal__preview--${format}`}>
                  {renderFailed ? (
                    <p className="error-message">Couldn't draw the card.</p>
                  ) : shown ? (
                    <CardCanvas
                      canvas={shapeCard.value}
                      label={`Share card: ${label ?? spec.lines.join(" ")}`}
                      redrawing={shapeCard.specKey !== specKey}
                    />
                  ) : (
                    <p>
                      <LoadingDots />
                    </p>
                  )}
                </div>
                {reroll && (
                  <TextButton className="ShareCardModal__reroll" onClick={reroll}>
                    re-roll knick-knack
                  </TextButton>
                )}
              </div>
            </div>
            <div className="ShareCardModal__choices">
              <div className="ShareCardModal__options">{options}</div>
              {photos.length > 0 && (
                <p className="ShareCardModal__note">
                  Photos are only drawn into the image, never uploaded to moneylogs.
                </p>
              )}
            </div>
          </>
        )}
      </Modal.Body>
      <Modal.Actions>
        <Modal.CancelButton />
        {ready && (
          <Button
            text={canShareFiles ? "share" : "save image"}
            variant="primary"
            disabled={renderFailed}
            // Also while the card's PNG is still being made: dots, not a dead button.
            loading={pending || (!current && !renderFailed)}
            onClick={() => void share()}
          />
        )}
      </Modal.Actions>
    </Modal>
  );
};

export default ShareCardModal;
