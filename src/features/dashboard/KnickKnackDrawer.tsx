import { useEffect, useId, useMemo, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

import Disclosure from "@/components/Disclosure";
import Icon from "@/components/Icon";
import SectionLabel from "@/components/SectionLabel";
import useMediaQuery from "@/hooks/useMediaQuery";
import { useDisclosure } from "@/hooks/useDisclosure";
import FreshNotice from "@/components/FreshNotice";
import { useCurrentUser } from "@/contexts";
import { useFriendships } from "@/hooks/useFriendships";
import { DELETED_USER, profileName, useProfiles } from "@/hooks/useProfiles";
import { KnickKnackId } from "@/features/ledger/buddy/knickknacks/catalog";
import { collectionOf, drawerContents } from "@/features/ledger/buddy/knickknacks/drawer";
import { giftableByItem } from "@/features/ledger/buddy/knickknacks/gifts";
import {
  FOREST_SPIRIT_ID,
  giverName as nameOfGiver,
} from "@/features/ledger/buddy/knickknacks/provenance";
import KnickKnackTile from "@/features/ledger/buddy/knickknacks/KnickKnackTile";
import {
  KnickKnackFind,
  useKnickKnackFinds,
} from "@/features/ledger/buddy/knickknacks/useUnseenFinds";
import GiftModal from "@/features/gifts/GiftModal";
import { LUCK_TIERS, LUCK_WORDS, useLuck } from "@/features/ledger/buddy/knickknacks/luck";
import KnickKnackReveal from "@/features/ledger/buddy/knickknacks/KnickKnackReveal";
import KnickKnackDetails from "@/features/ledger/buddy/knickknacks/KnickKnackDetails";
import { track } from "@/utils/analytics";
import { anyModalOpen } from "@/components/Modal";
import KnickKnackCollection, { collectionProgress } from "./KnickKnackCollection";
import GiftTeaser from "./GiftTeaser";

import "./Dashboard.scss";
import { MEDIUM_UP_QUERY } from "@/utils/mediaQueries";

/** Where the dashboard has two columns, and the drawer is always open. */
const SIDE_COLUMN_QUERY = MEDIUM_UP_QUERY;

export const KNICK_KNACK_HELP =
  "Budget buddies in financial logs sometimes find random things throughout the day. Rumour has it that better spending habits increase your luck. So does dropping by every day.";

/**
 * Everything the budget buddies have found for you, on the dashboard. Always there,
 * even empty. Finds your buddy hasn't shown you yet, and gifts from friends, wait
 * behind fresh alerts (FreshNotice) with a bouncing "!"; clicking one opens the reveal,
 * which is what completes the event. Each kept knick-knack opens a closer look (its
 * rarity and the buddy's line); with a friend to give to, that's also where gifting one
 * copy starts (except milestone ones). `?giftTo=<userDocId>` (from a friend's profile)
 * is giving mode: a black banner says who it's for, the alerts step aside, and picking
 * something goes straight to giving it.
 *
 * Gifts are easy to miss down here (the drawer is last on phones), so while one is still
 * wrapped, each visit opens "a gift is waiting" (GiftTeaser) as well.
 *
 * 2026-11 audit (S12): under the things, the hint, then your luck in words with a
 * five-step meter, and a ? that opens what the drawer is in place.
 *
 * The header's corner reads "8/32 see all" (with a › on phones): how much of the
 * catalog you've ever had, and the way into the whole collection: what you have, what
 * you've had (users.knickKnacksKept), and a ? for each thing still out there. Your own
 * drawer only; friends' shelves show just what they keep.
 */
export const KnickKnackDrawer = () => {
  const { user, isLoading: userLoading } = useCurrentUser();
  const { hash } = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const finds = useKnickKnackFinds(user?.id);
  const { data } = finds;
  // Without a user yet there's no query to run, which isn't the same as an empty drawer.
  const isLoading = finds.isLoading || userLoading;
  const luck = useLuck(user?.id);
  const { friends } = useFriendships();
  const { kept, waiting, gifts } = drawerContents(data);
  const [helpOpen, setHelpOpen] = useState(false);
  const helpId = useId();
  const [viewing, setViewing] = useState<{
    item: KnickKnackId;
    count?: number;
    hadOnce?: boolean;
  } | null>(null);
  const [collectionOpen, setCollectionOpen] = useState(false);
  const collection = collectionOf(kept, user?.knickKnacksKept);
  const [giving, setGiving] = useState<KnickKnackId | null>(null);
  // What the reveal pop-up is showing: a snapshot of the queue (finds leave `waiting` as
  // soon as they're marked seen) and where it's up to.
  const [reveal, setReveal] = useState<{ queue: KnickKnackFind[]; at: number } | null>(null);
  // Givers of unopened gifts and of the one being unwrapped: opening a gift marks it seen,
  // which drops it from `gifts`, but the pop-up still names who sent it.
  const givers = useProfiles(
    [...gifts, ...(reveal?.queue ?? [])]
      .map((g) => g.giftedBy ?? "")
      .filter((id) => id && id !== FOREST_SPIRIT_ID),
  );
  const giverName = (id?: string | null) =>
    nameOfGiver(id, (giver) => profileName(givers, giver) ?? "…", DELETED_USER);
  // The "a gift is waiting" pop-up: once per visit while a gift is still wrapped, after the
  // givers' names are in. Undefined until that's decided; closing it (×) is for this visit.
  const [teaser, setTeaser] = useState<boolean | undefined>(undefined);
  const giftable = useMemo(
    () => new Set(friends.length ? giftableByItem(data).map((g) => g.item) : []),
    [data, friends.length],
  );
  // Every copy came with an achievement: it can't be given, and the closer look says why.
  const stays = (item: KnickKnackId) =>
    data.filter((f) => f.item === item && f.seenAt).every((f) => f.source === "milestone");
  const giftTo = searchParams.get("giftTo");
  const givingTo = giftTo && friends.includes(giftTo) ? giftTo : null;
  const givingToProfiles = useProfiles(givingTo ? [givingTo] : []);
  const givingToName =
    givingToProfiles.profiles.get(givingTo ?? "")?.displayName ??
    (givingToProfiles.isLoading ? "…" : "your friend");
  const stopGivingTo = () => navigate({ search: "", hash: "#knickknacks" }, { replace: true });

  // Phones can fold the drawer behind [+] (open until folded, remembered on this
  // device); wider screens always has it open.
  const wide = useMediaQuery(SIDE_COLUMN_QUERY);
  const [unfolded, toggleFold] = useDisclosure("home-knickknack-drawer", true);
  const linked = hash === "#knickknacks";

  // Gift notifications (and giving from a friend's profile) link to #knickknacks: the
  // drawer opens there and comes into view.
  useEffect(() => {
    if (!linked) return;
    if (!wide && !unfolded) toggleFold();
    document.getElementById("knickknacks")?.scrollIntoView?.({ block: "start" });
    // Once per arrival, not again when the person folds it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linked]);

  // A gift notification (inbox, push or email) links to /?unwrap=<findId>#knickknacks:
  // that gift opens straight away, then any others still wrapped (a forest spirit's
  // bundle shares one notification). If it's already open, the drawer is enough.
  const unwrap = searchParams.get("unwrap");
  useEffect(() => {
    if (!unwrap || isLoading || givingTo) return;
    const linkedGift = gifts.find((g) => g.id === unwrap);
    if (linkedGift && !reveal) {
      setReveal({ queue: [linkedGift, ...gifts.filter((g) => g !== linkedGift)], at: 0 });
    }
    void navigate({ search: "", hash: "#knickknacks" }, { replace: true });
    // Once per link, once the finds are in: `gifts` changes as each one is marked seen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unwrap, isLoading]);

  // Decided once per visit, once there's a wrapped gift and its givers' names are in (a
  // gift that arrives while you're here counts too). It holds back for a gift link (that
  // opens the reveal itself), giving mode, and any window already open (the currency
  // prompt, the sublog slides): the drawer's alert is still there. Giving mode goes by the
  // ?giftTo= link itself, not `givingTo`: that waits for the friends list, and deciding
  // before it arrives would open the pop-up over the giving banner.
  const giftsReady = !isLoading && !givers.isLoading && gifts.length > 0;
  useEffect(() => {
    if (teaser !== undefined || !giftsReady) return;
    setTeaser(!unwrap && !giftTo && !reveal && !anyModalOpen());
  }, [teaser, giftsReady, unwrap, giftTo, reveal]);
  // Opening anything from the drawer's alerts answers it too.
  useEffect(() => {
    if (reveal && teaser) setTeaser(false);
  }, [reveal, teaser]);
  const teaserGivers = [...new Set(gifts.map((g) => giverName(g.giftedBy)))];
  const closeTeaser = (action: "unwrap" | "close") => {
    setTeaser(false);
    track("gift_popup", { action });
    if (action === "unwrap") setReveal({ queue: gifts, at: 0 });
  };

  const openCollection = () => {
    setCollectionOpen(true);
    track("open_knickknack_collection");
  };
  // Top right of the header. Giving mode has its own banner to answer, so it steps aside.
  const seeAll = !givingTo && !isLoading && (
    <SectionLabel.Action
      withIcon
      onClick={openCollection}
      aria-label={`see all knick-knacks: ${collectionProgress(collection.foundCount, collection.total)}`}
    >
      <span className="Dashboard__seeAll KnickKnackDrawer__seeAll">
        <span className="KnickKnackDrawer__seeAll__count">
          {collection.foundCount.toLocaleString()}/{collection.total.toLocaleString()}
        </span>
        <span>see all</span>
        {!wide && <Icon type="caret" size={14} />}
      </span>
    </SectionLabel.Action>
  );

  const luckRow = (
    <div className="KnickKnackDrawer__about">
      {luck && (
        <span className="KnickKnackDrawer__luck">
          <Icon type="star" size={14} />
          <span>
            luck: <strong>{LUCK_WORDS[luck]}</strong>
          </span>
          <span className="KnickKnackDrawer__meter" aria-hidden="true">
            {LUCK_TIERS.map((tier, i) => (i <= LUCK_TIERS.indexOf(luck) ? "■" : "□")).join("")}
          </span>
        </span>
      )}
      <button
        type="button"
        className="KnickKnackDrawer__helpToggle"
        aria-label="About the drawer"
        aria-expanded={helpOpen}
        aria-controls={helpId}
        onClick={() => setHelpOpen((open) => !open)}
      >
        <Icon type="question" size={18} />
      </button>
    </div>
  );

  const help = helpOpen && (
    <p id={helpId} className="KnickKnackDrawer__help">
      {KNICK_KNACK_HELP}
    </p>
  );

  const contents = (
    <div className="KnickKnackDrawer__box">
      {kept.length > 0 ? (
        <ul className="KnickKnackDrawer__items">
          {kept.map(({ item, count }) => {
            const canGive = giftable.has(item);
            return (
              <li key={item}>
                <KnickKnackTile
                  item={item}
                  count={count}
                  className="KnickKnackDrawer__item"
                  // Giving to someone: what can't be given stays put, and says why; the
                  // rest goes straight to giving it.
                  state={givingTo && !canGive ? "disabled" : undefined}
                  reason="Knick-knacks that come with an achievement stay with whoever earned them."
                  onClick={() => (givingTo ? setGiving(item) : setViewing({ item, count }))}
                />
              </li>
            );
          })}
        </ul>
      ) : (
        !isLoading &&
        !gifts.length && (
          <p className="KnickKnackDrawer__empty">
            Nothing in here yet. The budget buddies are keeping an eye out~
          </p>
        )
      )}
      {kept.length > 0 && !givingTo && (
        <p className="KnickKnackDrawer__hint">
          {giftable.size > 0
            ? "tap a knick-knack to look closer, or to give one to a friend"
            : "tap a knick-knack to look closer"}
        </p>
      )}
      {luckRow}
      {help}
    </div>
  );

  return (
    <section
      id="knickknacks"
      className="Dashboard__section KnickKnackDrawer"
      aria-labelledby="dashboard-drawer"
    >
      {wide ? (
        <SectionLabel id="dashboard-drawer" aside={seeAll || undefined}>
          knick-knack drawer
        </SectionLabel>
      ) : (
        <h2 id="dashboard-drawer" className="sr-only">
          knick-knack drawer
        </h2>
      )}
      {givingTo && (
        <div className="KnickKnackDrawer__givingTo" role="status">
          <Icon type="gift" size={16} />
          <span className="KnickKnackDrawer__givingTo__text keep-case">
            {giftable.size
              ? `pick something to give to ${givingToName}`
              : `you don't have anything to give ${givingToName} yet`}
          </span>
          <button
            type="button"
            className="KnickKnackDrawer__givingTo__cancel"
            onClick={stopGivingTo}
          >
            cancel
          </button>
        </div>
      )}
      {/* Fresh news stays out of the fold: it's what's waiting for you. */}
      {/* While giving, they wait: the banner is the one thing to answer. */}
      {!givingTo && (waiting.length > 0 || gifts.length > 0) && (
        <div className="KnickKnackDrawer__alerts">
          {waiting.length > 0 && (
            <FreshNotice
              className="KnickKnackDrawer__alert keep-case"
              onClick={() => setReveal({ queue: waiting, at: 0 })}
            >
              your budget buddy has {waiting.length > 1 ? `${waiting.length} things` : "something"}{" "}
              to show you
            </FreshNotice>
          )}
          {gifts.map((gift) => (
            <FreshNotice
              key={gift.id}
              className="KnickKnackDrawer__alert keep-case"
              onClick={() => setReveal({ queue: [gift], at: 0 })}
            >
              {giverName(gift.giftedBy)} has sent you something!
            </FreshNotice>
          ))}
        </div>
      )}
      {wide ? (
        contents
      ) : (
        <Disclosure
          className="KnickKnackDrawer__fold"
          title={<strong>knick-knack drawer</strong>}
          aside={seeAll || undefined}
          open={unfolded}
          onToggle={toggleFold}
        >
          {contents}
        </Disclosure>
      )}
      {collectionOpen && (
        <KnickKnackCollection
          {...collection}
          onView={(item, slot) =>
            setViewing(
              slot.state === "kept"
                ? { item, count: slot.count }
                : { item, hadOnce: slot.state === "hadOnce" },
            )
          }
          onClose={() => setCollectionOpen(false)}
        />
      )}
      {viewing && (
        <KnickKnackDetails
          item={viewing.item}
          count={viewing.count}
          hadOnce={viewing.hadOnce}
          stays={!viewing.hadOnce && stays(viewing.item)}
          onGive={
            !viewing.hadOnce && giftable.has(viewing.item)
              ? () => {
                  setViewing(null);
                  setGiving(viewing.item);
                }
              : undefined
          }
          onClose={() => setViewing(null)}
        />
      )}
      {giving && (
        <GiftModal
          item={giving}
          toUserDocId={givingTo ?? undefined}
          onClose={() => setGiving(null)}
          onGiven={givingTo ? stopGivingTo : undefined}
        />
      )}
      {teaser && gifts.length > 0 && !reveal && (
        <GiftTeaser
          givers={teaserGivers}
          count={gifts.length}
          onUnwrap={() => closeTeaser("unwrap")}
          onClose={() => closeTeaser("close")}
        />
      )}
      {reveal && user?.id && (
        <KnickKnackReveal
          userDocId={user.id}
          find={reveal.queue[reveal.at]}
          fromName={
            reveal.queue[reveal.at].source === "gift"
              ? giverName(reveal.queue[reveal.at].giftedBy)
              : undefined
          }
          remaining={reveal.queue.length - reveal.at - 1}
          onNext={() => setReveal({ ...reveal, at: reveal.at + 1 })}
          onClose={() => setReveal(null)}
        />
      )}
    </section>
  );
};

export default KnickKnackDrawer;
