import { describe, expect, it } from "vitest";
import { NAV_ITEMS, PRODUCT_NAV_LABEL, SALES_SUB_ITEMS, STORE_SUB_ITEMS, canManageStoreCommission, canViewInvoices, canViewStoreCommission, salesSubActive, showsSettings, storeSubActive, visibleNavItems } from "./nav";

describe("product scope and coverage", () => {
  it("renames products nav and removes inventory", () => {
    expect(PRODUCT_NAV_LABEL).toBe("محصولات");
    expect(NAV_ITEMS.map((item) => item.label)).not.toContain("کالا و موجودی");
    expect(NAV_ITEMS.some((item) => item.label.includes("موجودی"))).toBe(false);
    expect(NAV_ITEMS.find((item) => item.to === "/products")?.label).toBe("محصولات");
  });

  it("does not expose a direct-messaging nav item", () => {
    expect(NAV_ITEMS.map((item) => item.to)).not.toContain("/smart-direct");
    expect(NAV_ITEMS.some((item) => item.label.includes("دایرکت"))).toBe(false);
  });

  it("merges the sales page into home: one «فروش» item on «/»", () => {
    expect(NAV_ITEMS.map((item) => item.to)).not.toContain("/sales");
    expect(NAV_ITEMS.filter((item) => item.label === "فروش")).toHaveLength(1);
    expect(NAV_ITEMS.find((item) => item.to === "/")?.label).toBe("فروش");
    expect(NAV_ITEMS.some((item) => (item.label as string) === "خانه")).toBe(false);
  });
});

const keys = (user: Parameters<typeof visibleNavItems>[0]) => visibleNavItems(user).map((item) => item.key);

describe("nav visibility", () => {
  it("shows Pulse only with the feature", () => {
    expect(keys({ role: "admin", features: { pulse: true } })).toContain("pulse");
    expect(keys({ role: "admin", features: { pulse: false } })).not.toContain("pulse");
    expect(keys({ role: "manager" })).not.toContain("pulse");
  });

  it("limits the content team to Pulse and agents to calls", () => {
    expect(keys({ role: "content", features: { pulse: true } })).toEqual(["pulse"]);
    expect(keys({ role: "content", features: { pulse: false } })).toEqual([]);
    expect(keys({ role: "sales_agent", features: { pulse: true } })).toEqual(["calls"]);
    expect(showsSettings({ role: "content" })).toBe(false);
    expect(showsSettings({ role: "sales_agent" })).toBe(false);
    expect(showsSettings({ role: "admin" })).toBe(true);
  });

  it("gives store staff only the store map and sales staff every report menu without settings", () => {
    expect(keys({ role: "store_staff", store_map: "view", features: { pulse: true } })).toEqual(["store"]);
    expect(keys({ role: "sales_staff", store_map: "edit" })).toEqual(["home", "customers", "products", "store"]);
    expect(showsSettings({ role: "store_staff" })).toBe(false);
    expect(showsSettings({ role: "sales_staff" })).toBe(false);
    expect(keys({ role: "sales_agent", store_map: null })).not.toContain("store");
    expect(keys({ role: "analyst", store_map: "view" })).toContain("store");
    expect(keys({ role: "admin", store_map: null })).not.toContain("store");
  });

  it("puts invoices under «فروش» and leaves the store submenu to the map and the commission", () => {
    expect(SALES_SUB_ITEMS.map((item) => [item.to, item.label])).toEqual([
      ["/", "نمای کلی"],
      ["/invoices", "فاکتورها"],
    ]);
    expect(STORE_SUB_ITEMS.map((item) => [item.to, item.label])).toEqual([
      ["/store", "چیدمان"],
      ["/store/commission", "پورسانت"],
    ]);
    expect(salesSubActive("invoices", "/invoices")).toBe(true);
    expect(salesSubActive("overview", "/invoices")).toBe(false);
    expect(salesSubActive("overview", "/")).toBe(true);
    expect(canViewInvoices({ role: "super_admin", store_map: "design" })).toBe(true);
    expect(canViewInvoices({ role: "analyst" })).toBe(true);
    expect(canViewInvoices({ role: "sales_staff" })).toBe(true);
    expect(canViewInvoices({ role: "store_staff", store_map: "view" })).toBe(false);
    expect(canViewInvoices({ role: "sales_agent" })).toBe(false);
    expect(canViewInvoices({ role: "content" })).toBe(false);
    expect(canViewInvoices(null)).toBe(false);
    expect(storeSubActive("racks", "/store/categories")).toBe(true);
    expect(storeSubActive("commission", "/store/commission")).toBe(true);
    expect(canViewStoreCommission({ role: "super_admin", store_map: "design" })).toBe(true);
    expect(canViewStoreCommission({ role: "sales_staff", store_map: "edit" })).toBe(true);
    expect(canViewStoreCommission({ role: "analyst", store_map: "view" })).toBe(true);
    expect(canViewStoreCommission({ role: "store_staff", store_map: "view", store_commission: false })).toBe(false);
    expect(canViewStoreCommission({ role: "store_staff", store_map: "view" })).toBe(false);
    expect(canViewStoreCommission({ role: "admin", store_map: null })).toBe(false);
    expect(canManageStoreCommission({ role: "super_admin", store_map: "design" })).toBe(true);
    expect(canManageStoreCommission({ role: "admin", store_map: "edit" })).toBe(true);
    expect(canManageStoreCommission({ role: "manager", store_map: "edit" })).toBe(true);
    expect(canManageStoreCommission({ role: "sales_staff", store_map: "edit" })).toBe(false);
    expect(canManageStoreCommission({ role: "analyst", store_map: "view" })).toBe(false);
    expect(canManageStoreCommission({ role: "store_staff", store_map: "view" })).toBe(false);
  });
});
