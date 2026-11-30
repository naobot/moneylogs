import cx from "classnames";

import Icon from "./Icon";
import "./Snackbar.scss";

interface Toast {
  id: string;
  message: string;
  variant: "error" | "success";
  timestamp: Date;
}

interface SnackbarProps {
  toasts: Toast[];
  onRemove: (id: string) => void;
}

/**
 * Toasts (design-system Snackbar, 2026-11 audit): a sentence that floats in after
 * something happened, on the floating layer (paper, shadow-float), never blocking the
 * page. Success is a 2px frame and a ✓; an error is a 3px frame and the warning icon,
 * announced as an alert. Each has a ×. Phones stack them at the bottom; wide screens put
 * them bottom-left, away from the buddy.
 */
export const Snackbar = ({ toasts, onRemove }: SnackbarProps) => {
  if (toasts.length === 0) return null;
  return (
    <div className="Snackbar">
      {toasts.map((toast) => {
        const error = toast.variant === "error";
        return (
          <div
            key={toast.id}
            role={error ? "alert" : "status"}
            className={cx("Snackbar__item", { "Snackbar__item--error": error })}
          >
            <span className="Snackbar__mark" aria-hidden="true">
              {error ? <Icon type="warning" size={18} /> : "✓"}
            </span>
            <span className="Snackbar__message">{toast.message}</span>
            <button
              type="button"
              className="Snackbar__close"
              aria-label="Close"
              onClick={() => onRemove(toast.id)}
            >
              ×
            </button>
          </div>
        );
      })}
    </div>
  );
};
