import { useState, useCallback } from "react";
import { noteErrorToastShown } from "@/utils/errorToast";

export type ToastVariant = "error" | "success";

interface Toast {
  id: string;
  message: string;
  variant: ToastVariant;
  timestamp: Date;
}

const DISMISS_MS = 4000;
/** Toasts stack (2026-11 audit); past this many, the oldest goes. */
export const MAX_TOASTS = 3;

let nextId = 0;

export const useToast = () => {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const showToast = useCallback(
    (message: string = "An error has occurred", variant: ToastVariant = "error") => {
      if (variant === "error") noteErrorToastShown();
      nextId += 1;
      const id = `${Date.now()}-${nextId}`;
      setToasts((prev) =>
        [...prev, { id, message, variant, timestamp: new Date() }].slice(-MAX_TOASTS),
      );

      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, DISMISS_MS);
    },
    [],
  );

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return { toasts, showToast, removeToast };
};
