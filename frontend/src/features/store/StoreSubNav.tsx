import { NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../../hooks/useAuth";
import { canViewStoreCommission } from "../../lib/nav";

/** Mobile-only «فروشگاه» submenu switch (desktop renders «رگال‌ها» and «پورسانت» inside the Sidebar). */
export function StoreSubNav() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  if (!canViewStoreCommission(user)) return null;
  const isCommission = pathname.startsWith("/store/commission");
  const itemClass = (active: boolean) =>
    `flex-1 text-center rounded-[10px] py-2 text-[12.5px] font-semibold no-underline transition-colors ${
      active ? "bg-accent text-on-accent font-bold shadow-sm" : "text-muted hover:text-ink"
    }`;

  return (
    <nav aria-label="زیرمنوی فروشگاه" className="lg:hidden flex gap-1.5 rounded-[14px] border border-line bg-surface p-1.5">
      <NavLink to="/store" end className={itemClass(!isCommission)}>
        رگال‌ها
      </NavLink>
      <NavLink to="/store/commission" className={itemClass(isCommission)}>
        پورسانت
      </NavLink>
    </nav>
  );
}
