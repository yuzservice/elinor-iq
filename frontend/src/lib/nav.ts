export const NAV_ITEMS = [
  { to: "/", label: "فروش", key: "home" },
  { to: "/customers", label: "مشتریان", key: "customers" },
  { to: "/products", label: "محصولات", key: "products" },
  { to: "/store", label: "فروشگاه", key: "store" },
  { to: "/calls", label: "مرکز تماس", key: "calls" },
  { to: "/pulse", label: "پالس اینستاگرام", key: "pulse" },
] as const;

/** Sub-items of «فروش»: the dashboard itself and the invoice list (every branch plus the online channel). */
export const SALES_SUB_ITEMS = [
  { to: "/", label: "نمای کلی", key: "overview" },
  { to: "/invoices", label: "فاکتورها", key: "invoices" },
] as const;

export const STORE_SUB_ITEMS = [
  { to: "/store", label: "چیدمان", key: "racks" },
  { to: "/store/commission", label: "پورسانت", key: "commission" },
] as const;

export const SALES_AGENT_ROLE = "sales_agent";
export const CONTENT_ROLE = "content";
export const SALES_STAFF_ROLE = "sales_staff";
export const STORE_STAFF_ROLE = "store_staff";
const MANAGE_COMMISSION_ROLES = new Set(["super_admin", "admin", "manager"]);
/** «فروش ← فاکتورها» — mirrors `INVOICE_ROLES` in `apps/accounts/permissions.py`. */
const INVOICE_ROLES = new Set(["super_admin", "admin", "manager", "analyst", "staff", "sales_staff"]);

type NavUser = {
  role: string;
  can_manage_calls?: boolean;
  features?: { pulse?: boolean };
  store_map?: "design" | "edit" | "view" | null;
  store_commission?: boolean;
  store_commission_manage?: boolean;
} | null;

/** Which «فروش» sub-item a path belongs to. */
export function salesSubActive(key: string, pathname: string): boolean {
  if (key === "invoices") return pathname.startsWith("/invoices");
  return pathname === "/";
}

/** Which «فروشگاه» sub-item a path belongs to. */
export function storeSubActive(key: string, pathname: string): boolean {
  if (key === "commission") return pathname.startsWith("/store/commission");
  return pathname.startsWith("/store") && !pathname.startsWith("/store/commission");
}

/** «فروش ← فاکتورها»: the report roles; store-floor-only staff and agents stay out. */
export function canViewInvoices(user: NavUser): boolean {
  return INVOICE_ROLES.has(user?.role ?? "");
}

/** «فروشگاه ← پورسانت»: visible store roles except store-floor-only staff. */
export function canViewStoreCommission(user: NavUser): boolean {
  if (!user?.store_map || user.role === STORE_STAFF_ROLE) return false;
  return user.store_commission ?? true;
}

/** Create/edit/delete store lines and commission staff: managers only. */
export function canManageStoreCommission(user: NavUser): boolean {
  if (!canViewStoreCommission(user) || !user) return false;
  return user.store_commission_manage ?? MANAGE_COMMISSION_ROLES.has(user.role);
}

/** Agents see only the Call Center, the content team only Pulse, store staff only the store map; Pulse needs
 * me.features.pulse and «فروشگاه» needs me.store_map. */
export function visibleNavItems(user: NavUser) {
  if (user?.role === SALES_AGENT_ROLE) return NAV_ITEMS.filter((item) => item.key === "calls");
  if (user?.role === CONTENT_ROLE) return NAV_ITEMS.filter((item) => item.key === "pulse" && user.features?.pulse);
  if (user?.role === STORE_STAFF_ROLE) return NAV_ITEMS.filter((item) => item.key === "store");
  return NAV_ITEMS.filter(
    (item) =>
      (item.key !== "calls" || user?.can_manage_calls) &&
      (item.key !== "pulse" || user?.features?.pulse) &&
      (item.key !== "store" || user?.store_map),
  );
}

/** Sidebar subtitle for the non-manager roles; null for managers. */
export function staffRoleLabel(role?: string) {
  const labels: Record<string, string> = {
    [SALES_AGENT_ROLE]: "کارشناس تماس",
    [CONTENT_ROLE]: "تیم محتوا",
    [SALES_STAFF_ROLE]: "کارمند فروش",
    [STORE_STAFF_ROLE]: "کارمند فروشگاه حضوری",
  };
  return labels[role ?? ""] ?? null;
}

/** Roles limited to one section, and sales staff, never see settings. */
export function showsSettings(user: NavUser) {
  return ![SALES_AGENT_ROLE, CONTENT_ROLE, STORE_STAFF_ROLE, SALES_STAFF_ROLE].includes(user?.role ?? "");
}

export const PRODUCT_NAV_LABEL = "محصولات";
