// Single source of truth for clock styles shared by validation, settings and
// catalog copy. Card clocks are a subset of the full style list.
export const CLOCK_STYLES = [
  "welfare",
  "mond",
  "insideDream",
  "simple",
  "largeDate",
  "analogClassic",
  "digitalCard",
  "analogMinimal",
  "analogSquare",
  "cityCard",
];
export const CLOCK_CARD_STYLES = [
  "analogClassic",
  "digitalCard",
  "analogMinimal",
  "analogSquare",
  "cityCard",
];
export const CLOCK_BAR_STYLE_COUNT = CLOCK_STYLES.length - CLOCK_CARD_STYLES.length;
