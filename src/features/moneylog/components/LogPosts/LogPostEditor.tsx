import cx from "classnames";
import React, {
  ChangeEvent,
  Dispatch,
  forwardRef,
  SetStateAction,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import dayjs from "dayjs";
import MDEditor, { commands, type ExecuteState, TextAreaTextApi } from "@uiw/react-md-editor";
import Markdown from "@/components/Markdown";

import { useCurrentUser } from "@/contexts";
import { Currency } from "@/types/user";
import { CurrencyAmounts } from "@/types/ledger";
import { useLogPostQuery } from "@/hooks/useLogPostQuery";
import { track } from "@/utils/analytics";
import { ImageValidationError, useImageUpload } from "@/hooks/useImageUpload";
import { reportError } from "@/utils/reportError";
import { useToastContext } from "@/hooks/useToastContext";
import TutorialTooltip from "@/components/TutorialTooltip";
import { useTutorial } from "@/contexts/TutorialContext";
import { cityFromZone, getAutoPostTimezone, postZoneLabel } from "@/utils/timezone";
import { Place } from "@/utils/citySearch";

import Amount from "@/components/Amount";
import Button from "@/components/Button";
import DateStepper from "@/components/DateStepper";
import Field from "@/components/Field";
import Icon from "@/components/Icon";
import PlacePicker from "@/components/PlacePicker";
import RowButton from "@/components/RowButton";

import { CURRENCIES, LAST_CURRENCY_KEY, postStartCurrency } from "@/utils/currency";
import { AmountRow, amountRows, normaliseAmounts, sameRows } from "@/utils/postAmounts";
import { sumAmountsIn } from "@/utils/postCalculator";
import { parseAmount } from "@/utils/ledgerEntries";
import { appendPulled, mergeIntoRows } from "@/utils/pullLines";
import { useGetMyLedgers } from "@/hooks/useGetMyLedgers";
import PullSpendingModal, { PulledSpending } from "./PullSpendingModal";
import { clearPostDraft, readPostDraft, writePostDraft } from "@/utils/postDraft";
import { markdownColorMode, useTheme } from "@/utils/theme";
import { storage } from "@/platform";
import "./LogPostEditor.scss";

const LogPostEditor = forwardRef(
  (
    {
      type,
      postId = null,
      groupId,
      userId,
      isPinned,
      isCreateNewEntrySet,
      setCurrentlyEditingPostId,
      content = "",
      amounts = { JPY: 0 },
      primaryCurrency: savedPrimary,
      timezone = null,
      timezonePlace = null,
      date = Date.now(),
      pulledEntryIds = [],
      alreadyPulled,
    }: {
      type: "edit" | "new";
      postId?: string | null;
      groupId: string;
      userId: string;
      isCreateNewEntrySet: Dispatch<SetStateAction<boolean>>;
      setCurrentlyEditingPostId: Dispatch<SetStateAction<string | null>>;
      content?: string | null;
      /** Spending per currency, in row order (the first is the primary). */
      amounts?: CurrencyAmounts;
      /** The saved post's primary currency, which becomes the first row. */
      primaryCurrency?: Currency;
      date?: number;
      isPinned?: boolean;
      timezone?: string | null;
      timezonePlace?: string | null;
      /** Entries this post already pulled in. */
      pulledEntryIds?: string[];
      /** Entries pulled into any of the author's posts in this log. */
      alreadyPulled?: ReadonlySet<string>;
    },
    ref: React.ForwardedRef<HTMLDivElement>,
  ) => {
    const { user } = useCurrentUser();
    // The signed-in author, not `userId`: that's whichever member's tab is showing, and
    // can change for a render while this editor is still open.
    const authUid = user?.userId;

    const theme = useTheme();
    // A new post picks up where an unsent one was left: text, amounts and pulls together.
    const [draft] = useState(() => (type === "new" && authUid ? readPostDraft(authUid) : null));
    const [newEntryContent, newEntryContentSet] = useState<string | null>(() =>
      type === "new" ? (draft?.content ?? "") : content,
    );
    // What the post was opened with, to tell whether the amounts were touched.
    const [initialRows] = useState(() => amountRows(amounts, savedPrimary));
    const [rows, setRows] = useState<AmountRow<Currency>[]>(() => {
      if (draft?.rows) return draft.rows;
      const initial = initialRows;
      return initial.length > 0 ? initial : [{ currency: "JPY", amount: 0 }];
    });
    const [newEntryDate, newEntryDateSet] = useState<number>(date);
    const [pulledIds, setPulledIds] = useState<string[]>(draft?.pulledIds ?? pulledEntryIds);
    const [isPulling, setIsPulling] = useState(false);
    const { ledgers } = useGetMyLedgers();
    const hasLedgers = (ledgers?.length ?? 0) > 0;
    const pulledAnywhere = useMemo(
      () => new Set([...(alreadyPulled ?? []), ...pulledIds]),
      [alreadyPulled, pulledIds],
    );
    const [newTimezone, setNewTimezone] = useState<string | null>(
      timezone ?? user?.timezone ?? null,
    );
    const [newTimezonePlace, setNewTimezonePlace] = useState<string | null>(timezonePlace);
    const [showTimezone, setShowTimezone] = useState(!!timezone);
    const [isAutoTimezone, setIsAutoTimezone] = useState(false);
    const [pickingPlace, setPickingPlace] = useState(false);

    const fileInputRef = useRef<HTMLInputElement>(null);
    const editorApiRef = useRef<TextAreaTextApi | null>(null);

    const { uploadInlineImage, isUploading } = useImageUpload();
    const { showToast } = useToastContext();
    const { activeEditorTip, dismissTip, completeTutorial } = useTutorial();

    const { addNewLogPost, editLogPost } = useLogPostQuery();
    const isSaving = type === "new" ? addNewLogPost.isLoading : editLogPost.isLoading;

    const imageUploadCommand = useMemo(
      () => ({
        ...commands.image,
        execute: (_state: ExecuteState, api: TextAreaTextApi) => {
          editorApiRef.current = api;
          fileInputRef.current?.click();
        },
      }),
      [],
    );

    const handleInlineImageSelected = async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      e.target.value = "";

      const api = editorApiRef.current;
      if (!api) return;

      try {
        const url = await uploadInlineImage(file, groupId);
        api.replaceSelection(`![image](${url})`);
      } catch (err) {
        if (!(err instanceof ImageValidationError)) {
          reportError(err, { feature: "log_post", action: "upload_inline_image" });
        }
        showToast(err instanceof Error ? err.message : "Image upload failed. Please try again.");
      }
    };

    const rowCurrencies = rows.map((r) => r.currency);
    const primaryCurrency = rows[0].currency;

    const updateRow = (index: number, patch: Partial<AmountRow<Currency>>) =>
      setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));

    // What's typed in each amount box, as typed ("12." on the way to "12.5"); a row with
    // none shows its number. Anything that sets amounts itself (the calculator, a pull,
    // adding or removing a row) clears these.
    const [amountDrafts, setAmountDrafts] = useState<Record<number, string>>({});
    const amountText = (index: number) =>
      amountDrafts[index] ?? (rows[index].amount ? String(rows[index].amount) : "");
    const setRowsFromOutside: typeof setRows = (next) => {
      setAmountDrafts({});
      setRows(next);
    };

    const handleAmountChange = (index: number, raw: string) => {
      setAmountDrafts((prev) => ({ ...prev, [index]: raw }));
      const amount = parseAmount(raw);
      updateRow(index, { amount: Number.isNaN(amount) ? 0 : amount });
    };

    const handleSelectCurrency = (index: number) => (currency: Currency) => {
      // The first row is the one new posts start on next time.
      if (index === 0) storage.set(LAST_CURRENCY_KEY, currency);
      updateRow(index, { currency });
    };

    // The date and time boxes, back into the post's moment (on this device's clock).
    const setDateTime = (day: string, time: string) => {
      const next = dayjs(`${day}T${time}`);
      if (next.isValid()) newEntryDateSet(next.valueOf());
    };

    const unusedCurrency = CURRENCIES.find((c) => !rowCurrencies.includes(c));

    const handleAddRow = () => {
      if (unusedCurrency)
        setRowsFromOutside((prev) => [...prev, { currency: unusedCurrency, amount: 0 }]);
    };

    const handleRemoveRow = (index: number) =>
      setRowsFromOutside((prev) => prev.filter((_, i) => i !== index));

    const handlePulled = ({ markdown, totals, entryIds, ledgerCount }: PulledSpending) => {
      newEntryContentSet((prev) => appendPulled(prev ?? "", markdown));
      setRowsFromOutside((prev) => mergeIntoRows(prev, totals));
      setPulledIds((prev) => [...new Set([...prev, ...entryIds])]);
      track("pull_ledger_spending", { ledgers: ledgerCount, entries: entryIds.length });
    };

    const resetRows = () => setRowsFromOutside([{ currency: postStartCurrency(user), amount: 0 }]);

    const handleNewLogPost = async () => {
      if (!newEntryContent) {
        return;
      }

      try {
        await addNewLogPost.mutate({
          groupId,
          userId,
          logData: {
            amounts: normaliseAmounts(rows),
            currency: primaryCurrency,
            content: newEntryContent,
            postDate: newEntryDate,
            pulledEntryIds: pulledIds,
            timezone: newTimezone ?? undefined,
            timezonePlace: newTimezone ? newTimezonePlace : null,
          },
        });

        track("add_post", { travelling: !!newTimezone });

        clearPostDraft();
        completeTutorial();

        isCreateNewEntrySet(false);
        newEntryContentSet(null);
        resetRows();
        setPulledIds([]);
      } catch (err) {
        reportError(err, { feature: "log_post", action: "create_post" });
      }
    };

    const handleEditPost = async () => {
      if (!postId || !newEntryContent) {
        return;
      }

      try {
        await editLogPost.mutate({
          postId,
          logData: {
            // Untouched rows aren't written back, so a text-only edit can't change
            // the stored amounts (e.g. by rounding or reordering them).
            amounts: sameRows(rows, initialRows) ? undefined : normaliseAmounts(rows),
            currency: primaryCurrency,
            content: newEntryContent,
            postDate: newEntryDate,
            pulledEntryIds: pulledIds,
            // null clears a travelling zone back to the profile's.
            timezone: newTimezone,
            timezonePlace: newTimezone ? newTimezonePlace : null,
          },
        });

        isCreateNewEntrySet(false);
        setCurrentlyEditingPostId(null);
        newEntryContentSet(null);
        resetRows();
      } catch (err) {
        reportError(err, { feature: "log_post", action: "edit_post" });
      }
    };

    // The post's day where it's filed: its own zone, else the profile's, else this device's.
    const pickerDay = dayjs(newEntryDate)
      .tz(newTimezone ?? user?.timezone ?? dayjs.tz.guess())
      .format("YYYY-MM-DD");

    const handleClickCalculator = (index: number) => {
      if (!newEntryContent) return;
      const total = sumAmountsIn(newEntryContent, rows[index].currency, rowCurrencies);
      if (total === undefined) return;
      setAmountDrafts((prev) => {
        const { [index]: _, ...rest } = prev;
        return rest;
      });
      updateRow(index, { amount: total });
    };

    const handleEditorChange = (value?: string) => {
      newEntryContentSet(value ?? null);
    };

    const handlePickPlace = (place: Place) => {
      setNewTimezone(place.timezone);
      // Posts show the short city name ("Kyoto · GMT+9").
      setNewTimezonePlace(place.kind === "city" ? place.name : null);
      setShowTimezone(true);
      setIsAutoTimezone(false);
      setPickingPlace(false);
    };

    const handleClearPlace = () => {
      setNewTimezone(null);
      setNewTimezonePlace(null);
      setIsAutoTimezone(false);
      setPickingPlace(false);
    };

    useEffect(() => {
      if (!newTimezone) {
        setShowTimezone(false);
      }
    }, [newTimezone]);

    useEffect(() => {
      if (!timezone) {
        const detectedTimezone =
          type === "new" ? getAutoPostTimezone(user?.timezone, newEntryDate) : null;

        if (detectedTimezone) {
          setNewTimezone(detectedTimezone);
          setNewTimezonePlace(null);
          setShowTimezone(true);
          setIsAutoTimezone(true);
        } else {
          setShowTimezone(false);
          setNewTimezone(null);
        }
      }

      // New posts start on this device's last-used currency, else the user's default,
      // unless they're a restored draft's.
      if (type == "new" && !draft?.rows) {
        setRows([{ currency: postStartCurrency(user), amount: 0 }]);
      }
    }, []);

    useEffect(() => {
      if (type === "new" && newEntryContent !== null && authUid) {
        if (newEntryContent.trim() === "") {
          clearPostDraft();
        } else {
          writePostDraft(authUid, { content: newEntryContent, rows, pulledIds });
        }
      }
    }, [newEntryContent, rows, pulledIds, type, authUid]);

    return (
      <div
        className={cx("LogPostEditor LogPosts__posts__item LogPosts__posts__item--selected", {
          "LogPosts__posts__item--first": isPinned,
          "LogPostEditor--uploading": isUploading,
        })}
        ref={ref}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="LogPostEditor__file-input"
          onChange={handleInlineImageSelected}
        />
        {isPulling && ledgers && authUid && (
          <PullSpendingModal
            ledgers={ledgers}
            uid={authUid}
            authorDocId={user?.id}
            groupId={groupId}
            day={pickerDay}
            alreadyPulled={pulledAnywhere}
            onClose={() => setIsPulling(false)}
            onAdd={handlePulled}
          />
        )}
        <div className="LogPostEditor__head">
          <div className="LogPostEditor__headRow">
            {type === "new" && <strong className="LogPostEditor__title">new post</strong>}
            {/* A travelling post's zone sits in the top row, beside the place button. */}
            {!pickingPlace && showTimezone && newTimezone && (
              <span className="LogPostEditor__zone">
                <span
                  className="LogPostEditor__zoneLabel keep-case"
                  title={isAutoTimezone ? "auto-detected from this device" : undefined}
                >
                  {postZoneLabel(newTimezone, newTimezonePlace, newEntryDate)}
                  {isAutoTimezone && " (auto)"}
                </span>
                <RowButton
                  glyph
                  aria-label="Use my profile timezone"
                  title="Use my profile timezone"
                  onClick={handleClearPlace}
                >
                  ×
                </RowButton>
              </span>
            )}
            <div className="LogPostEditor__headActions">
              <span className="LogPostEditor__anchor">
                {activeEditorTip === "timezone" && (
                  <TutorialTooltip
                    text="Travelling? You can set a timezone specific to this post if it's different from the one set in your profile. If your device's timezone differs from your profile, it's set automatically"
                    onDismiss={dismissTip}
                    position="bottom"
                  />
                )}
                <button
                  type="button"
                  className="LogPostEditor__iconButton"
                  aria-label="Set where this post was written"
                  aria-expanded={pickingPlace}
                  aria-pressed={pickingPlace}
                  title="Set where this post was written"
                  onClick={() => setPickingPlace((v) => !v)}
                >
                  <Icon type={"location"} />
                </button>
              </span>
              {/* A new post folds back into its bar; an edit closes back to the post. */}
              <button
                type="button"
                className="LogPostEditor__iconButton LogPostEditor__close"
                aria-label="Close"
                title="Close"
                disabled={isSaving}
                onClick={
                  type === "new"
                    ? () => isCreateNewEntrySet(false)
                    : () => setCurrentlyEditingPostId(null)
                }
              >
                {type === "new" ? "[-]" : "×"}
              </button>
            </div>
          </div>
        </div>
        {pickingPlace && (
          <div className="LogPostEditor__place">
            <PlacePicker
              compact
              autoFocus
              label="Written in"
              placeholder="Type a city"
              timezone={newTimezone}
              place={newTimezone ? (newTimezonePlace ?? cityFromZone(newTimezone)) : null}
              onChange={handlePickPlace}
            />
            <RowButton onClick={() => setPickingPlace(false)}>Done</RowButton>
          </div>
        )}
        <div className="LogPostEditor__fields">
          <div className="LogPostEditor__cell LogPostEditor__cell--date">
            {activeEditorTip === "date" && (
              <TutorialTooltip
                text="You can set the backdate and time of this log or leave it at the current time as default"
                onDismiss={dismissTip}
                position="bottom"
              />
            )}
            <DateStepper
              label="date"
              value={dayjs(newEntryDate).format("YYYY-MM-DD")}
              onChange={(day) => setDateTime(day, dayjs(newEntryDate).format("HH:mm"))}
            />
          </div>
          <div className="LogPostEditor__cell LogPostEditor__cell--time">
            <Field
              label="time"
              type="time"
              value={dayjs(newEntryDate).format("HH:mm")}
              onChange={(e) => {
                // Cleared (or mid-edit in Safari): keep the last whole time.
                if (e.target.value)
                  setDateTime(dayjs(newEntryDate).format("YYYY-MM-DD"), e.target.value);
              }}
            />
          </div>
          <div className="LogPostEditor__cell LogPostEditor__cell--amounts">
            {activeEditorTip === "currency" && (
              <TutorialTooltip
                text="Enter your total amount spent in this entry here. You can adjust the currency, and add a row for each other currency you spent in. Hint: If you've consistently formatted expense amounts in your entry (like ¥1,200 or 1,200 JPY), the calculator icon may sum it up for you automatically!"
                onDismiss={dismissTip}
                position="bottom"
              />
            )}
            <span className="Field__label LogPostEditor__amountLabel" aria-hidden="true">
              amount
            </span>
            <div className="LogPostEditor__amountActions">
              {unusedCurrency && (
                <span>
                  <RowButton onClick={handleAddRow}>+ currency</RowButton>
                </span>
              )}
              {hasLedgers && (
                <span>
                  <RowButton
                    onClick={() => setIsPulling(true)}
                    title="copy your spending from your financial logs into this post"
                  >
                    pull from logs
                  </RowButton>
                </span>
              )}
            </div>
            <div className="LogPostEditor__amounts">
              {rows.map((row, i) => (
                <div className="LogPostEditor__amountRow" key={i}>
                  <Amount
                    // The cell's "amount" line labels them all; each says its currency.
                    label={<span className="sr-only">amount</span>}
                    className="LogPostEditor__amount"
                    aria-label={`amount in ${row.currency}`}
                    placeholder="0"
                    value={amountText(i)}
                    onChange={(raw) => handleAmountChange(i, raw)}
                    currency={row.currency}
                    currencies={CURRENCIES.filter(
                      (c) => c === row.currency || !rowCurrencies.includes(c),
                    )}
                    onCurrencyChange={handleSelectCurrency(i)}
                  />
                  <button
                    type="button"
                    className="LogPostEditor__iconButton"
                    aria-label={`add up the ${row.currency} amounts in this post`}
                    title={`add up the ${row.currency} amounts in this post`}
                    onClick={() => handleClickCalculator(i)}
                  >
                    <Icon type={"calculator"} />
                  </button>
                  {i === 0 && rows.length > 1 && (
                    <span className="LogPostEditor__removeSlot" aria-hidden="true" />
                  )}
                  {i > 0 && (
                    <button
                      type="button"
                      className="LogPostEditor__iconButton LogPostEditor__remove"
                      aria-label={`remove ${row.currency}`}
                      title={`remove ${row.currency}`}
                      onClick={() => handleRemoveRow(i)}
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="LogPosts__posts__item__body" style={{ position: "relative" }}>
          {activeEditorTip === "body" && (
            <TutorialTooltip
              text="Enter your first log here! Some people like to post short logs throughout their day, others like to do a long post at the end of the day. It's up to you!"
              onDismiss={dismissTip}
              position="center"
            />
          )}
          <div
            className="LogPosts__posts__item__content container"
            data-color-mode={markdownColorMode(theme)}
          >
            <div className="LogPosts__posts__item__content__editor">
              <MDEditor
                value={newEntryContent ?? ""}
                onChange={handleEditorChange}
                preview="edit"
                commands={[
                  commands.bold,
                  commands.italic,
                  commands.strikethrough,
                  commands.hr,
                  commands.title,
                  commands.divider,
                  commands.link,
                  commands.quote,
                  commands.code,
                  commands.codeBlock,
                  commands.comment,
                  imageUploadCommand,
                  commands.divider,
                  commands.unorderedListCommand,
                  commands.orderedListCommand,
                  commands.checkedListCommand,
                  commands.divider,
                  commands.help,
                ]}
              />
              <Markdown source={newEntryContent ?? ""} />
            </div>
          </div>
        </div>
        <div className="LogPostEditor__actions">
          {activeEditorTip === "submit" && (
            <TutorialTooltip
              text="Submit your first log entry!"
              onDismiss={dismissTip}
              position="top"
              pointAt=".Button"
            />
          )}
          <Button
            variant="primary"
            text="Submit"
            // An image still uploading lands in the text when it's done: wait for it.
            disabled={!newEntryContent || isUploading}
            loading={isSaving}
            onClick={type === "new" ? handleNewLogPost : handleEditPost}
          />
        </div>
      </div>
    );
  },
);

export default LogPostEditor;
