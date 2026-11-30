import Switch from "@/components/Switch";

/** The switch above the stats graphs; shown only when the log has fixed categories. */
export const FixedCostsSwitch = ({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (shown: boolean) => void;
}) => (
  <Switch
    className="LedgerStats__fixed"
    label="fixed costs in graphs"
    hint={
      checked
        ? "Rent and bills count in the graphs below."
        : "The graphs below leave out rent and bills. Totals and budgets still count them."
    }
    checked={checked}
    onChange={onChange}
  />
);

export default FixedCostsSwitch;
