import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  applyTheme,
  readThemePreference,
  resolveTheme,
  writeThemePreference,
  type ThemePreference,
  type ResolvedTheme,
} from "../lib/theme";
import {
  applyTypography,
  readFontFamilyPreference,
  readFontWeightPreference,
  writeFontFamilyPreference,
  writeFontWeightPreference,
  type FontFamilyPreference,
  type FontWeightPreference,
} from "../lib/typography";

type ThemeContextValue = {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  setPreference: (preference: ThemePreference) => void;
  fontFamily: FontFamilyPreference;
  setFontFamily: (preference: FontFamilyPreference) => void;
  fontWeight: FontWeightPreference;
  setFontWeight: (preference: FontWeightPreference) => void;
};

const ThemeContext = createContext<ThemeContextValue>({
  preference: "system",
  resolved: "dark",
  setPreference: () => undefined,
  fontFamily: "vazirmatn",
  setFontFamily: () => undefined,
  fontWeight: "normal",
  setFontWeight: () => undefined,
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>(() => readThemePreference());
  const [fontFamily, setFontFamilyState] = useState<FontFamilyPreference>(() => readFontFamilyPreference());
  const [fontWeight, setFontWeightState] = useState<FontWeightPreference>(() => readFontWeightPreference());
  const [systemDark, setSystemDark] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: dark)").matches : true,
  );

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setSystemDark(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    writeThemePreference(preference);
    applyTheme(preference);
  }, [preference, systemDark]);

  useEffect(() => {
    writeFontFamilyPreference(fontFamily);
    writeFontWeightPreference(fontWeight);
    applyTypography(fontFamily, fontWeight);
  }, [fontFamily, fontWeight]);

  const value = useMemo(
    () => ({
      preference,
      resolved: resolveTheme(preference, systemDark),
      setPreference: setPreferenceState,
      fontFamily,
      setFontFamily: setFontFamilyState,
      fontWeight,
      setFontWeight: setFontWeightState,
    }),
    [preference, systemDark, fontFamily, fontWeight],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}
