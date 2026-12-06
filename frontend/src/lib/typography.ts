export type FontFamilyPreference = "vazirmatn" | "yekan";
export type FontWeightPreference = "light" | "normal" | "heavy";

export const FONT_FAMILY_STORAGE_KEY = "elinor-font-family";
export const FONT_WEIGHT_STORAGE_KEY = "elinor-font-weight";

export const FONT_FAMILY_OPTIONS: { key: FontFamilyPreference; label: string; stack: string }[] = [
  { key: "vazirmatn", label: "وزیرمتن", stack: "Vazirmatn" },
  { key: "yekan", label: "یکان‌بخ", stack: "Yekan Bakh" },
];

export const FONT_WEIGHT_OPTIONS: { key: FontWeightPreference; label: string }[] = [
  { key: "light", label: "نازک" },
  { key: "normal", label: "معمولی" },
  { key: "heavy", label: "ضخیم" },
];

export function readFontFamilyPreference(): FontFamilyPreference {
  if (typeof window === "undefined") return "vazirmatn";
  const stored = window.localStorage.getItem(FONT_FAMILY_STORAGE_KEY);
  return stored === "yekan" || stored === "vazirmatn" ? stored : "vazirmatn";
}

export function writeFontFamilyPreference(preference: FontFamilyPreference): void {
  window.localStorage.setItem(FONT_FAMILY_STORAGE_KEY, preference);
}

export function readFontWeightPreference(): FontWeightPreference {
  if (typeof window === "undefined") return "normal";
  const stored = window.localStorage.getItem(FONT_WEIGHT_STORAGE_KEY);
  return stored === "light" || stored === "normal" || stored === "heavy" ? stored : "normal";
}

export function writeFontWeightPreference(preference: FontWeightPreference): void {
  window.localStorage.setItem(FONT_WEIGHT_STORAGE_KEY, preference);
}

export function applyTypography(
  family: FontFamilyPreference,
  weight: FontWeightPreference,
): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.font = family;
  root.dataset.fontWeight = weight;
}
