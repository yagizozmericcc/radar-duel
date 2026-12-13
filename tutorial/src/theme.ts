export const C = {
  bg: "#02060c",
  zama: "#ffd208",
  zamaDeep: "#9a7d00",
  ink: "#0b0b0b",
  text: "#e7f4fa",
  dim: "#8ba6b5",
  faint: "#56707e",
  green: "#3ee6a8",
  red: "#ff4d6a",
  signal: "#ffb648",
  clear: "#2fbf8a",
  pending: "#4fa8ff",
  stroke: "rgba(140, 220, 255, 0.14)",
};

export const F = {
  display: '"Archivo", "Inter", sans-serif',
  label: '"Chakra Petch", "Inter", sans-serif',
  body: '"Inter", system-ui, sans-serif',
  mono: 'ui-monospace, "SF Mono", Menlo, monospace',
};

/** Shared wordmark style: Archivo expanded, uppercase. */
export const heading = (size: number) =>
  ({
    fontFamily: F.display,
    fontWeight: 900,
    fontStretch: "125%",
    fontSize: size,
    lineHeight: 0.95,
    textTransform: "uppercase",
    letterSpacing: "-0.01em",
  }) as const;
