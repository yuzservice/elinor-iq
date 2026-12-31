import type {
  CashierCommissionResponse,
  CashierOption,
  CommissionLineDef,
  CommissionRatesResponse,
  CommissionResponse,
  CommissionStaffDef,
  HistoryRevision,
  LayoutResponse,
  MapProduct,
  MapVariant,
  ProductPage,
  RackCommissionResponse,
  RackLinesResponse,
  ServerRack,
  ShiftsPreviewResponse,
  ShiftsResponse,
  Slot,
  StaffShiftsRangeResponse,
  TemplateResult,
} from "../features/store/types";
import { api, queryPath } from "./api";

export type SlotUpdate = (
  | { product_id: number | null; variant_id?: number | null }
  | { action: "add" | "remove"; product_id: number; variant_id?: number | null }
  | { product_ids: number[] }
  | { items: { product_id: number; variant_id?: number | null }[] }
) & { confirmed_upcoming_id?: number };

export type LayoutDoc = Record<string, unknown>;
export type LayoutSaved = { version: number; created: Record<string, ServerRack>; updated?: Record<string, ServerRack> };

/** `leaving`: the page is closing, so the request must outlive it (keepalive caps the body at 64 KB). */
const send = (path: string, method: string, doc: LayoutDoc, leaving = false) => {
  const body = JSON.stringify(doc);
  return { method, body, keepalive: leaving && body.length < 60_000, path };
};

export const storeMapService = {
  upcoming: (branch: string) => api<{ results: MapProduct[] }>(queryPath("/store-map/upcoming/", { branch })),
  addUpcoming: (branch: string, productId: number) =>
    api<{ results: MapProduct[] }>(queryPath("/store-map/upcoming/", { branch }), {
      method: "POST",
      body: JSON.stringify({ product_id: productId }),
    }),
  removeUpcoming: (branch: string, productId: number) =>
    api<void>(queryPath(`/store-map/upcoming/${productId}/`, { branch }), { method: "DELETE" }),
  layoutProductSales: (branch: string, range?: { from: string; to: string }) =>
    api<{ complete: boolean; units: Record<number, number>; revenue: Record<number, number> }>(
      queryPath("/store-map/layout/product-sales/", { branch, ...range }),
    ),
  layout: (branch: string, at?: string) => api<LayoutResponse>(queryPath("/store-map/layout/", { branch, at })),
  history: (branch: string, date?: string) =>
    api<{ branch: string; results: HistoryRevision[] }>(queryPath("/store-map/history/", { branch, date })),
  saveHistorical: (
    branch: string,
    at: string,
    slots: { slot_id: number; items: { product_id: number; variant_id?: number | null }[] }[],
    leaving = false,
    includeLayout = false,
  ) => {
    const body = JSON.stringify({ branch, at, slots, include_layout: includeLayout });
    return api<{ written: number; layout?: LayoutResponse["layout"]; slots?: Slot[] }>(
      queryPath("/store-map/layout/historical/", { branch }),
      {
        method: "PUT",
        body,
        keepalive: (leaving || true) && body.length < 60_000,
      },
    );
  },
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
  updateSlot: (slotId: number, body: SlotUpdate) => {
    const payload = JSON.stringify(body);
    return api<Slot>(`/store-map/slots/${slotId}/`, {
      method: "PATCH",
      body: payload,
      keepalive: payload.length < 60_000,
    });
  },
  updateRackMeta: (rackId: number, body: { code?: string; commission_line_id?: number | null }) => {
    const payload = JSON.stringify(body);
    return api<{ id: number; code: string; commission_line_id: number | null; commission_line_name: string | null }>(
      `/store-map/racks/${rackId}/`,
      { method: "PATCH", body: payload, keepalive: payload.length < 60_000 },
    );
  },
  setSlot: (slotId: number, productId: number | null) =>
    api<Slot>(`/store-map/slots/${slotId}/`, { method: "PATCH", body: JSON.stringify({ product_id: productId }) }),
  products: (q: string, page = 1, filters?: { stock_flag?: string; status?: string }) =>
    api<ProductPage>(queryPath("/store-map/products/", { q, page, ...filters })),
  productVariants: (productId: number, q = "") =>
    api<{ results: MapVariant[] }>(queryPath(`/store-map/products/${productId}/variants/`, { q })),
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
  createCommissionStaff: (body: {
    name: string;
    branch: string;
    line_ids: number[];
    cashier_ids?: number[];
    default_hour_from?: string;
    default_hour_to?: string;
  }) =>
    api<CommissionStaffDef>("/store-map/commission/staff/", { method: "POST", body: JSON.stringify(body) }),
  updateCommissionStaff: (
    id: number,
    body: {
      name: string;
      branch: string;
      line_ids: number[];
      cashier_ids?: number[];
      default_hour_from?: string;
      default_hour_to?: string;
    },
  ) =>
    api<CommissionStaffDef>(`/store-map/commission/staff/${id}/`, { method: "PUT", body: JSON.stringify(body) }),
  commissionCashiers: (branch?: string) =>
    api<{ branch: string; results: CashierOption[] }>(queryPath("/store-map/commission/cashiers/", { branch })),
  cashierCommission: (params: Record<string, string | undefined>) =>
    api<CashierCommissionResponse>(queryPath("/store-map/commission/cashier-report/", params)),
  deleteCommissionStaff: (id: number) =>
    api<void>(`/store-map/commission/staff/${id}/`, { method: "DELETE" }),
  rackCommission: (params: Record<string, string | undefined>) =>
    api<RackCommissionResponse>(queryPath("/store-map/commission/rack-report/", params)),
  commissionRackLines: (branch: string) =>
    api<RackLinesResponse>(queryPath("/store-map/commission/rack-lines/", { branch })),
  saveCommissionRackLines: (branch: string, assignments: { rack_id: number; commission_line_id: number | null }[]) =>
    api<RackLinesResponse>(queryPath("/store-map/commission/rack-lines/", { branch }), {
      method: "PUT",
      body: JSON.stringify({ branch, assignments }),
    }),
  commissionShifts: (branch: string, date: string) =>
    api<ShiftsResponse>(queryPath("/store-map/commission/shifts/", { branch, date })),
  saveCommissionShifts: (
    branch: string,
    date: string,
    shifts: {
      staff_id: number;
      hour_from: string;
      hour_to: string;
      is_warehouse: boolean;
      is_cashier?: boolean;
      use_staff_lines: boolean;
      line_allocations: { line_id: number; share_percent: number }[];
      rack_ids: number[];
    }[],
  ) =>
    api<ShiftsResponse>(queryPath("/store-map/commission/shifts/", { branch }), {
      method: "PUT",
      body: JSON.stringify({ branch, date, shifts }),
    }),
  previewCommissionShifts: (
    branch: string,
    date: string,
    shifts: {
      staff_id: number;
      hour_from: string;
      hour_to: string;
      is_warehouse: boolean;
      is_cashier?: boolean;
      use_staff_lines: boolean;
      line_allocations: { line_id: number; share_percent: number }[];
      rack_ids: number[];
    }[],
    staffId?: number,
  ) =>
    api<ShiftsPreviewResponse>(queryPath("/store-map/commission/shifts/preview/", { branch }), {
      method: "POST",
      body: JSON.stringify(staffId != null ? { branch, date, shifts, staff_id: staffId } : { branch, date, shifts }),
    }),
  commissionShiftsRange: (branch: string, staffId: number, from: string, to: string) =>
    api<StaffShiftsRangeResponse>(
      queryPath("/store-map/commission/shifts/range/", { branch, staff_id: staffId, from, to }),
    ),
  saveCommissionShiftsRange: (
    branch: string,
    staffId: number,
    from: string,
    to: string,
    days: {
      date: string;
      shifts: {
        staff_id: number;
        hour_from: string;
        hour_to: string;
        is_warehouse: boolean;
        is_cashier?: boolean;
        use_staff_lines: boolean;
        line_allocations: { line_id: number; share_percent: number }[];
        rack_ids: number[];
      }[];
    }[],
  ) =>
    api<StaffShiftsRangeResponse>(queryPath("/store-map/commission/shifts/range/", { branch }), {
      method: "PUT",
      body: JSON.stringify({ branch, staff_id: staffId, from, to, days }),
    }),
  commissionRates: () => api<CommissionRatesResponse>("/store-map/commission/rates/"),
  saveCommissionRates: (
    rates: { staff_id: number; line_id: number; rate_percent: number }[],
    cashier_rates?: { staff_id: number; rate: number }[],
    staff_targets?: { staff_id: number; grade: string; monthly_target_commission: number }[],
  ) =>
    api<CommissionRatesResponse>("/store-map/commission/rates/", {
      method: "PUT",
      body: JSON.stringify({
        rates,
        ...(cashier_rates !== undefined ? { cashier_rates } : {}),
        ...(staff_targets !== undefined ? { staff_targets } : {}),
      }),
    }),
  saveCommissionOverride: (posItemId: number, staffId: number | null, note = "") =>
    api<{ pos_item_id: number; staff_id: number | null; staff_name: string | null; note: string }>(
      `/store-map/commission/overrides/${posItemId}/`,
      { method: "PUT", body: JSON.stringify({ staff_id: staffId, note }) },
    ),
};

export type { MapProduct };
