import { ReactNode } from "react";
import { LoadingDots } from "@/components/LoadingDots";

import Button from "@/components/Button";
import Icon from "@/components/Icon";
import Modal from "@/components/Modal";
import { MEDIUM_UP_QUERY } from "@/utils/mediaQueries";

/** List and detail side by side from here up; keep in sync with $breakpoint-md. */
export const WIDE_QUERY = MEDIUM_UP_QUERY;

/**
 * The Categories window's body: on wide screens the list and the open item's detail
 * side by side; on phones the list, or (once a row is tapped) the detail. The way back
 * to the list is in the window's header (HeaderBack).
 */
export const ListDetail = ({
  wide,
  list,
  detail,
}: {
  wide: boolean;
  list: ReactNode;
  /** The open item's detail, or null when none is open. */
  detail: ReactNode;
}) => {
  if (wide) {
    return (
      <div className="CategoryManager__panes">
        {list}
        <div className="CategoryManager__detailPane">{detail}</div>
      </div>
    );
  }
  if (!detail) return <>{list}</>;
  return <div className="CategoryManager__detailPane">{detail}</div>;
};

/** "‹ back" at the right of a window's black header bar: from a detail to its list. */
export const HeaderBack = ({ listName, onBack }: { listName: string; onBack: () => void }) => (
  <button type="button" className="HeaderBack" aria-label={`Back to ${listName}`} onClick={onBack}>
    <Icon type="caret" size={16} fill="white" />
    back
  </button>
);

/**
 * The footer of a save-as-you-go window: "saving automatically…" while a write is in
 * flight (nothing otherwise), back to the list when a detail is open on phones, and
 * Done.
 */
export const AutosaveActions = ({
  isSaving,
  onDone,
  onBack,
}: {
  isSaving: boolean;
  onDone: () => void;
  /** Back to the list, when a detail is open on phones. */
  onBack?: () => void;
}) => (
  <Modal.Actions>
    {/* Always present (empty when idle) so the change is announced. */}
    <small className="CategoryManager__status" role="status">
      {isSaving && (
        <>
          saving automatically
          <LoadingDots label="" />
        </>
      )}
    </small>
    {onBack && <Button text="back" variant="secondary" onClick={onBack} />}
    <Button text="Done" variant="primary" onClick={onDone} />
  </Modal.Actions>
);

export default ListDetail;
