import { describe, it, expect } from "vite-plus/test";
import { Snackbar } from "@/components/ToastContainer";
import { useVisualHarness } from "@/test/visual";
import type { ToastVariant } from "@/hooks/useToast";

const at = new Date("2026-11-17T09:00:00Z");

// Toasts float at the bottom of the screen (bottom-left on wide), stacking.
const toast = (message: string, variant: ToastVariant) => (
  <Snackbar toasts={[{ id: "1", message, variant, timestamp: at }]} onRemove={() => {}} />
);

const LONG =
  "Couldn't send the gift. Your friend's shelf is full, so try again after they make room.";

describe("Snackbar (visual)", () => {
  const v = useVisualHarness();

  it("renders an error toast", async () => {
    v.render(toast("Couldn't save your post. Try again.", "error"));

    expect(v.container.querySelector("[role=alert]")).not.toBeNull();
    expect(v.container.querySelector(".Snackbar__close")).toHaveAccessibleName("Close");
    await v.snapshot("snackbar error");
  });

  it("renders a success toast", async () => {
    v.render(toast("Log archived.", "success"));

    expect(v.container.querySelector("[role=status]")).not.toBeNull();
    await v.snapshot("snackbar success");
  });

  it("wraps a long message inside the card", async () => {
    v.render(toast(LONG, "error"));

    await v.sizes("snackbar long message");
  });

  it("stacks toasts at the bottom", async () => {
    v.render(
      <Snackbar
        toasts={[
          { id: "1", message: "Sent to mika: “proud of you”", variant: "success", timestamp: at },
          { id: "2", message: "You're friends now", variant: "success", timestamp: at },
          {
            id: "3",
            message: "Couldn't save that. Please try again.",
            variant: "error",
            timestamp: at,
          },
        ]}
        onRemove={() => {}}
      />,
    );
    await v.sizes("snackbar stack");
  });

  it("puts them bottom-left on wide screens", async () => {
    await v.viewport({ width: 1440, height: 900 });
    v.render(toast("Log archived.", "success"));
    await v.settled();
    const item = v.container.querySelector(".Snackbar__item")!.getBoundingClientRect();
    expect(item.left).toBe(16);
    await v.snapshot("snackbar · wide");
  });

  it("renders both variants in night shift", async () => {
    v.night();

    v.render(toast("Couldn't save your post. Try again.", "error"));
    await v.snapshot("snackbar error night");

    v.render(toast("Log archived.", "success"));
    await v.snapshot("snackbar success night");
  });
});
