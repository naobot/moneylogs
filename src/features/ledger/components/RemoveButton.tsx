/**
 * A bare × beside a budget amount that removes it straight away (a monthly total, a
 * category's budget in one currency). 44px to tap; the glyph alone shows.
 */
export const RemoveButton = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button type="button" className="RemoveButton" aria-label={label} title={label} onClick={onClick}>
    <span aria-hidden="true">×</span>
  </button>
);

export default RemoveButton;
