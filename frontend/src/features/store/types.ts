import type { ProductStatus } from "../products/types";

export type Side = "a" | "b";
export type Kind = "full" | "half";
export type Access = "design" | "edit" | "view";
export type TemplateKind = "line" | "hub";
export type Rotation = 0 | 90 | 180 | 270;

export type MapProduct = { id: number; title: string; short_code: string; color: string | null; status: ProductStatus | null; variant_id?: number | null; variant_label?: string | null; variant_short?: string | null };
export type MapVariant = { id: number; label: string; size: string; color: string };

/** Line template element. `key` is stable on the client; `id` is null until the template is saved. */
export type TemplatePiece = { id: number | null; key: string; side: Side; kind: Kind; offset_cm: number; length_cm: number | null };
/** Hub template element: an arm at `angle_deg` (0 = right, counter-clockwise), stepped; step 0 is next to the post. */
export type TemplateArm = { id: number | null; key: string; angle_deg: number; length_cm: number; steps: number };

export type Template = {
  id: number;
  name: string;
  kind: TemplateKind;
  length_cm: number | null;
  arm_cm: number | null;
  pieces: TemplatePiece[];
  arms: TemplateArm[];
  /** Racks on the map built from this template. */
  racks: number;
};

/** A rack's slot: one per template element (a piece, or one step of an arm), holding 0..N products. */
export type Slot = {
  id: number;
  piece_id: number | null;
  arm_id: number | null;
  step: number | null;
  products?: MapProduct[];
  product: MapProduct | null;
};

export type Rack = {
  id: number | null;
  key: string;
  code: string;
  commission_line_id?: number | null;
  commission_line_name?: string | null;
  x_cm: number;
  y_cm: number;
  rotation: Rotation;
  template_id: number;
  slots: Slot[];
};

export type DoorSide = "left" | "right" | "top" | "bottom";

export type Layout = {
  branch: string;
  width_cm: number;
  height_cm: number;
  door_side: DoorSide;
  door_offset_cm: number;
  door_width_cm: number;
  version: number | null;
  updated_at?: string;
  updated_by?: string | null;
  templates: Template[];
  racks: Rack[];
};

type ServerTemplate = Omit<Template, "pieces" | "arms"> & {
  pieces: Omit<TemplatePiece, "key">[];
  arms: Omit<TemplateArm, "key">[];
};
export type ServerRack = Omit<Rack, "key" | "id"> & { id: number; footprint_cm: [number, number] | null };

export type LayoutResponse = {
  branch: string;
  access: Access | null;
  layout: (Omit<Layout, "racks" | "version" | "templates"> & { version: number; at?: string; templates: ServerTemplate[]; racks: ServerRack[] }) | null;
};

export type HistoryChange = {
  rack_code: string;
  slot_id: number;
  reason: "assign" | "clear" | "slot_removed";
  old_code: string | null;
  new_code: string | null;
  old_variant?: string | null;
  new_variant?: string | null;
};

export type HistoryRevision = {
  at: string;
  tehran_date: string;
  tehran_time: string;
  user: string | null;
  source: "live" | "backfill" | "sheet_import";
  edits: number;
  changes: HistoryChange[];
};

export type TemplateResult = { version: number; ids: Record<string, number>; template: ServerTemplate; racks: { id: number; slots: Slot[] }[] };

export type ProductPage = { results: MapProduct[]; page: number; pages: number; count: number };

export type CommissionBranch = { key: string; label: string };
export type CommissionLineDef = {
  id: number;
  name: string;
  category_ids: number[];
  categories: { id: number; label: string }[];
  staff_count: number;
};
export type CashierOption = { id: number; name: string; invoices: number };

export type CommissionStaffDef = {
  id: number;
  name: string;
  branch: string;
  branch_label: string;
  default_hour_from?: string;
  default_hour_to?: string;
  line_ids: number[];
  lines: { id: number; name: string }[];
  cashier_ids: number[];
  cashiers: { id: number; name: string }[];
};

export type CashierCommissionStaffRow = {
  staff_id: number;
  name: string;
  invoices: number;
  cashier_rate?: number;
  commission?: number;
  by_cashier: { id: number; name: string; invoices: number }[];
};

export type CashierCommissionResponse = {
  branch: string;
  branches: CommissionBranch[];
  range: { from: string; to: string; hour_from: string; hour_to: string };
  cashiers: { id: number; name: string; invoices: number }[];
  summary: { invoices: number; commission?: number; staff_count: number; cashiers: number };
  staff_rows: CashierCommissionStaffRow[];
};
export type CommissionLineStat = { id: number; name: string; sold: number; returned: number; units: number };
export type CommissionCategory = { id: number; label: string; sold: number; returned: number; units: number };
export type CommissionProduct = {
  id: number;
  short_code: string;
  title: string;
  sold: number;
  returned: number;
  units: number;
  lines: { id: number; name: string }[];
  categories: { id: number; label: string }[];
};
export type CommissionResponse = {
  branch: string;
  branches: CommissionBranch[];
  staff: { id: number; name: string; branch: string } | null;
  range: { from: string; to: string; hour_from: string; hour_to: string };
  total: { units: number; sold: number; returned: number; products: number };
  lines: CommissionLineStat[];
  categories: CommissionCategory[];
  results: CommissionProduct[];
};

export type ShiftLineAllocation = { line_id: number; share_percent: number };

export type StaffShiftItem = {
  id?: number;
  staff_id: number;
  staff_name?: string;
  minute_from: number;
  minute_to: number;
  hour_from: string;
  hour_to: string;
  is_warehouse: boolean;
  is_cashier?: boolean;
  use_staff_lines: boolean;
  line_ids: number[];
  line_allocations?: ShiftLineAllocation[];
  rack_ids: number[];
  racks?: { id: number; code: string }[];
  effective_rack_count?: number;
  effective_category_line_count?: number;
};

export type ShiftsResponse = {
  branch: string;
  date: string;
  shifts: StaffShiftItem[];
  staff: {
    id: number;
    name: string;
    branch: string;
    default_hour_from: string;
    default_hour_to: string;
    line_ids: number[];
    cashier_ids?: number[];
    cashiers?: { id: number; name: string }[];
  }[];
  lines: { id: number; name: string; category_ids?: number[] }[];
  racks: { id: number; code: string; commission_line_id: number | null }[];
};

export type StaffShiftsRangeDay = {
  date: string;
  shifts: StaffShiftItem[];
  preview?: {
    has_sales: boolean;
    day_total: ShiftPreviewStaffRow | null;
    by_shift: ShiftPreviewStaffRow[];
  } | null;
};

export type StaffShiftsRangeResponse = {
  branch: string;
  staff_id: number;
  from: string;
  to: string;
  days: StaffShiftsRangeDay[];
  staff: ShiftsResponse["staff"];
  lines: ShiftsResponse["lines"];
  racks: ShiftsResponse["racks"];
};

export type ShiftPreviewStaffRow = {
  staff_id: number;
  units: number;
  revenue_share: number;
  rack_commission: number;
  invoices: number;
  cashier_commission: number;
  total_commission: number;
};

export type ShiftsPreviewResponse = {
  branch: string;
  date: string;
  has_sales: boolean;
  by_staff: Record<string, ShiftPreviewStaffRow>;
  by_shift?: ShiftPreviewStaffRow[];
};

export type RackLinesResponse = {
  branch: string;
  branches: CommissionBranch[];
  lines: { id: number; name: string }[];
  racks: { id: number; code: string; commission_line_id: number | null; commission_line_name: string | null }[];
};

export type CommissionRatesResponse = {
  staff: {
    id: number;
    name: string;
    branch: string;
    line_ids?: number[];
    cashier_ids?: number[];
    cashier_rate?: number;
    grade?: string;
    monthly_target_commission?: number;
  }[];
  lines: { id: number; name: string; category_ids?: number[] }[];
  rates: { staff_id: number; line_id: number; rate_percent: number }[];
};

export type RackCommissionStaffLine = {
  line_id: number | null;
  line_name: string;
  rate_percent: number;
  revenue_share: number;
  commission: number;
  units: number;
};

export type RackCommissionStaffRow = {
  staff_id: number;
  name: string;
  revenue_share: number;
  commission: number;
  cashier_commission?: number;
  cashier_invoices?: number;
  cashier_rate?: number;
  by_cashier?: { id: number; name: string; invoices: number }[];
  total_commission?: number;
  grade?: string;
  monthly_target_commission?: number;
  target_progress_percent?: number | null;
  units: number;
  by_line: RackCommissionStaffLine[];
  by_rack: { rack_code: string; revenue_share: number; units: number }[];
};

export type UnrackedSaleItem = {
  pos_item_id: number;
  pos_sale_id: number;
  sold_at: string;
  tehran_date: string;
  tehran_time: string;
  product_id: number;
  short_code: string;
  title: string;
  quantity: number;
  revenue: number;
  reason: "no_rack" | "no_present_staff" | "no_rack_no_warehouse";
  rack_codes: string[];
  default_staff: string[];
  override_staff_id: number | null;
  override_staff_name: string | null;
  override_note: string;
};

export type RackCommissionResponse = {
  branch: string;
  branches: CommissionBranch[];
  range: { from: string; to: string; hour_from: string; hour_to: string };
  summary: {
    total_revenue: number;
    total_commission: number;
    cashier_commission?: number;
    grand_total_commission?: number;
    total_invoices?: number;
    total_units: number;
    racked_revenue: number;
    category_revenue?: number;
    warehouse_revenue: number;
    override_revenue: number;
    unassigned_revenue: number;
  };
  staff_rows: RackCommissionStaffRow[];
  unracked_items: UnrackedSaleItem[];
};
