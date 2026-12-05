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
import { cityFromZone, postZoneLabel, postZoneToSave } from "@/utils/timezone";
import { Place } from "@/utils/citySearch";

import Amount from "@/components/Amount";
import Button from "@/components/Button";
import Icon from "@/components/Icon";
import PickerText from "@/components/PickerText";
import PlacePicker from "@/components/PlacePicker";
import RowButton from "@/components/RowButton";
import TipButton from "@/components/TipButton";

import { CURRENCIES, LAST_CURRENCY_KEY, postStartCurrency } from "@/utils/currency";
import { AmountRow, amountRows, normaliseAmounts, sameRows } from "@/utils/postAmounts";
import { sumAllAmountsIn } from "@/utils/postCalculator";
import { parseAmount } from "@/utils/ledgerEntries";
import { appendPulled, mergeIntoRows } from "@/utils/pullLines";
import { useGetMyLedgers } from "@/hooks/useGetMyLedgers";
import PullSpendingModal, { PulledSpending } from "./PullSpendingModal";
import { imageParagraph } from "./imageParagraph";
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
    // The signed-in author, never the open tab's member: a tab opened from the member row
    // or a post link is a public profile with no auth id.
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
    const profileTimezone = user?.timezone ?? null;
    // The zone the form shows: the post's own, else a new post starts on this device's
    // and an edit shows the profile's it has been following.
    const [newTimezone, setNewTimezone] = useState<string>(
      () => timezone ?? (type === "new" ? dayjs.tz.guess() : (profileTimezone ?? dayjs.tz.guess())),
    );
    const [newTimezonePlace, setNewTimezonePlace] = useState<string | null>(timezonePlace);
    // What the post stores: nothing when that's just the profile's zone.
    const zoneToSave = postZoneToSave(
      newTimezone,
      newTimezonePlace,
      profileTimezone,
      newEntryDate,
      timezone,
    );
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
        // Read the text now, not when the upload began: typing may have gone on meanwhile.
        const { value, selectionStart, selectionEnd } = api.textArea;
        api.replaceSelection(
          imageParagraph(
            `![image](${url})`,
            value.slice(0, selectionStart),
            value.slice(selectionEnd),
          ),
        );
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
      if (!newEntryContent || !authUid) {
        return;
      }

      try {
        await addNewLogPost.mutate({
          groupId,
          userId: authUid,
          logData: {
            amounts: normaliseAmounts(rows),
            currency: primaryCurrency,
            content: newEntryContent,
            postDate: newEntryDate,
            pulledEntryIds: pulledIds,
            timezone: zoneToSave ?? undefined,
            timezonePlace: zoneToSave ? newTimezonePlace : null,
          },
        });

        track("add_post", { travelling: !!zoneToSave && zoneToSave !== profileTimezone });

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
            timezone: zoneToSave,
            timezonePlace: zoneToSave ? newTimezonePlace : null,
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
    const pickerDay = dayjs(newEntryDate).tz(newTimezone).format("YYYY-MM-DD");

    // Every currency at once: each row gets its total from the text, and a currency the
    // text names unmistakably gets a row of its own.
    const handleClickCalculator = () => {
      if (!newEntryContent) return;
      const next = sumAllAmountsIn(newEntryContent, rows);
      if (!sameRows(next, rows)) setRowsFromOutside(next);
    };

    const handleEditorChange = (value?: string) => {
      newEntryContentSet(value ?? null);
    };

    const handlePickPlace = (place: Place) => {
      setNewTimezone(place.timezone);
      // Posts show the short city name ("Kyoto · GMT+9").
      setNewTimezonePlace(place.kind === "city" ? place.name : null);
      setPickingPlace(false);
    };

    useEffect(() => {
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

    // The amounts' tools, as icons that explain themselves: add up the text, add a
    // currency, pull from your financial logs. They share the "amount" label's line at
    // every width (PR #336 review).
    const amountActions = (
      <div className="LogPostEditor__amountActions">
        <TipButton
          className="LogPostEditor__iconButton"
          label="add up the amounts in this post"
          tip="Add up the amounts written in this post (like ¥1,200 or 1,200 JPY), for every currency at once."
          onClick={handleClickCalculator}
        >
          <Icon type="calculator" size={30} />
        </TipButton>
        {unusedCurrency && (
          <TipButton
            className="LogPostEditor__iconButton"
            label="add a currency"
            tip="Add a row for another currency you spent in."
            onClick={handleAddRow}
          >
            <Icon type="currency" size={30} />
          </TipButton>
        )}
        {hasLedgers && (
          <TipButton
            className="LogPostEditor__iconButton"
            label="pull from your financial logs"
            tip="Copy your spending from your financial logs into this post."
            onClick={() => setIsPulling(true)}
          >
            <Icon type="pull" size={30} />
          </TipButton>
        )}
      </div>
    );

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
          {/* When: the date and time as text; a tap opens the phone's own picker. */}
          <span className="LogPostEditor__anchor LogPostEditor__when">
            {activeEditorTip === "date" && (
              <TutorialTooltip
                text="You can set the backdate and time of this log or leave it at the current time as default"
                onDismiss={dismissTip}
                position="bottom"
              />
            )}
            <PickerText
              type="date"
              aria-label="date"
              value={dayjs(newEntryDate).format("YYYY-MM-DD")}
              onChange={(day) => setDateTime(day, dayjs(newEntryDate).format("HH:mm"))}
            />
            <PickerText
              type="time"
              aria-label="time"
              value={dayjs(newEntryDate).format("HH:mm")}
              onChange={(time) => setDateTime(dayjs(newEntryDate).format("YYYY-MM-DD"), time)}
            />
          </span>
          {/* Where the post is filed, right beside the button that changes it: the
                zone reads as the button's label, so a tap on either opens the picker. */}
          <span className="LogPostEditor__anchor LogPostEditor__zone">
            {activeEditorTip === "timezone" && (
              <TutorialTooltip
                text="Travelling? Posts start on this device's timezone. Tap here to set the city this one was written in."
                onDismiss={dismissTip}
                position="bottom"
                // The anchor spans the row's middle; the tip is about the icon.
                pointAt=".LogPostEditor__zoneButton .Icon"
              />
            )}
            <button
              type="button"
              className="LogPostEditor__iconButton LogPostEditor__zoneButton"
              aria-label={`Set where this post was written (now ${postZoneLabel(newTimezone, newTimezonePlace, newEntryDate)})`}
              aria-expanded={pickingPlace}
              aria-pressed={pickingPlace}
              title="Set where this post was written"
              onClick={() => setPickingPlace((v) => !v)}
            >
              <span className="LogPostEditor__zoneLabel keep-case" aria-hidden="true">
                {postZoneLabel(newTimezone, newTimezonePlace, newEntryDate)}
              </span>
              <Icon type={"location"} />
            </button>
          </span>
          <div className="LogPostEditor__headActions">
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
        {pickingPlace && (
          <div className="LogPostEditor__place">
            <PlacePicker
              compact
              autoFocus
              label="written in"
              placeholder="type a city"
              // Offered only when the post is away from the profile: in another zone,
              // or in a named city (even one in the profile's own zone).
              profileTimezone={
                newTimezonePlace || newTimezone !== profileTimezone ? profileTimezone : null
              }
              timezone={newTimezone}
              place={newTimezonePlace ?? cityFromZone(newTimezone)}
              onChange={handlePickPlace}
            />
            <RowButton onClick={() => setPickingPlace(false)}>Done</RowButton>
          </div>
        )}
        <div className="LogPostEditor__fields">
          <div className="LogPostEditor__cell LogPostEditor__cell--amounts">
            {activeEditorTip === "currency" && (
              <TutorialTooltip
                text="Enter your total amount spent in this entry here. You can change the currency, and add a row for each other currency you spent in. Hint: if you write amounts in your entry (like ¥1,200 or 1,200 JPY), the calculator adds them all up for you! Press and hold any icon to see what it does."
                onDismiss={dismissTip}
                position="bottom"
              />
            )}
            <div className="LogPostEditor__amountHead">
              <span className="Field__label LogPostEditor__amountLabel" aria-hidden="true">
                amount
              </span>
              {amountActions}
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
