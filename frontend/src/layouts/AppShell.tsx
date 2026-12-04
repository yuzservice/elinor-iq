import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useTheme } from "../theme/ThemeProvider";
import {
  IconCustomers,
  IconHome,
  IconLogout,
  IconProducts,
  IconSales,
  IconSettings,
  IconCalls,
  IconPulse,
  IconStore,
} from "../components/Icons";
import { useBranding } from "../lib/branding";
import {
  SALES_SUB_ITEMS,
  STORE_SUB_ITEMS,
  canViewInvoices,
  canViewStoreCommission,
  salesSubActive,
  showsSettings,
  staffRoleLabel,
  storeSubActive,
  visibleNavItems,
} from "../lib/nav";
import { Sidebar } from "./Sidebar";

const ICONS = {
  home: IconHome,
  sales: IconSales,
  customers: IconCustomers,
  products: IconProducts,
  calls: IconCalls,
  pulse: IconPulse,
  store: IconStore,
};

function MobileThemeToggle() {
  const { preference, setPreference } = useTheme();
  const isDark =
    preference === "dark" ||
    (preference === "system" &&
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches);

  return (
    <button
      type="button"
      onClick={() => setPreference(isDark ? "light" : "dark")}
      className="h-8 w-8 rounded-xl bg-elevated border border-line flex items-center justify-center text-xs shadow-sm hover:bg-hover active:scale-95 transition-all text-ink"
      title={isDark ? "تغییر به حالت روشن" : "تغییر به حالت تیره"}
      aria-label="تغییر تم"
    >
      {isDark ? "☀️" : "🌙"}
    </button>
  );
}

export function AppShell() {
  const { user, logout } = useAuth();
  const branding = useBranding();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMobileMenuOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileMenuOpen]);

  return (
    <div className="flex min-h-screen bg-canvas text-ink transition-colors">
      
      {/* 1. DESKTOP SIDEBAR (Modular, Redesigned & Responsive) */}
      <Sidebar />

      {/* 2. MAIN CONTENT AREA */}
      <div className="min-w-0 flex-1 flex flex-col">
        
        {/* Mobile Top Header */}
        <header className="lg:hidden sticky top-0 z-40 flex items-center justify-between border-b border-line bg-surface/90 backdrop-blur-xl px-4 py-2.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="باز کردن منو"
              aria-expanded={mobileMenuOpen}
              className="h-9 w-9 rounded-xl bg-elevated border border-line flex items-center justify-center text-ink hover:bg-hover active:scale-95 transition-all cursor-pointer"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                <line x1="4" y1="7" x2="20" y2="7" />
                <line x1="4" y1="12" x2="20" y2="12" />
                <line x1="4" y1="17" x2="20" y2="17" />
              </svg>
            </button>
            {branding.logo_data_url ? (
              <img
                src={branding.logo_data_url}
                alt={branding.brand_eyebrow}
                className="h-7 w-7 rounded-xl border border-line bg-elevated object-contain p-0.5 shadow-sm"
              />
            ) : (
              <div className="h-7 w-7 rounded-xl bg-accent flex items-center justify-center font-bold text-white text-xs shadow-md">
                {branding.logo_text}
              </div>
            )}
            <div>
              <div className="text-[9px] text-accent font-black tracking-wider uppercase">
                {branding.brand_eyebrow}
              </div>
              <div className="text-xs font-extrabold text-ink leading-none">{branding.header_title}</div>
            </div>
          </div>

          {/* Compact Mobile Actions: 1-click theme icon + Avatar */}
          <div className="flex items-center gap-2">
            <MobileThemeToggle />
            <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-accent/15 text-[10px] font-bold text-accent border border-accent/25">
              {user?.username?.slice(0, 2).toUpperCase() || "AD"}
            </div>
          </div>
        </header>

        {/* Page Content Canvas */}
        <main className="flex-1 w-full max-w-7xl mx-auto p-3.5 sm:p-6 lg:p-8 space-y-5 sm:space-y-6 pb-6 lg:pb-8">
          <Outlet />
        </main>

        {/* Mobile Hamburger Drawer */}
        {mobileMenuOpen ? (
          <div className="lg:hidden fixed inset-0 z-50 flex">
            <div
              className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
              onClick={() => setMobileMenuOpen(false)}
              aria-hidden="true"
            />
            <nav
              aria-label="منوی موبایل"
              className="relative z-10 flex h-full w-[280px] max-w-[85vw] flex-col justify-between border-l border-line bg-surface p-4 shadow-2xl overflow-y-auto"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-line pb-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {branding.logo_data_url ? (
                      <img
                        src={branding.logo_data_url}
                        alt={branding.brand_eyebrow}
                        className="h-8 w-8 rounded-xl border border-line bg-elevated object-contain p-0.5 shrink-0"
                      />
                    ) : (
                      <div className="h-8 w-8 rounded-xl bg-accent text-on-accent flex items-center justify-center font-black text-xs shrink-0">
                        {branding.logo_text}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-[9px] font-extrabold tracking-widest text-accent uppercase leading-none">
                        {branding.brand_eyebrow}
                      </div>
                      <div className="text-xs font-extrabold text-ink truncate mt-1 leading-none">
                        {branding.header_title}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    aria-label="بستن منو"
                    className="h-8 w-8 rounded-xl border border-line bg-elevated text-muted hover:text-ink flex items-center justify-center cursor-pointer"
                  >
                    ✕
                  </button>
                </div>

                <div className="space-y-1">
                  {visibleNavItems(user).map((item) => {
                    const Icon = ICONS[item.key];
                    const isStoreGroup = item.key === "store" && canViewStoreCommission(user);
                    const inStore = pathname.startsWith("/store");
                    const inSales = pathname === "/" || pathname.startsWith("/invoices");

                    if (item.key === "home" && canViewInvoices(user)) {
                      return (
                        <div key={item.to} className="space-y-1">
                          <div className={`flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold ${inSales ? "text-accent font-bold" : "text-muted"}`}>
                            <Icon />
                            <span>{item.label}</span>
                          </div>
                          <div className="ms-4 ps-3 border-s border-line space-y-1">
                            {SALES_SUB_ITEMS.map((sub) => (
                              <NavLink
                                key={sub.to}
                                to={sub.to}
                                end={sub.to === "/"}
                                className={() =>
                                  `block rounded-xl px-3 py-2 text-xs font-semibold no-underline transition-all ${
                                    salesSubActive(sub.key, pathname)
                                      ? "bg-accent text-on-accent font-bold shadow-md shadow-accent/25"
                                      : "text-muted hover:text-ink hover:bg-hover"
                                  }`
                                }
                              >
                                {sub.label}
                              </NavLink>
                            ))}
                          </div>
                        </div>
                      );
                    }

                    if (isStoreGroup) {
                      return (
                        <div key={item.to} className="space-y-1">
                          <div className={`flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-semibold ${inStore ? "text-accent font-bold" : "text-muted"}`}>
                            <Icon />
                            <span>{item.label}</span>
                          </div>
                          <div className="ms-4 ps-3 border-s border-line space-y-1">
                            {STORE_SUB_ITEMS.map((sub) => {
                              const active = storeSubActive(sub.key, pathname);
                              return (
                                <NavLink
                                  key={sub.to}
                                  to={sub.to}
                                  end={sub.to === "/store"}
                                  className={() =>
                                    `block rounded-xl px-3 py-2 text-xs font-semibold no-underline transition-all ${
                                      active
                                        ? "bg-accent text-on-accent font-bold shadow-md shadow-accent/25"
                                        : "text-muted hover:text-ink hover:bg-hover"
                                    }`
                                  }
                                >
                                  {sub.label}
                                </NavLink>
                              );
                            })}
                          </div>
                        </div>
                      );
                    }

                    return (
                      <NavLink
                        key={item.to}
                        to={item.to}
                        end={item.to === "/"}
                        className={({ isActive }) =>
                          `flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-semibold no-underline transition-all ${
                            isActive
                              ? "bg-accent text-on-accent font-bold shadow-md shadow-accent/25"
                              : "text-muted hover:text-ink hover:bg-hover"
                          }`
                        }
                      >
                        <Icon />
                        <span>{item.label}</span>
                      </NavLink>
                    );
                  })}

                  {showsSettings(user) ? (
                    <NavLink
                      to="/settings"
                      className={({ isActive }) =>
                        `flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-semibold no-underline transition-all ${
                          isActive
                            ? "bg-accent text-on-accent font-bold shadow-md shadow-accent/25"
                            : "text-muted hover:text-ink hover:bg-hover"
                        }`
                      }
                    >
                      <IconSettings />
                      <span>تنظیمات</span>
                    </NavLink>
                  ) : null}
                </div>
              </div>

              <div className="space-y-2 border-t border-line pt-3 mt-4">
                <div className="flex items-center gap-2.5 px-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent/15 text-xs font-bold text-accent border border-accent/25 shrink-0">
                    {user?.username?.slice(0, 2).toUpperCase() || "AD"}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-ink truncate">{user?.username || "admin"}</div>
                    <div className="text-[11px] text-muted truncate">{staffRoleLabel(user?.role) ?? "مدیر ارشد"}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    setMobileMenuOpen(false);
                    await logout();
                    navigate("/login");
                  }}
                  className="w-full flex items-center justify-center gap-2 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2.5 text-xs font-bold text-danger hover:bg-danger/15 cursor-pointer"
                >
                  <IconLogout />
                  <span>خروج از پنل</span>
                </button>
              </div>
            </nav>
          </div>
        ) : null}

      </div>

    </div>
  );
}
