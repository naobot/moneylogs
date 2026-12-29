import Segmented from "@/components/Segmented";
import { InlineSelect } from "@/components/Select";
import useMediaQuery from "@/hooks/useMediaQuery";
import { PHONE_QUERY } from "@/utils/mediaQueries";

type SectionTabsProps<Id extends string> = {
  value: Id;
  options: ReadonlyArray<{ id: Id; label: string }>;
  onChange: (id: Id) => void;
  "aria-label": string;
};

/**
 * A stats section's view choice, at its label's right (day by day's graph type, the
 * categories' sort): sub tabs where there's room, an inline `amount ▾` select on phones,
 * where tabs beside the name crowded it (PR #479 review).
 */
const SectionTabs = <Id extends string>({
  value,
  options,
  onChange,
  "aria-label": ariaLabel,
}: SectionTabsProps<Id>) => {
  const phone = useMediaQuery(PHONE_QUERY);
  if (phone) {
    return (
      <InlineSelect
        aria-label={ariaLabel}
        value={value}
        options={options.map((o) => ({ value: o.id, label: o.label }))}
        onChange={(v) => onChange(v as Id)}
        className="SectionTabs SectionTabs--select"
      />
    );
  }
  return (
    <Segmented
      weight="sub"
      aria-label={ariaLabel}
      value={value}
      options={options}
      onChange={onChange}
      className="SectionTabs"
    />
  );
};

export default SectionTabs;
