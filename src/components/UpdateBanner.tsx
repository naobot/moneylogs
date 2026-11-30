import Button from "./Button";

interface UpdateBannerProps {
  onRefresh: () => void;
  onDismiss: () => void;
}

/**
 * "A new version is available" (2026-11 audit): fresh news, so the 4px left edge on a 1px
 * frame, under the nav. One action, Refresh; the × puts it away for this visit. Shown by
 * App when useAppVersionRefresh finds a newer deploy on a long-idle tab.
 */
const UpdateBanner = ({ onRefresh, onDismiss }: UpdateBannerProps) => {
  return (
    <div className="UpdateBanner" role="status">
      <span className="UpdateBanner__text">A new version is available.</span>
      <Button text="Refresh" size="sm" variant="primary" onClick={onRefresh} />
      <button
        type="button"
        className="UpdateBanner__dismiss"
        aria-label="Dismiss"
        onClick={onDismiss}
      >
        ×
      </button>
    </div>
  );
};

export default UpdateBanner;
