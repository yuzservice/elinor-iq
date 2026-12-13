// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RackCommissionView } from "./RackCommissionView";
import { RackDialog } from "./RackDialog";
import { RatesMatrixCard } from "./RatesMatrixCard";
import { ShiftsPanel } from "./ShiftsPanel";
import type { Rack, RackCommissionResponse, Template } from "./types";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mocks = vi.hoisted(() => ({
  commissionRates: vi.fn(),
  saveCommissionRates: vi.fn(),
  commissionShifts: vi.fn(),
  previewCommissionShifts: vi.fn(),
  products: vi.fn(),
}));

vi.mock("../../services/storeMap", () => ({
  storeMapService: {
    commissionRates: mocks.commissionRates,
    saveCommissionRates: mocks.saveCommissionRates,
    commissionShifts: mocks.commissionShifts,
    previewCommissionShifts: mocks.previewCommissionShifts,
    products: mocks.products,
  },
}));

let host: HTMLDivElement;
let root: Root;

function setInputValue(el: HTMLInputElement | HTMLSelectElement, val: string) {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
  setter.call(el, val);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  mocks.commissionRates.mockReset();
  mocks.saveCommissionRates.mockReset();
  mocks.commissionShifts.mockReset();
  mocks.previewCommissionShifts.mockReset();
  mocks.previewCommissionShifts.mockResolvedValue({ branch: "SARI", date: "2026-12-04", has_sales: false, by_staff: {} });
  mocks.products.mockReset();
  mocks.products.mockResolvedValue({ results: [], page: 1, pages: 1 });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("RatesMatrixCard & RackCommissionView per-unit multiplier", () => {
  it("accepts arbitrary numbers such as 1200 (with Persian digits/commas) and saves cleanly", async () => {
    mocks.commissionRates.mockResolvedValue({
      staff: [{ id: 1, name: "مریم", branch: "SARI" }],
      lines: [{ id: 10, name: "مانتو" }],
      rates: [{ staff_id: 1, line_id: 10, rate_percent: 0 }],
    });
    mocks.saveCommissionRates.mockResolvedValue({
      staff: [{ id: 1, name: "مریم", branch: "SARI" }],
      lines: [{ id: 10, name: "مانتو" }],
      rates: [{ staff_id: 1, line_id: 10, rate_percent: 1200 }],
    });

    await act(async () => {
      root.render(<RatesMatrixCard />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(host.textContent).toContain("(تومان / عدد)");
    expect(host.textContent).not.toContain("(٪)");

    const input = host.querySelector<HTMLInputElement>("input[aria-label='مریم - مانتو']")!;
    act(() => setInputValue(input, "۱٬۲۰۰"));

    const saveBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.includes("ذخیره ضرایب"))!;
    await act(async () => {
      saveBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mocks.saveCommissionRates).toHaveBeenCalledWith([{ staff_id: 1, line_id: 10, rate_percent: 1200 }]);

    act(() => setInputValue(input, "-5"));
    await act(async () => {
      saveBtn.click();
      await Promise.resolve();
    });
    expect(mocks.saveCommissionRates).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain("عددی نامنفی");
  });

  it("renders and saves the cashier (صندوق) rate column", async () => {
    mocks.commissionRates.mockResolvedValue({
      staff: [{ id: 1, name: "حدیث", branch: "SARI", line_ids: [], cashier_ids: [7], cashier_rate: 1500 }],
      lines: [{ id: 10, name: "مانتو" }],
      rates: [{ staff_id: 1, line_id: 10, rate_percent: 0 }],
    });
    mocks.saveCommissionRates.mockResolvedValue({
      staff: [{ id: 1, name: "حدیث", branch: "SARI", line_ids: [], cashier_ids: [7], cashier_rate: 3000 }],
      lines: [{ id: 10, name: "مانتو" }],
      rates: [{ staff_id: 1, line_id: 10, rate_percent: 0 }],
    });

    await act(async () => {
      root.render(<RatesMatrixCard />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(host.textContent).toContain("(تومان / فاکتور)");
    const cashierInput = host.querySelector<HTMLInputElement>("input[aria-label='حدیث - صندوق']")!;
    expect(cashierInput.value).toBe("1500");

    act(() => setInputValue(cashierInput, "۳٬۰۰۰"));
    const saveBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.includes("ذخیره ضرایب"))!;
    await act(async () => {
      saveBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mocks.saveCommissionRates).toHaveBeenCalledWith(
      [{ staff_id: 1, line_id: 10, rate_percent: 0 }],
      [{ staff_id: 1, rate: 3000 }],
    );
  });

  it("shows unit * rate = commission breakdown without percent signs", async () => {
    const data: RackCommissionResponse = {
      branch: "SARI",
      branches: [{ key: "SARI", label: "ساری" }],
      range: { from: "2026-12-03", to: "2026-12-03", hour_from: "00:00", hour_to: "24:00" },
        summary: {
        total_revenue: 50_000_000,
        total_commission: 120_000,
        total_units: 100,
        racked_revenue: 50_000_000,
        category_revenue: 2_500_000,
        warehouse_revenue: 0,
        override_revenue: 0,
        unassigned_revenue: 0,
      },
      staff_rows: [
        {
          staff_id: 1,
          name: "مریم",
          units: 100,
          revenue_share: 50_000_000,
          commission: 120_000,
          by_line: [{ line_id: 10, line_name: "مانتو", rate_percent: 1200, revenue_share: 50_000_000, commission: 120_000, units: 100 }],
          by_rack: [{ rack_code: "R-01", revenue_share: 50_000_000, units: 100 }],
        },
      ],
      unracked_items: [
        {
          pos_item_id: 99,
          pos_sale_id: 88,
          sold_at: "2026-12-03T12:00:00+03:30",
          tehran_date: "2026-12-03",
          tehran_time: "12:00",
          product_id: 55,
          short_code: "55",
          title: "کالای تست",
          quantity: 1,
          revenue: 500_000,
          reason: "no_rack_no_warehouse",
          rack_codes: [],
          default_staff: [],
          override_staff_id: null,
          override_staff_name: null,
          override_note: "",
        },
      ],
    };

    await act(async () => {
      root.render(
        <RackCommissionView data={data} loading={false} error="" />,
      );
    });

    expect(host.textContent).toContain("فروش از دسته‌بندی محصول");
    expect(host.textContent).not.toContain("بدون مسئول / نیازمند بررسی");
    expect(host.textContent).not.toContain("اقلام بدون رگال / نیازمند بررسی");

    const staffRow = host.querySelector("tbody tr")!;
    act(() => staffRow.dispatchEvent(new MouseEvent("click", { bubbles: true })));

    expect(host.textContent).toContain("۱۰۰ عدد × ۱٬۲۰۰ تومان");
    expect(host.textContent).toContain("۱۲۰٬۰۰۰ تومان");
    expect(host.textContent).not.toContain("۱٬۲۰۰٪");
  });
});

describe("RackDialog metadata auto-save", () => {
  it("auto-saves rack line change immediately and flushes dirty rack code on close", async () => {
    const template: Template = {
      id: 1,
      name: "خطی",
      kind: "line",
      length_cm: 120,
      arm_cm: 40,
      racks: 1,
      pieces: [{ key: "p1", id: 1, side: "a", kind: "full", offset_cm: 0, length_cm: 120 }],
      arms: [],
    };
    const rack: Rack = {
      key: "r1",
      id: 7,
      code: "R-01",
      template_id: 1,
      commission_line_id: null,
      commission_line_name: null,
      x_cm: 100,
      y_cm: 100,
      rotation: 0,
      slots: [{ id: 11, piece_id: 1, arm_id: null, step: null, product: null, products: [] }],
    };

    const onUpdateRackMeta = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    await act(async () => {
      root.render(
        <RackDialog
          rack={rack}
          template={template}
          readOnly={false}
          commissionLines={[{ id: 10, name: "مانتو" }]}
          slotSaveStatus={{ status: "saved" }}
          onUpdateRackMeta={onUpdateRackMeta}
          onUpdateSlot={vi.fn()}
          onClose={onClose}
        />,
      );
    });

    const select = host.querySelector<HTMLSelectElement>("select")!;
    await act(async () => {
      setInputValue(select, "10");
      await Promise.resolve();
    });
    expect(onUpdateRackMeta).toHaveBeenCalledWith(7, { code: "R-01", commission_line_id: 10 });

    const codeInput = host.querySelector<HTMLInputElement>("input[type='text']")!;
    act(() => setInputValue(codeInput, "R-99"));

    const closeBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent === "تمام")!;
    await act(async () => {
      closeBtn.click();
      await Promise.resolve();
    });

    expect(onUpdateRackMeta).toHaveBeenLastCalledWith(7, { code: "R-99", commission_line_id: 10 });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain("ذخیره شد ✓");
  });
});

describe("ShiftsPanel product-category lines", () => {
  it("prefills staff default accessory line and displays product category badge", async () => {
    mocks.commissionShifts.mockResolvedValue({
      branch: "SARI",
      date: "2026-12-04",
      shifts: [],
      staff: [
        { id: 1, name: "ظاهری", branch: "SARI", default_hour_from: "10:00", default_hour_to: "18:00", line_ids: [10, 20] },
      ],
      lines: [
        { id: 10, name: "رگال چپ", category_ids: [] },
        { id: 20, name: "اکسسوری", category_ids: [601] },
      ],
      racks: [{ id: 1, code: "R1", commission_line_id: 10 }],
    });

    await act(async () => {
      root.render(<ShiftsPanel />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const addBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.includes("+ افزودن کارمند"))!;
    act(() => addBtn.click());

    expect(host.textContent).toContain("محصول");
    expect(host.textContent).toContain("۱ رگال · ۱ دسته محصول");
    const accInput = host.querySelector<HTMLInputElement>("input[aria-label='درصد سهم اکسسوری']");
    expect(accInput?.value).toBe("100");
  });

  it("shows live debounced commission preview for draft shifts", async () => {
    mocks.commissionShifts.mockResolvedValue({
      branch: "SARI",
      date: "2026-12-04",
      shifts: [],
      staff: [
        { id: 1, name: "ظاهری", branch: "SARI", default_hour_from: "10:00", default_hour_to: "18:00", line_ids: [10] },
      ],
      lines: [{ id: 10, name: "رگال چپ", category_ids: [] }],
      racks: [{ id: 1, code: "R1", commission_line_id: 10 }],
    });
    mocks.previewCommissionShifts.mockResolvedValue({
      branch: "SARI",
      date: "2026-12-04",
      has_sales: true,
      by_staff: {
        "1": {
          staff_id: 1,
          units: 12,
          revenue_share: 10_000_000,
          rack_commission: 24_000,
          invoices: 5,
          cashier_commission: 10_000,
          total_commission: 34_000,
        },
      },
    });

    await act(async () => {
      root.render(<ShiftsPanel />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const addBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.includes("+ افزودن کارمند"))!;
    act(() => addBtn.click());

    await act(async () => {
      vi.advanceTimersByTime(500);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mocks.previewCommissionShifts).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain("۱۲ عدد");
    expect(host.textContent).toContain("۲۴٬۰۰۰ تومان");
    expect(host.textContent).toContain("۵ فاکتور");
    expect(host.textContent).toContain("۳۴٬۰۰۰ تومان");
  });

  it("auto-fills target from grade and saves staff_targets in RatesMatrixCard", async () => {
    mocks.commissionRates.mockResolvedValue({
      staff: [{ id: 1, name: "مریم", branch: "SARI", cashier_ids: [], cashier_rate: 0, grade: "", monthly_target_commission: 0 }],
      lines: [{ id: 10, name: "مانتو" }],
      rates: [{ staff_id: 1, line_id: 10, rate_percent: 1000 }],
    });
    mocks.saveCommissionRates.mockResolvedValue({
      staff: [{ id: 1, name: "مریم", branch: "SARI", cashier_ids: [], cashier_rate: 0, grade: "A", monthly_target_commission: 3_500_000 }],
      lines: [{ id: 10, name: "مانتو" }],
      rates: [{ staff_id: 1, line_id: 10, rate_percent: 1000 }],
    });

    await act(async () => {
      root.render(<RatesMatrixCard />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const gradeSelect = host.querySelector<HTMLSelectElement>("select[aria-label='مریم - گرید']")!;
    act(() => setInputValue(gradeSelect, "A"));

    const targetInput = host.querySelector<HTMLInputElement>("input[aria-label='مریم - تارگت']")!;
    expect(targetInput.value).toBe("3500000");

    const saveBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.includes("ذخیره ضرایب"))!;
    await act(async () => {
      saveBtn.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mocks.saveCommissionRates).toHaveBeenCalledWith(
      [{ staff_id: 1, line_id: 10, rate_percent: 1000 }],
      [{ staff_id: 1, rate: 0 }],
      [{ staff_id: 1, grade: "A", monthly_target_commission: 3_500_000 }],
    );
  });

  it("displays grade and total commission target progress in RackCommissionView", async () => {
    const data: RackCommissionResponse = {
      branch: "SARI",
      branches: [{ key: "SARI", label: "ساری" }],
      range: { from: "2026-12-03", to: "2026-12-03", hour_from: "00:00", hour_to: "24:00" },
      summary: {
        total_revenue: 50_000_000,
        total_commission: 1_000_000,
        total_units: 100,
        racked_revenue: 50_000_000,
        warehouse_revenue: 0,
        override_revenue: 0,
        unassigned_revenue: 0,
      },
      staff_rows: [
        {
          staff_id: 1,
          name: "مریم",
          units: 100,
          revenue_share: 50_000_000,
          commission: 1_000_000,
          cashier_commission: 400_000,
          total_commission: 1_400_000,
          grade: "A",
          monthly_target_commission: 3_500_000,
          target_progress_percent: 40,
          by_line: [],
          by_rack: [],
        },
      ],
      unracked_items: [],
    };

    await act(async () => {
      root.render(<RackCommissionView data={data} loading={false} error="" />);
    });

    expect(host.textContent).toContain("گرید A");
    expect(host.textContent).toContain("۱٬۴۰۰٬۰۰۰ تومان");
    expect(host.textContent).toContain("از ۳٬۵۰۰٬۰۰۰ تومان");
    expect(host.textContent).toContain("۴۰٪");
  });

  it("shows and toggles the cashier (صندوق) category for cashier staff in ShiftsPanel", async () => {
    mocks.commissionShifts.mockResolvedValue({
      branch: "SARI",
      date: "2026-12-04",
      shifts: [],
      staff: [
        {
          id: 2,
          name: "حدیث",
          branch: "SARI",
          default_hour_from: "09:30",
          default_hour_to: "22:30",
          line_ids: [],
          cashier_ids: [7],
          cashiers: [{ id: 7, name: "صندوق ۱" }],
        },
      ],
      lines: [{ id: 10, name: "مانتو", category_ids: [] }],
      racks: [],
    });

    await act(async () => {
      root.render(<ShiftsPanel />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    const addBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.includes("+ افزودن کارمند"))!;
    act(() => addBtn.click());

    expect(host.textContent).toContain("صندوق ۱");
    const cashierBtn = Array.from(host.querySelectorAll("button")).find((b) => b.textContent?.includes("صندوق"))!;
    expect(cashierBtn.getAttribute("aria-pressed")).toBe("true");

    await act(async () => {
      vi.advanceTimersByTime(500);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(mocks.previewCommissionShifts).toHaveBeenCalledWith(
      "SARI",
      expect.any(String),
      [
        expect.objectContaining({
          staff_id: 2,
          is_cashier: true,
          line_allocations: [],
        }),
      ],
    );

    act(() => cashierBtn.click());
    expect(cashierBtn.getAttribute("aria-pressed")).toBe("false");
  });
});
