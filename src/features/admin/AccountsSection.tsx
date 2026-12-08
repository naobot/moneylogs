import { FormEvent } from "react";
import { Link } from "react-router-dom";

import Button from "@/components/Button";
import { Avatar } from "@/components/Avatar";
import dayjs from "@/utils/configuredDayjs";

import { AdminUser } from "./adminApi";
import { GiftSection } from "./GiftSection";
import { LogsSection } from "./LogsSection";
import { DeleteAccountSection } from "./DeleteAccountSection";

const when = (iso: string | null) => (iso ? dayjs(iso).format("D MMM YYYY HH:mm") : "—");

/**
 * Look someone up, then their account: who they are, their knick-knacks (add some), their
 * logs (delete one) and, last, deleting the account. The lookup's state lives in
 * AdminPage, so it survives switching sections and reports can fill it in.
 */
export const AccountsSection = ({
  query,
  onQueryChange,
  onLookUp,
  looking,
  error,
  user,
  onChanged,
  onAccountDeleted,
}: {
  query: string;
  onQueryChange: (query: string) => void;
  onLookUp: (query: string) => void;
  looking: boolean;
  error: string | null;
  user: AdminUser | null;
  /** Something about the account changed: read it again. */
  onChanged: () => void;
  onAccountDeleted: () => void;
}) => {
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    onLookUp(query);
  };

  return (
    <div className="Admin__pane">
      <form className="Admin__lookup" onSubmit={onSubmit}>
        <label htmlFor="admin-query">find account</label>
        <input
          id="admin-query"
          className="LineInput keep-case"
          placeholder="email, user doc id or uid"
          value={query}
          autoComplete="off"
          onChange={(e) => onQueryChange(e.target.value)}
        />
        <Button
          text={looking ? "Looking" : "Look up"}
          size="sm"
          loading={looking}
          disabled={!query.trim()}
          onClick={() => onLookUp(query)}
        />
      </form>
      {error && <p className="error-message">{error}</p>}
      {!user && !error && (
        <p className="Admin__muted">
          Search by email, user doc id or auth uid. “author’s account” on a report opens theirs
          here.
        </p>
      )}

      {user && (
        <>
          <section className="Admin__card Admin__account" aria-label="account">
            <div className="Admin__accountHead">
              <Avatar name={user.displayName} />
              <h3 className="keep-case">{user.displayName ?? "(no name)"}</h3>
              {user.guest && <span className="Admin__tag">guest</span>}
            </div>
            <dl className="Admin__facts">
              <dt>email</dt>
              <dd className="keep-case">
                {user.guest ? "— (guest)" : (user.email ?? "—")}
                {user.email && !user.emailVerified && " (unconfirmed)"}
              </dd>
              <dt>uid</dt>
              <dd className="keep-case">
                {user.uid}
                {!user.authExists && " (no auth account)"}
              </dd>
              <dt>user doc</dt>
              <dd className="keep-case">
                {user.userDocIds.length
                  ? user.userDocIds.map((id) => (
                      <Link key={id} to={`/u/${id}`}>
                        {id}
                      </Link>
                    ))
                  : "—"}
              </dd>
              <dt>joined</dt>
              <dd>{when(user.createdAt)}</dd>
              <dt>last sign-in</dt>
              <dd>{when(user.lastSignInAt)}</dd>
            </dl>
          </section>

          {user.userDocIds[0] && (
            <GiftSection
              userDocId={user.userDocIds[0]}
              inventory={user.knickknacks}
              onChanged={onChanged}
            />
          )}

          <LogsSection logs={user.logs} onDeleted={onChanged} />

          <DeleteAccountSection user={user} onDeleted={onAccountDeleted} />
        </>
      )}
    </div>
  );
};

export default AccountsSection;
