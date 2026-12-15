/**
 * Wide screens worked with a mouse: tighter than phones, whose roominess is for fingers.
 * Mirrors `$wide-mouse` in src/constants.scss; keep the two in step.
 */
export const WIDE_MOUSE_QUERY = "(min-width: 768px) and (pointer: fine)";

/**
 * Where the medium layouts (sidebar · main · aside) begin. Mirrors `$breakpoint-md` in
 * src/constants.scss; keep the two in step.
 */
export const BREAKPOINT_MD = 1000;

/** At or past md: the side columns show. */
export const MEDIUM_UP_QUERY = `(min-width: ${BREAKPOINT_MD}px)`;

/**
 * One pixel past md, for a component that must agree with a stylesheet stacking the
 * page at `max-width: md` (the two would both match at exactly md).
 */
export const COLUMNS_QUERY = `(min-width: ${BREAKPOINT_MD + 1}px)`;

/** A phone: up to sm. Mirrors `$breakpoint-sm` in src/constants.scss; keep the two in step. */
export const PHONE_QUERY = "(max-width: 600px)";
