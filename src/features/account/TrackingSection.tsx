import SectionLabel from "@/components/SectionLabel";
import LogTrackedSwitch from "@/features/logActions/LogTrackedSwitch";
import { Ledger } from "@/types/ledger";

import "./TrackingSection.scss";

type TrackingSectionProps = {
  /** The person's financial logs, archived ones after. */
  ledgers: ReadonlyArray<Ledger>;
  archivedLedgers: ReadonlyArray<Ledger>;
};

/**
 * /me#tracking: which financial logs count toward the person's "algorithm" (see
 * utils/trackedLogs), one switch per log. Active logs are tracked and archived ones aren't,
 * until the person says otherwise. The same switch is in each log's Manage and on its row
 * under "my logs".
 */
export const TrackingSection = ({ ledgers, archivedLedgers }: TrackingSectionProps) => (
  <div className="TrackingSection">
    <p>
      Tracked logs count toward your algorithm: your budget buddy follows them, with its moods,
      month reviews, no-spend days and luck, and they're in your year in review.
    </p>
    <p className="TrackingSection__hint">
      Untrack a log that isn't really your own spending, like a work card or one you keep for
      someone else. Archiving a log untracks it too, unless you turn it back on here. Only you are
      affected; other members see no change. Only financial logs have this setting.
    </p>
    {ledgers.length + archivedLedgers.length === 0 ? (
      <p className="TrackingSection__hint">You have no financial logs yet.</p>
    ) : (
      <>
        <LogRows title="financial logs" ledgers={ledgers} />
        <LogRows
          title="archived"
          note="Archived logs are untracked unless you turn them on."
          ledgers={archivedLedgers}
        />
      </>
    )}
  </div>
);

const LogRows = ({
  title,
  note,
  ledgers,
}: {
  title: string;
  note?: string;
  ledgers: ReadonlyArray<Ledger>;
}) =>
  ledgers.length === 0 ? null : (
    <section className="TrackingSection__group">
      <SectionLabel as="h3">{title}</SectionLabel>
      {note && <p className="TrackingSection__hint">{note}</p>}
      <div className="TrackingSection__rows">
        {ledgers.map((ledger) => (
          <LogTrackedSwitch
            key={ledger.id}
            className="TrackingSection__row"
            logId={ledger.id}
            logTitle={ledger.title}
            from="tracking"
            layout="named"
          />
        ))}
      </div>
    </section>
  );

export default TrackingSection;
