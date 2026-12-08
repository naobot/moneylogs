import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { LoadingDots } from "@/components/LoadingDots";
import TitleBar from "@/components/TitleBar";
import { useMutation } from "@/hooks/useFirebase";
import { SettingsLayout, SettingsSection } from "@/pages/me/SettingsLayout";
import { reportError } from "@/utils/reportError";

import { AdminUser, adminErrorMessage, adminLookupUser, isExpectedAdminError } from "./adminApi";
import { useIsAdmin } from "./useIsAdmin";
import { AccountsSection } from "./AccountsSection";
import { CleanupSection } from "./CleanupSection";
import { ReportsSection } from "./ReportsSection";
import { RemovedSection } from "./RemovedSection";
import { NONE_OPEN } from "./reportDeadline";

import "./AdminPage.scss";

/** Admin-only: section changes aren't counted. */
const countNothing = () => {};

/**
 * Admin tools, one area at a time beside a section nav (the /me layout, SettingsLayout):
 * the reports queue first, then accounts (look someone up, add knick-knacks, delete their
 * logs or account), removed content, and the cleanup list. The URL hash picks the area
 * (/admin#accounts). Deletions run the same server cascades as the person's own delete
 * (functions/src/admin.ts). Visible only with the `admin` claim; the callables enforce
 * it regardless.
 */
export const AdminPage = () => {
  const isAdmin = useIsAdmin({ forceRefresh: true });
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [user, setUser] = useState<AdminUser | null>(null);
  // Bumped when the reports queue deletes something, so the removed list shows it.
  const [removedKey, setRemovedKey] = useState(0);
  const [lookupError, setLookupError] = useState<string | null>(null);
  // The nav's hints, from each section once it has loaded.
  const [reportsHint, setReportsHint] = useState<string | null>(null);
  const [removedHint, setRemovedHint] = useState<string | null>(null);
  const [cleanupHint, setCleanupHint] = useState<string | null>(null);
  const lookup = useMutation(async (q: string) => (await adminLookupUser({ query: q })).data);

  const runLookup = async (q: string) => {
    if (!q.trim()) return;
    setLookupError(null);
    try {
      setUser(await lookup.mutate(q.trim()));
    } catch (err) {
      if (!isExpectedAdminError(err)) {
        reportError(err, { feature: "admin", action: "lookup_user", toast: false });
      }
      setUser(null);
      setLookupError(adminErrorMessage(err));
    }
  };

  /** Re-read the same account after a change (it may be gone after a delete). */
  const refresh = () => user && void runLookup(user.uid);

  /** "author's account" on a report, "look up" on the cleanup list: open it in accounts. */
  const lookUpFromList = (uid: string) => {
    setQuery(uid);
    void runLookup(uid);
    void navigate({ hash: "accounts" });
  };

  if (isAdmin === undefined)
    return (
      <div className="Admin">
        <p>
          checking access
          <LoadingDots label="" />
        </p>
      </div>
    );
  if (!isAdmin) {
    return (
      <div className="Admin">
        <p>nothing here.</p>
        <Link to="/dashboard">back home</Link>
      </div>
    );
  }

  const hint = (text: string | null) => text ?? <LoadingDots />;

  const sections: SettingsSection[] = [
    {
      id: "reports",
      title: "reports",
      // Open reports stand out in the list, which is all a phone shows at /admin.
      summary:
        reportsHint && reportsHint !== NONE_OPEN ? (
          <strong>{reportsHint}</strong>
        ) : (
          hint(reportsHint)
        ),
      content: (
        <ReportsSection
          onLookUp={lookUpFromList}
          onRemoved={() => setRemovedKey((k) => k + 1)}
          onSummary={setReportsHint}
        />
      ),
    },
    {
      id: "accounts",
      title: "accounts",
      summary: lookup.isLoading ? (
        <LoadingDots />
      ) : user ? (
        <span className="keep-case">{user.displayName ?? user.email ?? user.uid}</span>
      ) : (
        "find someone"
      ),
      content: (
        <AccountsSection
          query={query}
          onQueryChange={setQuery}
          onLookUp={(q) => void runLookup(q)}
          looking={lookup.isLoading}
          error={lookupError}
          user={user}
          onChanged={refresh}
          onAccountDeleted={() => {
            setUser(null);
            setQuery("");
          }}
        />
      ),
    },
    {
      id: "removed",
      title: "removed",
      summary: hint(removedHint),
      content: <RemovedSection refreshKey={removedKey} onSummary={setRemovedHint} />,
    },
    {
      id: "cleanup",
      title: "account cleanup",
      summary: hint(cleanupHint),
      content: <CleanupSection onLookUp={lookUpFromList} onSummary={setCleanupHint} />,
    },
  ];

  return (
    <div className="Admin">
      <TitleBar title="admin" />
      <SettingsLayout
        sections={sections}
        navLabel="admin sections"
        backLabel="‹ admin"
        idPrefix="admin"
        onOpenSection={countNothing}
        navFooter={<Link to="/me">‹ back to settings</Link>}
      />
    </div>
  );
};

export default AdminPage;
