import type {
  CommissionLineDef,
  CommissionResponse,
  CommissionStaffDef,
  LayoutResponse,
  MapProduct,
  ProductPage,
  ServerRack,
  Slot,
  TemplateResult,
} from "../features/store/types";
import { api, queryPath } from "./api";

export type SlotUpdate =
  | { product_id: number | null }
  | { action: "add" | "remove"; product_id: number }
  | { product_ids: number[] };

export type LayoutDoc = Record<string, unknown>;
export type LayoutSaved = { version: number; created: Record<string, ServerRack> };

/** `leaving`: the page is closing, so the request must outlive it (keepalive caps the body at 64 KB). */
const send = (path: string, method: string, doc: LayoutDoc, leaving = false) => {
  const body = JSON.stringify(doc);
  return { method, body, keepalive: leaving && body.length < 60_000, path };
};

export const storeMapService = {
  layout: (branch: string) => api<LayoutResponse>(queryPath("/store-map/layout/", { branch })),
  save: (branch: string, doc: LayoutDoc, leaving = false) => {
    const { path, ...init } = send(queryPath("/store-map/layout/", { branch }), "PUT", doc, leaving);
    return api<LayoutSaved>(path, init);
  },
  createTemplate: (branch: string, doc: LayoutDoc) => {
    const { path, ...init } = send(queryPath("/store-map/templates/", { branch }), "POST", doc);
    return api<TemplateResult>(path, init);
  },
  saveTemplate: (branch: string, id: number, doc: LayoutDoc, leaving = false) => {
    const { path, ...init } = send(queryPath(`/store-map/templates/${id}/`, { branch }), "PUT", doc, leaving);
    return api<TemplateResult>(path, init);
  },
  deleteTemplate: (branch: string, id: number, version: number | null) =>
    api<{ version: number }>(queryPath(`/store-map/templates/${id}/`, { branch, version: version ?? undefined }), { method: "DELETE" }),
  updateSlot: (slotId: number, body: SlotUpdate) =>
    api<Slot>(`/store-map/slots/${slotId}/`, { method: "PATCH", body: JSON.stringify(body) }),
  setSlot: (slotId: number, productId: number | null) =>
    api<Slot>(`/store-map/slots/${slotId}/`, { method: "PATCH", body: JSON.stringify({ product_id: productId }) }),
  products: (q: string, page = 1) => api<ProductPage>(queryPath("/store-map/products/", { q, page })),
  commission: (params: Record<string, string | undefined>) =>
    api<CommissionResponse>(queryPath("/store-map/commission/", params)),
  commissionLines: () => api<{ results: CommissionLineDef[] }>("/store-map/commission/lines/"),
  createCommissionLine: (body: { name: string; category_ids: number[] }) =>
    api<CommissionLineDef>("/store-map/commission/lines/", { method: "POST", body: JSON.stringify(body) }),
  updateCommissionLine: (id: number, body: { name: string; category_ids: number[] }) =>
    api<CommissionLineDef>(`/store-map/commission/lines/${id}/`, { method: "PUT", body: JSON.stringify(body) }),
  deleteCommissionLine: (id: number) =>
    api<void>(`/store-map/commission/lines/${id}/`, { method: "DELETE" }),
  commissionStaff: () => api<{ results: CommissionStaffDef[] }>("/store-map/commission/staff/"),
  createCommissionStaff: (body: { name: string; branch: string; line_ids: number[] }) =>
    api<CommissionStaffDef>("/store-map/commission/staff/", { method: "POST", body: JSON.stringify(body) }),
  updateCommissionStaff: (id: number, body: { name: string; branch: string; line_ids: number[] }) =>
    api<CommissionStaffDef>(`/store-map/commission/staff/${id}/`, { method: "PUT", body: JSON.stringify(body) }),
  deleteCommissionStaff: (id: number) =>
    api<void>(`/store-map/commission/staff/${id}/`, { method: "DELETE" }),
};

export type { MapProduct };
