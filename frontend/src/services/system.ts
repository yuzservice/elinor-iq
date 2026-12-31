import { api, queryPath } from "./api";
import type { BrandingConfig } from "../lib/branding";
import type { SystemStatus } from "../types";

export type PanelAdmin = {
  id: number;
  username: string;
  role: string;
  is_active: boolean;
};

export const systemService = {
  status: () => api<SystemStatus>("/system/status/"),
  syncNow: () => api<{ ok: boolean; message?: string }>("/system/sync/", { method: "POST" }),
  stopSync: () => api<{ ok: boolean; message?: string }>("/system/sync/stop/", { method: "POST" }),
  exportCustomerLevels: () => api<{ ok: boolean; message?: string }>("/system/levels-export/", { method: "POST" }),
  saveLevelsMapping: (body: {
    online: Record<string, number | null>;
    pos: Record<string, number | null>;
    no_purchase: number | null;
  }) => api<{ ok: boolean }>("/system/levels-export/mapping/", { method: "PUT", body: JSON.stringify(body) }),
  syncPosRange: (body: { from: string; to: string; branches: string[]; force?: boolean }) =>
    api<{ ok: boolean; message?: string }>("/system/sync/", { method: "POST", body: JSON.stringify(body) }),
  syncCoverage: (from: string, to: string) =>
    api<SystemStatus["sync"]["week"]>(queryPath("/system/sync/coverage/", { from, to })),
  saveApi: (body: { base_url: string; username: string; password: string }) =>
    api<{ ok: boolean }>("/system/api-config/", { method: "PUT", body: JSON.stringify(body) }),
  branding: () => api<BrandingConfig>("/system/branding/"),
  saveBranding: (body: BrandingConfig) =>
    api<BrandingConfig>("/system/branding/", { method: "PUT", body: JSON.stringify(body) }),
  admins: () => api<{ results: PanelAdmin[] }>("/system/admins/"),
  createAdmin: (body: { username: string; password: string; role?: string }) =>
    api<PanelAdmin>("/system/admins/", { method: "POST", body: JSON.stringify(body) }),
  updateAdmin: (id: number, body: { role?: string; password?: string }) =>
    api<PanelAdmin>(`/system/admins/${id}/`, { method: "PATCH", body: JSON.stringify(body) }),
};
