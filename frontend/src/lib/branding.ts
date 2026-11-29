import { useEffect, useState } from "react";
import { api } from "../services/api";

export type BrandingConfig = {
  brand_eyebrow: string;
  header_title: string;
  login_title: string;
  login_subtitle: string;
  logo_text: string;
  logo_data_url: string;
};

export const DEFAULT_BRANDING: BrandingConfig = {
  brand_eyebrow: "ELINOR BOUTIQUE",
  header_title: "هوش فروشگاهی",
  login_title: "ورود به هوش خرده‌فروشی",
  login_subtitle: "فضای آرام مدیریت الینور. فقط برای تیم داخلی.",
  logo_text: "E",
  logo_data_url: "",
};

const STORAGE_KEY = "elinor_branding_v1";
const listeners = new Set<(next: BrandingConfig) => void>();
let fetchedOnce = false;

function readCached(): BrandingConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_BRANDING;
    const parsed = JSON.parse(raw) as Partial<BrandingConfig>;
    return { ...DEFAULT_BRANDING, ...parsed };
  } catch {
    return DEFAULT_BRANDING;
  }
}

export function publishBranding(next: BrandingConfig) {
  const merged = { ...DEFAULT_BRANDING, ...next };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // Ignore storage quota errors
  }
  listeners.forEach((cb) => cb(merged));
}

export function useBranding(): BrandingConfig {
  const [branding, setBranding] = useState<BrandingConfig>(readCached);

  useEffect(() => {
    listeners.add(setBranding);
    if (!fetchedOnce) {
      fetchedOnce = true;
      api<BrandingConfig>("/system/branding/")
        .then((remote) => publishBranding(remote))
        .catch(() => undefined);
    }
    return () => {
      listeners.delete(setBranding);
    };
  }, []);

  return branding;
}
