import Switch from "@/components/Switch";

/** The switch above the stats graphs; shown only when the period has payments. */
export const PaymentsSwitch = ({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (shown: boolean) => void;
}) => (
  <Switch
    className="LedgerStats__fixed"
    label="loans & paybacks in graphs"
    hint={
      checked
        ? "Money you lent or paid back counts in the graphs below; paybacks you got come off them."
        : "The graphs below leave out loans and paybacks. Totals and budgets still count them."
    }
    checked={checked}
    onChange={onChange}
  />
);

export default PaymentsSwitch;
