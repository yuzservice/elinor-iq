import { NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../../hooks/useAuth";
import { SALES_SUB_ITEMS, canViewInvoices, salesSubActive } from "../../lib/nav";

/** Mobile-only «فروش» submenu switch (desktop renders the same items inside the Sidebar). */
export function SalesSubNav() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const items = SALES_SUB_ITEMS.filter((sub) => sub.key !== "invoices" || canViewInvoices(user));
  if (items.length < 2) return null;
  const itemClass = (active: boolean) =>
    `flex-1 text-center rounded-[10px] py-2 text-[12.5px] font-semibold no-underline transition-colors ${
      active ? "bg-accent text-on-accent font-bold shadow-sm" : "text-muted hover:text-ink"
    }`;

  return (
    <nav aria-label="زیرمنوی فروش" className="lg:hidden flex gap-1.5 rounded-[14px] border border-line bg-surface p-1.5">
      {items.map((sub) => (
        <NavLink key={sub.to} to={sub.to} end={sub.to === "/"} className={itemClass(salesSubActive(sub.key, pathname))}>
          {sub.label}
        </NavLink>
      ))}
    </nav>
  );
}
