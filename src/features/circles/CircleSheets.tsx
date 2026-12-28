import { useState } from "react";
import { Link } from "react-router-dom";

import Button from "@/components/Button";
import Field from "@/components/Field";
import Modal from "@/components/Modal";
import FriendPicker from "@/features/invites/FriendPicker";
import { CHEERS } from "@/features/nudges/cheers";
import type { Circle, CircleMessage } from "@/types/circle";
import {
  MAX_CIRCLE_LABEL,
  MAX_CIRCLE_MEMBERS,
  MAX_CIRCLE_TITLE,
} from "../../../functions/src/circlePlan";
import { CIRCLE_REACTIONS } from "./circleFeed";

export type CircleSheet =
  | { kind: "menu" }
  | { kind: "message"; message: CircleMessage }
  | { kind: "cheer"; to?: string }
  | { kind: "invite" }
  | { kind: "label" }
  | { kind: "rename" }
  | { kind: "leave" };

type CircleSheetsProps = {
  sheet: CircleSheet;
  circle: Circle;
  me: { uid: string; userDocId: string };
  myLabel: string;
  /** Names by user doc id ("…" while loading). */
  nameOf: (userDocId: string) => string;
  busy?: boolean;
  onClose: () => void;
  onOpen: (sheet: CircleSheet) => void;
  onReact: (messageId: string, reaction: string | null) => void;
  onDelete: (messageId: string) => void;
  onCheer: (cheer: string, to: string) => void;
  onInvite: (friendIds: string[]) => void;
  onLabel: (label: string) => void;
  onRename: (title: string) => void;
  onLeave: () => void;
};

/**
 * The circle page's sheets (mockups: CircleMenus): a message's (react, cheer its author
 * on, delete your own), the ⋯ menu, cheering someone on, inviting friends, your label,
 * renaming (the creator's) and leaving.
 */
export const CircleSheets = ({
  sheet,
  circle,
  me,
  myLabel,
  nameOf,
  busy,
  onClose,
  onOpen,
  onReact,
  onDelete,
  onCheer,
  onInvite,
  onLabel,
  onRename,
  onLeave,
}: CircleSheetsProps) => {
  const others = circle.members.filter((id) => id !== me.userDocId);
  switch (sheet.kind) {
    case "message": {
      const m = sheet.message;
      const mine = m.authorDocId === me.userDocId;
      const who = nameOf(m.authorDocId);
      const myReaction = m.reactions?.[me.uid];
      return (
        <Modal isOpen onClose={onClose} disabled={busy} className="CircleSheet">
          <Modal.Header title={mine ? "your message" : `${who}'s message`} />
          <Modal.Body>
            <div className="CircleSheet__reactions" role="group" aria-label="React">
              {CIRCLE_REACTIONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={myReaction === r}
                  className="CircleSheet__reaction"
                  onClick={() => {
                    onReact(m.id, myReaction === r ? null : r);
                    onClose();
                  }}
                >
                  {r}
                </button>
              ))}
            </div>
            <div className="CircleSheet__rows">
              {!mine && circle.members.includes(m.authorDocId) && (
                <button
                  type="button"
                  className="CircleSheet__row"
                  onClick={() => onOpen({ kind: "cheer", to: m.authorDocId })}
                >
                  cheer {who} on…
                </button>
              )}
              {mine && (
                <button
                  type="button"
                  className="CircleSheet__row CircleSheet__row--strong"
                  disabled={busy}
                  onClick={() => onDelete(m.id)}
                >
                  delete this message
                </button>
              )}
            </div>
          </Modal.Body>
        </Modal>
      );
    }

    case "cheer":
      return (
        <CheerSheet
          others={others}
          initialTo={sheet.to}
          nameOf={nameOf}
          busy={busy}
          onClose={onClose}
          onCheer={onCheer}
        />
      );

    case "menu": {
      const isCreator = circle.createdBy === me.userDocId;
      const full = circle.members.length >= MAX_CIRCLE_MEMBERS;
      return (
        <Modal isOpen onClose={onClose} className="CircleSheet">
          <Modal.Header title={<span className="keep-case">{circle.title}</span>} />
          <Modal.Body>
            <div className="CircleSheet__rows">
              <button
                type="button"
                className="CircleSheet__row"
                disabled={full}
                onClick={() => onOpen({ kind: "invite" })}
              >
                <span>invite friends</span>
                <span className="CircleSheet__aside">
                  {circle.members.length} of {MAX_CIRCLE_MEMBERS}
                </span>
              </button>
              <button
                type="button"
                className="CircleSheet__row"
                onClick={() => onOpen({ kind: "label" })}
              >
                change what others see
              </button>
              <Link to="/goals" className="CircleSheet__row">
                see my goal
              </Link>
              {isCreator && (
                <button
                  type="button"
                  className="CircleSheet__row"
                  onClick={() => onOpen({ kind: "rename" })}
                >
                  rename circle
                </button>
              )}
              <button
                type="button"
                className="CircleSheet__row CircleSheet__row--strong"
                onClick={() => onOpen({ kind: "leave" })}
              >
                leave circle
              </button>
            </div>
            <p className="CircleSheet__note">
              Leaving keeps your goal as a private one and takes your % and label out of the circle;
              your messages stay, under your name.
            </p>
          </Modal.Body>
        </Modal>
      );
    }

    case "invite":
      return (
        <InviteSheet
          circle={circle}
          busy={busy}
          onClose={onClose}
          onBack={() => onOpen({ kind: "menu" })}
          onInvite={onInvite}
        />
      );

    case "label":
      return (
        <TextSheet
          title="what others see"
          label="a label for your goal"
          initial={myLabel}
          max={MAX_CIRCLE_LABEL}
          hint="In your words, and as vague as you like. Only this and your % are shown."
          busy={busy}
          onClose={onClose}
          onBack={() => onOpen({ kind: "menu" })}
          onSave={onLabel}
        />
      );

    case "rename":
      return (
        <TextSheet
          title="rename circle"
          label="its name"
          initial={circle.title}
          max={MAX_CIRCLE_TITLE}
          hint="Everyone in it sees the new name."
          busy={busy}
          onClose={onClose}
          onBack={() => onOpen({ kind: "menu" })}
          onSave={onRename}
        />
      );

    case "leave":
      return (
        <Modal isOpen onClose={onClose} disabled={busy} className="CircleSheet">
          <Modal.Header
            title="leave this circle?"
            back={{ label: "the menu", onClick: () => onOpen({ kind: "menu" }) }}
          />
          <Modal.Body>
            <p>
              Your goal carries on as a private one. The others stop seeing your % and label; what
              you said stays, under your name. To come back you'd need a new invite.
            </p>
          </Modal.Body>
          <Modal.Actions>
            <Modal.CancelButton text="stay" />
            <Button text="leave" variant="danger" disabled={busy} onClick={onLeave} />
          </Modal.Actions>
        </Modal>
      );
  }
};

const CheerSheet = ({
  others,
  initialTo,
  nameOf,
  busy,
  onClose,
  onCheer,
}: {
  others: string[];
  initialTo?: string;
  nameOf: (id: string) => string;
  busy?: boolean;
  onClose: () => void;
  onCheer: (cheer: string, to: string) => void;
}) => {
  const [to, setTo] = useState<string>(initialTo ?? (others.length === 1 ? others[0] : "all"));
  return (
    <Modal isOpen onClose={onClose} disabled={busy} className="CircleSheet">
      <Modal.Header title="cheer someone on" />
      <Modal.Body>
        <div role="radiogroup" aria-label="Who to cheer" className="CircleSheet__whos">
          {[...others, ...(others.length > 1 ? ["all"] : [])].map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={to === id}
              className="CircleSheet__who"
              onClick={() => setTo(id)}
            >
              {id === "all" ? "everyone" : nameOf(id)}
            </button>
          ))}
        </div>
        {others.length === 0 ? (
          <p className="CircleSheet__note">No one else is in it yet. Invite a friend first.</p>
        ) : (
          <div className="CircleSheet__cheers">
            {CHEERS.map((c) => (
              <button
                key={c.key}
                type="button"
                className="CircleSheet__cheer"
                disabled={busy}
                onClick={() => onCheer(c.key, to)}
              >
                {c.text}
              </button>
            ))}
          </div>
        )}
        <p className="CircleSheet__note">
          The same cheers as friend pokes. A cheer lands in the talk as one line.
        </p>
      </Modal.Body>
    </Modal>
  );
};

const InviteSheet = ({
  circle,
  busy,
  onClose,
  onBack,
  onInvite,
}: {
  circle: Circle;
  busy?: boolean;
  onClose: () => void;
  onBack: () => void;
  onInvite: (friendIds: string[]) => void;
}) => {
  const [picked, setPicked] = useState<string[]>([]);
  const free = MAX_CIRCLE_MEMBERS - circle.members.length;
  return (
    <Modal isOpen onClose={onClose} disabled={busy} className="CircleSheet">
      <Modal.Header title="invite friends" back={{ label: "the menu", onClick: onBack }} />
      <Modal.Body>
        <FriendPicker
          selected={picked}
          onChange={setPicked}
          excludeIds={circle.members}
          max={free}
        />
        <p className="CircleSheet__note">
          {free} {free === 1 ? "spot" : "spots"} left. Each friend joins with a goal of their own.
        </p>
      </Modal.Body>
      <Modal.Actions>
        <Modal.CancelButton />
        <Button
          text={picked.length ? `invite ${picked.length}` : "invite"}
          disabled={!picked.length || busy}
          onClick={() => onInvite(picked)}
        />
      </Modal.Actions>
    </Modal>
  );
};

const TextSheet = ({
  title,
  label,
  initial,
  max,
  hint,
  busy,
  onClose,
  onBack,
  onSave,
}: {
  title: string;
  label: string;
  initial: string;
  max: number;
  hint: string;
  busy?: boolean;
  onClose: () => void;
  onBack: () => void;
  onSave: (value: string) => void;
}) => {
  const [value, setValue] = useState(initial);
  const clean = value.replace(/\s+/g, " ").trim();
  const ok = clean.length > 0 && clean.length <= max && clean !== initial;
  return (
    <Modal isOpen onClose={onClose} disabled={busy} className="CircleSheet">
      <Modal.Header title={title} back={{ label: "the menu", onClick: onBack }} />
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ok && !busy) onSave(clean);
        }}
      >
        <Modal.Body>
          <Field
            label={label}
            value={value}
            maxLength={max}
            onChange={(e) => setValue(e.target.value)}
            autoComplete="off"
            hint={hint}
            className="keep-case"
          />
        </Modal.Body>
        <Modal.Actions>
          <Modal.CancelButton />
          <Button text="save" disabled={!ok || busy} onClick={() => onSave(clean)} />
        </Modal.Actions>
      </form>
    </Modal>
  );
};
