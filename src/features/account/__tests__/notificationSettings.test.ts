import { describe, it, expect } from "vite-plus/test";
import {
  channelOf,
  channelPatch,
  channelsFor,
  emailedTypeCount,
  NOTIFICATION_SETTING_GROUPS,
  notificationsSummary,
} from "../notificationSettings";
import { NOTIFICATION_PREF_DEFAULTS } from "@/utils/notificationTypes";

describe("notification settings", () => {
  it("lists every preference key exactly once, leaving out the user's own actions", () => {
    const keys = NOTIFICATION_SETTING_GROUPS.flatMap((g) => g.keys);
    expect(new Set(keys).size).toBe(keys.length);
    const own = ["log_created", "log_joined"];
    expect([...keys].sort()).toEqual(
      Object.keys(NOTIFICATION_PREF_DEFAULTS)
        .filter((key) => !own.includes(key))
        .sort(),
    );
  });

  it("offers email only for types that can be emailed", () => {
    expect(channelsFor("comment")).toEqual(["email", "push", "off"]);
    expect(channelsFor("budget_category")).toEqual(["push", "off"]);
  });

  it("reads each row from the prefs, falling back to defaults", () => {
    expect(channelOf(undefined, "log_ending")).toBe("email");
    expect(channelOf(undefined, "comment")).toBe("push");
    expect(channelOf(undefined, "budget_category")).toBe("off");
    expect(channelOf({ emailPrefs: { comment: true } }, "comment")).toBe("email");
    expect(channelOf({ notificationPrefs: { log_ending: false } }, "log_ending")).toBe("off");
    // Pausing email has its own switch; the rows keep showing the chosen channel.
    expect(channelOf({ emailPaused: true }, "log_ending")).toBe("email");
  });

  it("writes one dotted key per pref", () => {
    expect(channelPatch("comment", "email")).toEqual({
      "notificationPrefs.comment": true,
      "emailPrefs.comment": true,
    });
    expect(channelPatch("log_ending", "push")).toEqual({
      "notificationPrefs.log_ending": true,
      "emailPrefs.log_ending": false,
    });
    expect(channelPatch("comment", "off")).toEqual({ "notificationPrefs.comment": false });
    expect(channelPatch("budget_category", "push")).toEqual({
      "notificationPrefs.budget_category": true,
    });
  });

  it("summarises the drawer", () => {
    expect(emailedTypeCount(undefined)).toBe(10);
    expect(notificationsSummary(undefined)).toBe("daily email · 10 types");
    expect(notificationsSummary({ emailPaused: true })).toBe("email paused");
    expect(
      notificationsSummary({
        emailPrefs: {
          log_ending: false,
          log_ended: false,
          budget_exceeded: false,
          log_invite: false,
          sublog_counted: false,
          payment_recorded: false,
          log_summary_ready: false,
          goal_ended: false,
          circle_invite: false,
        },
      }),
    ).toBe("daily email · 1 type");
    expect(
      notificationsSummary({
        emailPrefs: {
          log_ending: false,
          log_ended: false,
          budget_exceeded: false,
          friend_request: false,
          log_invite: false,
          sublog_counted: false,
          payment_recorded: false,
          log_summary_ready: false,
          goal_ended: false,
          circle_invite: false,
        },
      }),
    ).toBe("push only");
  });
});
