import { useEffect, useRef, useState } from "react";
import Button from "@/components/Button";
import { copyText } from "@/platform";
import { ShareContent, track } from "@/utils/analytics";
import "./Field.scss";

type CopyFieldProps = {
  value: string;
  /** Names the field: "Invite link". */
  "aria-label": string;
  /** What's being shared, for the `share` analytics event; omit to not count copies. */
  shareContent?: ShareContent;
  className?: string;
};

/**
 * Something to copy (2026-11 audit): a read-only field (solid: there's nothing to type)
 * with a copy button beside it, which says "copied" for a moment. Focusing the field
 * selects it, so it can still be copied by hand if the clipboard refuses.
 */
const CopyField = ({ value, "aria-label": ariaLabel, shareContent, className }: CopyFieldProps) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);

  const copy = () => {
    inputRef.current?.select();
    void copyText(value);
    if (shareContent) track("share", { method: "copy", content_type: shareContent });
    setCopied(true);
  };

  return (
    <div className={["CopyField", className].filter(Boolean).join(" ")}>
      <span className="Field CopyField__field">
        <span className="Field__box Field__box--chosen">
          <input
            ref={inputRef}
            className="Field__input CopyField__input"
            value={value}
            readOnly
            aria-label={ariaLabel}
            onFocus={(e) => e.target.select()}
          />
        </span>
      </span>
      <Button
        className="CopyField__copy"
        text={copied ? "copied" : "copy"}
        size="sm"
        variant="secondary"
        onClick={copy}
      />
      <span className="sr-only" role="status">
        {copied ? "Copied" : ""}
      </span>
    </div>
  );
};

export default CopyField;
