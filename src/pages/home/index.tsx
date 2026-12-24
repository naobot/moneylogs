import { useEffect } from "react";
import { Link } from "react-router-dom";
import { LoadingDots } from "@/components/LoadingDots";

import { useCurrentUser } from "@/contexts";
import { useGetCurrentGroups } from "@/hooks/useGetCurrentGroups";
import { useGetMyLedgers } from "@/hooks/useGetMyLedgers";
import { Dashboard } from "@/features/dashboard/Dashboard";
import { KnickKnackDrawer } from "@/features/dashboard/KnickKnackDrawer";
import { PersonalLogNudge } from "@/features/ledger/tour/PersonalLogNudge";
import { GuestBanner } from "@/features/dashboard/GuestBanner";
import { HomeSublogIntro } from "@/features/ledger/sublogs/HomeSublogIntro";
import YearReviewPrompt from "@/features/yearReview/YearReviewPrompt";
import HomeYearReview from "@/features/yearReview/HomeYearReview";
import { partitionArchived } from "@/utils/archivedLogs";
import BuddyAlerts from "@/features/ledger/buddy/BuddyAlerts";
import { homeReviewLogs } from "@/features/ledger/buddy/alertFinds";
import { reportError } from "@/utils/reportError";

// Home is a dashboard of what's current. The full history (every past and archived log)
// lives on /me under My logs.
export const Home = () => {
  const { user, isLoading: userLoading } = useCurrentUser();
  const {
    allGroups: groups,
    isSuccess,
    isLoading,
    isError,
    error: groupsError,
  } = useGetCurrentGroups();
  const { ledgers, isLoading: ledgersLoading, isError: ledgersError } = useGetMyLedgers();

  // Behind "couldn't load your logs" (the ledgers half reports itself in useGetMyLedgers).
  // A missing user doc is a warning: useGetUserInfo asks the server to make it.
  useEffect(() => {
    if (!isError) return;
    const missingDoc = (groupsError as Error | undefined)?.message === "User document not found";
    reportError(groupsError, {
      feature: "dashboard",
      action: missingDoc ? "find_user_doc" : "load_log_groups",
      level: missingDoc ? "warning" : "error",
    });
  }, [isError, groupsError]);

  // The user too: which logs are archived is on the user doc, so without it archived logs
  // would show as current.
  if (isLoading || ledgersLoading || userLoading)
    return (
      <div className="InfoBox">
        <LoadingDots />
      </div>
    );
  // Not "you aren't part of any logs" when they just failed to load.
  if (isError || ledgersError) {
    return (
      <div className="InfoBox">
        Couldn't load your logs. Please check your connection and reload.
      </div>
    );
  }

  const allGroups = isSuccess ? groups : [];
  const groupParts = partitionArchived(allGroups, user);
  const ledgerParts = partitionArchived(ledgers, user);
  const activeCount = groupParts.active.length + ledgerParts.active.length;
  const archivedCount = groupParts.archived.length + ledgerParts.archived.length;

  const nudge = (
    <>
      <GuestBanner />
      <PersonalLogNudge ledgerIds={ledgerParts.active.map((l) => l.id)} />
      {/* Every log, archived ones too: they count toward the year's review. */}
      <YearReviewPrompt ledgerIds={ledgers.map((l) => l.id)} />
    </>
  );

  const archivedNote =
    archivedCount > 0 ? (
      <p className="GroupArchive__empty">
        {archivedCount} archived log{archivedCount === 1 ? "" : "s"} ·{" "}
        <Link to="/me#logs">see my logs</Link>
      </p>
    ) : null;

  if (activeCount === 0) {
    return (
      <div className="Content__body">
        {nudge}
        {/* No logs on now, but finds (a first friend's bracelet) and tracked archived
            logs' reviews still wait here, as at the top of the dashboard. */}
        <BuddyAlerts ledgers={homeReviewLogs(user, ledgers)} scope="home" />
        <HomeYearReview ledgerIds={ledgers.map((l) => l.id)} />
        <h3>
          {archivedCount > 0
            ? "All your logs are archived"
            : "You are not currently part of any logs"}
        </h3>
        {archivedCount === 0 && (
          <p>If you know someone participating in one, please wait for their invitation link.</p>
        )}
        <p>
          You can also <Link to="/create">create one</Link> yourself.
        </p>
        {archivedNote}
        <div className="Dashboard">
          <KnickKnackDrawer />
        </div>
      </div>
    );
  }

  return (
    <div className="Content__body Home">
      {nudge}
      <HomeSublogIntro ledgerIds={ledgerParts.active.map((l) => l.id)} />
      <Dashboard groups={allGroups} ledgers={ledgers} />
      {archivedNote}
    </div>
  );
};
