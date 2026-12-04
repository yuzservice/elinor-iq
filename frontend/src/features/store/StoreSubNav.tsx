import { NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../../hooks/useAuth";
import { STORE_SUB_ITEMS, canViewStoreCommission, canViewStoreInvoices, storeSubActive } from "../../lib/nav";

/** Mobile-only «فروشگاه» submenu switch (desktop renders the same items inside the Sidebar). */
export function StoreSubNav() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const items = STORE_SUB_ITEMS.filter(
    (sub) => (sub.key !== "commission" || canViewStoreCommission(user)) && (sub.key !== "invoices" || canViewStoreInvoices(user)),
  );
  if (items.length < 2) return null;
  const itemClass = (active: boolean) =>
    `flex-1 text-center rounded-[10px] py-2 text-[12.5px] font-semibold no-underline transition-colors ${
      active ? "bg-accent text-on-accent font-bold shadow-sm" : "text-muted hover:text-ink"
    }`;

  return (
    <nav aria-label="زیرمنوی فروشگاه" className="lg:hidden flex gap-1.5 rounded-[14px] border border-line bg-surface p-1.5">
      {items.map((sub) => (
        <NavLink key={sub.to} to={sub.to} end={sub.to === "/store"} className={itemClass(storeSubActive(sub.key, pathname))}>
          {sub.label}
        </NavLink>
      ))}
    </nav>
  );
}
