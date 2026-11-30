// Reference dataviz palette (validated categorical order; light and dark steps).
export type Mode = "light" | "dark";

export const SERIES: Record<Mode, string[]> = {
  light: ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"],
  dark: ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181", "#0ca30c", "#9085e9", "#e66767"],
};

export const CHROME: Record<
  Mode,
  { surface: string; text: string; secondary: string; muted: string; grid: string; axis: string }
> = {
  light: {
    surface: "#fcfcfb", text: "#0b0b0b", secondary: "#52514e", muted: "#898781",
    grid: "#e1e0d9", axis: "#c3c2b7",
  },
  dark: {
    surface: "#1a1a19", text: "#f0efec", secondary: "#c3c2b7", muted: "#898781",
    grid: "#2c2c2a", axis: "#383835",
  },
};

// Diverging pair for above/below trend: red (stretched) vs blue (cheap).
export const DIVERGING: Record<Mode, { over: string; under: string }> = {
  light: { over: "#e34948", under: "#2a78d6" },
  dark: { over: "#e66767", under: "#3987e5" },
};

/** Slot 0 is reserved for the indicator; overlays take slots 1..7. */
export const MAX_OVERLAYS = 7;

export function seriesColor(mode: Mode, slot: number): string {
  return SERIES[mode][slot % SERIES[mode].length];
}

export function withAlpha(hex: string, alpha: number): string {
  const a = Math.round(alpha * 255).toString(16).padStart(2, "0");
  return `${hex}${a}`;
}
