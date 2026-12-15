import Switch from "@/components/Switch";

/**
 * The switch above the stats graphs, for fixed costs and one-offs together: shown only
 * when the log has fixed categories or the period has one-offs, and named for those it has.
 */
export const FixedCostsSwitch = ({
  checked,
  onChange,
  fixed = true,
  oneOffs = false,
}: {
  checked: boolean;
  onChange: (shown: boolean) => void;
  /** The log has fixed categories. */
  fixed?: boolean;
  /** The period has one-offs. */
  oneOffs?: boolean;
}) => {
  const both = fixed && oneOffs;
  const name = both ? "fixed costs & one-offs" : oneOffs ? "one-offs" : "fixed costs";
  const what = both ? "rent, bills and one-offs" : oneOffs ? "one-offs" : "rent and bills";
  return (
    <Switch
      className="LedgerStats__fixed"
      label={`${name} in graphs`}
      hint={
        checked
          ? `${what[0].toUpperCase()}${what.slice(1)} count in the graphs below.`
          : // Budgets count fixed costs but never one-offs.
            `The graphs below leave out ${what}. ${oneOffs ? "Totals" : "Totals and budgets"} still count them.`
      }
      checked={checked}
      onChange={onChange}
    />
  );
};

export default FixedCostsSwitch;
