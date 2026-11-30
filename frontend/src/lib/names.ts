// Friendly names for indices and derived series; plain tickers fall back to the symbol.
const NAMES: Record<string, string> = {
  "^GSPC": "S&P 500",
  "^DJI": "Dow Jones",
  "^IXIC": "Nasdaq Composite",
  "^NDX": "Nasdaq 100",
  "^RUT": "Russell 2000",
  "^VIX": "VIX",
  SP500TR: "S&P 500 Total Return",
  SP500REAL: "S&P 500 Real Total Return",
  CAPE: "Shiller CAPE",
};

export function displayName(symbol: string): string {
  return NAMES[symbol.toUpperCase()] ?? symbol.toUpperCase();
}

/** True when the friendly name differs from the ticker (show the ticker as a secondary hint). */
export function hasFriendlyName(symbol: string): boolean {
  return symbol.toUpperCase() in NAMES;
}
