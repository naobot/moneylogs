import { describe, it, expect } from "vite-plus/test";
import dayjs from "@/utils/configuredDayjs";
import { DEFAULT_DISPLAY_PREFS } from "@/utils/displayPrefs";
import { shortAgo } from "../shortAgo";

const now = dayjs("2026-11-26T19:00:00"); // a thursday
const ago = (iso: string) => shortAgo(dayjs(iso), now, DEFAULT_DISPLAY_PREFS);

describe("shortAgo", () => {
  it("counts minutes, then hours, through today", () => {
    expect(ago("2026-11-26T18:59:40")).toBe("now");
    expect(ago("2026-11-26T18:48:00")).toBe("12m");
    expect(ago("2026-11-26T16:00:00")).toBe("3h");
    expect(ago("2026-11-26T00:10:00")).toBe("18h");
  });

  it("says yesterday, then the weekday within the week", () => {
    expect(ago("2026-11-25T23:30:00")).toBe("yesterday");
    expect(ago("2026-11-23T09:00:00")).toBe("mon");
    expect(ago("2026-11-20T09:00:00")).toBe("fri");
  });

  it("gives the short date after a week", () => {
    expect(ago("2026-11-19T09:00:00")).toBe("19 Nov");
  });

  it("never says the future", () => {
    expect(ago("2026-11-26T19:05:00")).toBe("now");
  });
});
