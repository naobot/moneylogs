import { ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import Button from "@/components/Button";
import { LoadingDots } from "@/components/LoadingDots";
import SectionLabel from "@/components/SectionLabel";
import { useCurrentUser } from "@/contexts";
import { useFormerMemberNames } from "@/hooks/useFormerMemberNames";
import { useLedgerBalances } from "@/hooks/useLedgerBalances";
import { useLedgerPayments } from "@/hooks/useLedgerPayments";
import type { EntryAuthor } from "@/hooks/useLedgerEntryQuery";
import type { Ledger, LedgerEntry } from "@/types/ledger";
import type { Currency } from "@/types/user";
import { track } from "@/utils/analytics";
import {
  balanceRows,
  balancesHeadline,
  type BalanceRow,
  newestPayments,
  openCurrencies,
  settleCandidates,
  settleUpFor,
  signedCell,
  type Transfer,
} from "@/utils/balances";
import dayjs from "@/utils/configuredDayjs";
import { useDateFormat } from "@/utils/dateFormat";
import { formatAmount } from "@/utils/ledgerEntries";
import { isPlaceholder, paymentWords, peopleOf, splitOn } from "@/utils/split";
import LedgerShell from "@/features/ledger/components/LedgerShell";
import { useEntrySplitting } from "./useEntrySplitting";
import SettleSheet, { type SettleStart } from "./SettleSheet";
import "./balances.scss";

/** Payments listed before "show all". */
const RECENT_PAYMENTS = 10;

/** The balances view of a log that splits costs (/l/:ledgerId/balances). */
export const LedgerBalances = ({ ledger }: { ledger: Ledger }) => (
  <LedgerShell ledger={ledger} view="balances">
    {({ today, aside }) =>
      splitOn(ledger) ? (
        <BalancesBody ledger={ledger} today={today} aside={aside} />
      ) : (
        <section className="Balances">
          <p className="Balances__off">
            Split costs are off in this log, so there are no balances to show. Turn them on in
            Manage to keep track of who owes whom.
          </p>
        </section>
      )
    }
  </LedgerShell>
);

export const BalancesBody = ({
  ledger,
  today,
  aside,
}: {
  ledger: Ledger;
  today: string;
  aside: HTMLElement | null;
}) => {
  const { user } = useCurrentUser();
  const splitting = useEntrySplitting(ledger);
  const { balances, isLoading } = useLedgerBalances(ledger.id);
  const { payments, isLoading: paymentsLoading } = useLedgerPayments(ledger.id);
  const [settle, setSettle] = useState<SettleStart | null>(null);
  const you = user?.userId ?? "";
  const net = balances?.net;

  const people = useMemo(() => peopleOf(ledger), [ledger]);
  const formerUids = useMemo(() => {
    const members = new Set(ledger.memberUids ?? []);
    return Object.keys(net ?? {}).filter((id) => !members.has(id) && !isPlaceholder(id));
  }, [net, ledger.memberUids]);
  const formerNames = useFormerMemberNames(ledger.id, formerUids);
  const rows = useMemo(
    () => balanceRows(net, splitting?.participants ?? [], people, (id) => formerNames.get(id)),
    [net, splitting, people, formerNames],
  );
  const plan = useMemo(() => settleUpFor(net, you), [net, you]);
  const headline = balancesHeadline(net, you);
  const currencies = openCurrencies(net);
  const nameOf = (id: string) => {
    if (id === you) return "you";
    const row = rows.find((r) => r.id === id);
    return row?.name ?? splitting?.nameOf(id) ?? "someone who left";
  };

  // Counted once a visit, when the numbers are in.
  const tracked = useRef(false);
  useEffect(() => {
    if (isLoading || tracked.current) return;
    tracked.current = true;
    track("balances_opened", {
      shared: (ledger.memberUids?.length ?? 0) > 1,
      square: headline.kind === "square",
    });
  }, [isLoading, headline.kind, ledger.memberUids]);

  if (!user || !splitting || isLoading)
    return (
      <section className="Balances" aria-busy="true">
        <LoadingDots />
      </section>
    );

  const author: EntryAuthor = {
    uid: user.userId,
    userDocId: user.id,
    displayName: user.displayName,
  };
  const recordOne = () => setSettle({ kind: "new" });
  const editPayment = (entry: LedgerEntry) => setSettle({ kind: "edit", entry });

  const paymentList = (
    <PaymentList
      payments={payments}
      isLoading={paymentsLoading}
      you={you}
      nameOf={nameOf}
      onRecord={rows.length > 1 ? recordOne : undefined}
      onEdit={editPayment}
    />
  );

  return (
    <section className="Balances" aria-label="Balances">
      <Headline headline={headline} since={ledger.split?.since} />

      {plan.length > 0 && (
        <section className="Balances__section" aria-labelledby="balances-settle">
          <SectionLabel id="balances-settle" count="fewest payments">
            to settle up
          </SectionLabel>
          <ul className="Balances__transfers">
            {plan.map((t) => (
              <TransferRow
                key={`${t.currency}-${t.from}-${t.to}`}
                transfer={t}
                you={you}
                nameOf={nameOf}
                onSettle={() =>
                  setSettle({
                    kind: "new",
                    other: t.from === you ? t.to : t.from,
                    currency: t.currency as Currency,
                    direction: t.from === you ? "out" : "in",
                  })
                }
              />
            ))}
          </ul>
        </section>
      )}

      <section className="Balances__section" aria-labelledby="balances-everyone">
        <SectionLabel id="balances-everyone">everyone</SectionLabel>
        <EveryoneTable rows={rows} currencies={currencies} />
        <p className="Balances__key">
          {currencies.length
            ? `+ is owed money, − owes.${currencies.length > 1 ? " Each currency settles on its own." : ""}`
            : "Everyone's square. Shared costs show here as they're logged."}
        </p>
      </section>

      {/* Wide screens: payments in the right-hand column, as on the entries view. */}
      {aside ? createPortal(paymentList, aside) : paymentList}

      <SettleSheet
        start={settle}
        onClose={() => setSettle(null)}
        ledgerId={ledger.id}
        defaultCurrency={ledger.defaultCurrency}
        author={author}
        candidates={settleCandidates(rows)}
        plan={plan}
        net={net}
        today={today}
        from="balances"
      />
    </section>
  );
};

const Headline = ({
  headline,
  since,
}: {
  headline: ReturnType<typeof balancesHeadline>;
  since: string | undefined;
}) => {
  const { formatDate } = useDateFormat();
  const sinceWords = since
    ? `split since ${formatDate(dayjs(since), { year: since.slice(0, 4) !== String(dayjs().year()) })}`
    : null;
  if (headline.kind === "square")
    return (
      <div className="Balances__headline">
        <span className="Balances__label">you're</span>
        <strong className="Balances__amount">all square</strong>
        {sinceWords && <span className="Balances__sub">{sinceWords}</span>}
      </div>
    );
  const sub = [...headline.rest, ...(sinceWords ? [sinceWords] : [])].join(" · ");
  return (
    <div className="Balances__headline">
      <span className="Balances__label">
        {headline.kind === "owed" ? "you're owed" : "you owe"}
      </span>
      <strong className="Balances__amount">
        {formatAmount(headline.amount, headline.currency as Currency)}
      </strong>
      {sub && <span className="Balances__sub">{sub}</span>}
    </div>
  );
};

const TransferRow = ({
  transfer,
  you,
  nameOf,
  onSettle,
}: {
  transfer: Transfer;
  you: string;
  nameOf: (id: string) => string;
  onSettle: () => void;
}) => {
  const mine = transfer.from === you || transfer.to === you;
  return (
    <li className="Balances__transfer">
      <span className="Balances__who">
        <span className="keep-case">{nameOf(transfer.from)}</span> →{" "}
        <span className="keep-case">{nameOf(transfer.to)}</span>
      </span>
      <strong className="Balances__money">
        {formatAmount(transfer.amount, transfer.currency as Currency)}
      </strong>
      {/* Only the two sides record a payment (the rules need its author to be one). */}
      {mine ? (
        <Button text="Settle" size="sm" variant="secondary" onClick={onSettle} />
      ) : (
        <span className="Balances__spacer" aria-hidden="true" />
      )}
    </li>
  );
};

const EveryoneTable = ({
  rows,
  currencies,
}: {
  rows: ReadonlyArray<BalanceRow>;
  currencies: ReadonlyArray<string>;
}) => (
  // Positioned, so its sr-only heading can't leak a sideways scroll (many currencies).
  <div className="Balances__tableWrap">
    <table className="Balances__table">
      <thead>
        <tr>
          <th scope="col">
            <span className="sr-only">who</span>
          </th>
          {currencies.map((c) => (
            <th key={c} scope="col" className="keep-case">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.id} className={row.standing === "former" ? "Balances__former" : undefined}>
            <th scope="row">
              <span className="keep-case">{row.name ?? "…"}</span>
              {row.you && " (you)"}
              {row.standing === "former" && " · not in the log"}
            </th>
            {currencies.map((c) => (
              <td key={c}>{signedCell(row.amounts[c], c)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

const PaymentList = ({
  payments,
  isLoading,
  you,
  nameOf,
  onRecord,
  onEdit,
}: {
  payments: ReadonlyArray<LedgerEntry>;
  isLoading: boolean;
  you: string;
  nameOf: (id: string) => string;
  onRecord?: () => void;
  onEdit: (entry: LedgerEntry) => void;
}) => {
  const { formatDate } = useDateFormat();
  const thisYear = String(dayjs().year());
  const [all, setAll] = useState(false);
  const sorted = newestPayments(payments);
  const shown = all ? sorted : sorted.slice(0, RECENT_PAYMENTS);
  let body: ReactNode;
  if (isLoading) body = <LoadingDots />;
  else if (!sorted.length)
    body = (
      <p className="Balances__key">
        None yet. Record one when someone pays you back, or you pay them.
      </p>
    );
  else
    body = (
      <ul className="Balances__payments">
        {shown.map((p) => {
          const words = paymentWords(p, you, nameOf);
          const line = (
            <>
              <span className="Balances__paymentText">
                <span className="keep-case">{words}</span>
                <span className="Balances__paymentMeta">
                  {formatDate(dayjs(p.date), { year: p.date.slice(0, 4) !== thisYear })}
                  {p.note && (
                    <>
                      {" · "}
                      <span className="keep-case">{p.note}</span>
                    </>
                  )}
                </span>
              </span>
              <strong className="Balances__money">{formatAmount(p.amount, p.currency)}</strong>
            </>
          );
          return (
            <li key={p.id}>
              {p.authorUid === you ? (
                <button
                  type="button"
                  className="Balances__payment Balances__payment--mine"
                  aria-label={`Edit payment: ${words}, ${formatAmount(p.amount, p.currency)}`}
                  onClick={() => onEdit(p)}
                >
                  {line}
                </button>
              ) : (
                <div className="Balances__payment">{line}</div>
              )}
            </li>
          );
        })}
      </ul>
    );
  return (
    <section
      className="Balances__section Balances__paymentSection"
      aria-labelledby="balances-payments"
    >
      <SectionLabel
        id="balances-payments"
        count={sorted.length > 0 ? sorted.length : undefined}
        aside={onRecord && <SectionLabel.Action onClick={onRecord}>record one</SectionLabel.Action>}
      >
        payments
      </SectionLabel>
      {body}
      {!all && sorted.length > RECENT_PAYMENTS && (
        <Button text="Show all" size="sm" variant="secondary" onClick={() => setAll(true)} />
      )}
    </section>
  );
};

export default LedgerBalances;
