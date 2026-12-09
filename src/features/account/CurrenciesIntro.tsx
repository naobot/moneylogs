import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { serverTimestamp } from "firebase/firestore";

import Button from "@/components/Button";
import CurrencyList from "@/components/CurrencyList";
import Modal, { anyModalOpen } from "@/components/Modal";
import { useCurrentUser } from "@/contexts";
import { useGetMyLedgers } from "@/hooks/useGetMyLedgers";
import { useLedgerMonthSummaries } from "@/hooks/useLedgerMonthTotals";
import { updateUserFields } from "@/hooks/useUserQuery";
import { useToastContext } from "@/hooks/useToastContext";
import { Currency } from "@/types/user";
import { track } from "@/utils/analytics";
import dayjs from "@/utils/configuredDayjs";
import { currencyName, readLastCurrency } from "@/utils/currency";
import { currencyListToSave } from "@/utils/currencySearch";
import { shiftMonth } from "@/utils/ledger";
import { reportError } from "@/utils/reportError";

import { shouldShowCurrenciesIntro, suggestedOtherCurrencies } from "./currenciesIntroRules";
import "./CurrenciesIntro.scss";

// As the year-review pop-up: let Home settle, then wait for other sheets to close.
const SETTLE_MS = 1500;
const RECHECK_MS = 1000;

/**
 * "Every currency" (#267): shown once to accounts from before pickers went by your own
 * currencies, on Home once nothing else is open. It says any currency can be logged now
 * and asks them to confirm theirs, pre-filled from what their logs use. Save writes the
 * list (pickers then offer only those, plus search); close keeps pickers on the common
 * ones, as before. Recorded as seen when it opens, so it never comes back.
 */
export const CurrenciesIntro = () => {
  const { user } = useCurrentUser();
  const { pathname } = useLocation();
  const wanted = shouldShowCurrenciesIntro(user, pathname);

  // What their logs use: each log's currency, and this month's and last month's spending.
  const { ledgers, isLoading, isSuccess, isError } = useGetMyLedgers({ enabled: wanted });
  const ids = (ledgers ?? []).map((l) => l.id);
  const month = dayjs().format("YYYY-MM");
  const thisMonth = useLedgerMonthSummaries(wanted ? ids : [], month);
  const lastMonth = useLedgerMonthSummaries(wanted ? ids : [], shiftMonth(month, -1));
  const loaded =
    !isLoading && (isSuccess || isError) && ids.every((id) => id in thisMonth && id in lastMonth);

  // waiting → open → closed. Latched, so the seen-flag landing on the user doc doesn't
  // take it away mid-read.
  const [phase, setPhase] = useState<"waiting" | "open" | "closed">("waiting");
  const ready = wanted && loaded && phase === "waiting";
  useEffect(() => {
    if (!ready) return;
    let timer = window.setTimeout(function check() {
      if (anyModalOpen()) timer = window.setTimeout(check, RECHECK_MS);
      else setPhase("open");
    }, SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [ready]);

  const userDocId = user?.id;
  const recorded = useRef(false);
  useEffect(() => {
    if (phase !== "open" || !userDocId || recorded.current) return;
    recorded.current = true;
    updateUserFields(userDocId, { "tutorials.currenciesIntro": serverTimestamp() }).catch(
      (err: unknown) =>
        reportError(err, {
          feature: "currencies",
          action: "record_currencies_intro",
          level: "warning",
        }),
    );
  }, [phase, userDocId]);

  if (phase !== "open" || !user?.defaultCurrency) return null;
  return (
    <CurrenciesIntroModal
      userDocId={user.id}
      defaultCurrency={user.defaultCurrency}
      suggested={suggestedOtherCurrencies({
        user,
        defaultCurrency: user.defaultCurrency,
        ledgerCurrencies: (ledgers ?? []).map((l) => l.defaultCurrency),
        monthTotals: [...Object.values(thisMonth), ...Object.values(lastMonth)].flatMap((s) =>
          s ? [s.totals] : [],
        ),
        lastCurrency: readLastCurrency(),
      })}
      onClose={() => setPhase("closed")}
    />
  );
};

/** The pop-up itself; the list starts on `suggested` and is a draft until Save. */
export const CurrenciesIntroModal = ({
  userDocId,
  defaultCurrency,
  suggested,
  onClose,
}: {
  userDocId: string;
  defaultCurrency: Currency;
  suggested: Currency[];
  onClose: () => void;
}) => {
  const { showToast } = useToastContext();
  const [others, setOthers] = useState(suggested);
  const [saving, setSaving] = useState(false);

  const close = () => {
    track("currencies_intro", { result: "closed" });
    onClose();
  };

  const save = async () => {
    setSaving(true);
    try {
      await updateUserFields(userDocId, {
        currencies: currencyListToSave(defaultCurrency, others),
      });
      track("currencies_intro", { result: "save" });
      showToast("Currencies saved", "success");
      onClose();
    } catch (err) {
      reportError(err, { feature: "currencies", action: "save_currencies_intro" });
      setSaving(false);
    }
  };

  return (
    <Modal isOpen onClose={close} disabled={saving} className="CurrenciesIntro">
      <Modal.Header title="new: every currency" />
      <Modal.Body>
        <p className="CurrenciesIntro__text">
          You can now log in any currency, not just the eleven we started with. Currency pickers
          offer the ones you use, and you can search for any other right in the picker.
        </p>
        <p className="CurrenciesIntro__default">
          <span className="CurrenciesIntro__label">default</span>{" "}
          <strong className="keep-case">{defaultCurrency}</strong>{" "}
          <span className="CurrenciesIntro__name">{currencyName(defaultCurrency)}</span>
        </p>
        <CurrencyList
          label="other currencies"
          value={others}
          exclude={[defaultCurrency]}
          onChange={setOthers}
          hint={
            suggested.length > 0
              ? "Found in your logs. Remove any you're done with, or add others."
              : "Add any you expect to log besides your default."
          }
        />
        <p className="CurrenciesIntro__text CurrenciesIntro__text--muted">
          Close to keep offering the common ones. You can change these any time in your profile.
        </p>
      </Modal.Body>
      <Modal.Actions>
        <Button text="close" variant="secondary" disabled={saving} onClick={close} />
        <Button
          text="Save my currencies"
          variant="primary"
          loading={saving}
          onClick={() => void save()}
        />
      </Modal.Actions>
    </Modal>
  );
};

export default CurrenciesIntro;
