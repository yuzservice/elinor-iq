import { useCallback, useState } from "react";
import { useApi } from "../hooks/useApi";
import { pulseService } from "../services/pulse";
import { compact, fa } from "../features/pulse/format";
import { HomeTab } from "../features/pulse/HomeTab";
import { HoursTab } from "../features/pulse/HoursTab";
import { InsightsTab } from "../features/pulse/InsightsTab";
import { ProductsTab } from "../features/pulse/ProductsTab";
import { PostSheetBody, ProductSheetBody } from "../features/pulse/Sheets";
import type { PulseStatus } from "../features/pulse/types";
import { Sheet } from "../features/pulse/ui";

type Tab = "home" | "products" | "hours" | "insights" | "chat";

const TABS: { key: Tab; label: string; ai?: boolean }[] = [
  { key: "home", label: "ویترین و پست‌ها" },
  { key: "products", label: "محصولات" },
  { key: "hours", label: "ساعت طلایی" },
  { key: "insights", label: "تحلیل عمیق" },
  { key: "chat", label: "دستیار", ai: true },
];

type SheetState = { type: "post"; id: number } | { type: "product"; code: string } | null;

function StatusPill({ status }: { status: PulseStatus }) {
  const hours = status.hours_since_sync;
  const age = hours == null ? "هنوز همگام نشده" : hours < 1 ? "کمتر از یک ساعت پیش" : `${fa(Math.floor(hours))} ساعت پیش`;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-elevated px-2.5 py-0.5 text-[11px] text-muted">
      <span
        className={`h-[7px] w-[7px] rounded-full ${
          status.last_error ? "bg-[var(--danger)]" : status.stale ? "bg-[var(--warning)]" : "bg-[var(--delta-up)]"
        }`}
      />
      <span>
        @{status.handle} · {age}
      </span>
    </span>
  );
}

function Banner({ status }: { status: PulseStatus }) {
  if (status.last_error) {
    return (
      <div className="mt-3 rounded-xl border border-[var(--danger)]/40 bg-[var(--delta-down-bg)] px-3 py-2 text-xs text-[var(--danger)]">
        اتصال Zernio قطع است. آخرین تلاش برای همگام‌سازی ناموفق بود.
      </div>
    );
  }
  if (status.stale && status.hours_since_sync != null) {
    return (
      <div className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-[var(--warning)]">
        آخرین به‌روزرسانی: {fa(Math.floor(status.hours_since_sync))} ساعت پیش. عددها ممکن است قدیمی باشند.
      </div>
    );
  }
  return null;
}

export function PulsePage() {
  const [tab, setTab] = useState<Tab>("home");
  const [sheet, setSheet] = useState<SheetState>(null);
  const { data: home, loading, error } = useApi(() => pulseService.home(), []);
  const close = useCallback(() => setSheet(null), []);
  const openPost = useCallback((id: number) => setSheet({ type: "post", id }), []);
  const openProduct = useCallback((code: string) => setSheet({ type: "product", code }), []);
  const status = home?.status;
  const tabs = TABS.filter((item) => !item.ai || status?.ai_enabled);

  return (
    <div className="mx-auto max-w-[1360px] pb-12">
      {/* Instagram-style Profile Bar */}
      <header className="flex flex-wrap items-center justify-between gap-4 rounded-[24px] border border-line bg-surface px-5 py-4 shadow-[var(--shadow)]">
        <div className="flex items-center gap-3.5">
          <div
            className="h-[58px] w-[58px] flex-none rounded-full p-[3px]"
            style={{ background: "linear-gradient(135deg, #f58529 0%, #dd2a7b 52%, #8134af 100%)" }}
          >
            <div className="grid h-full w-full place-items-center rounded-full border-2 border-surface bg-canvas text-[20px] font-black text-[var(--pulse-strong)]">
              E
            </div>
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="m-0 text-[18px] font-black">پالس اینستاگرام</h1>
              {status ? <StatusPill status={status} /> : null}
            </div>
            {status ? (
              <div className="mt-1 flex flex-wrap gap-4 text-xs text-muted">
                {status.followers_count != null ? (
                  <span>
                    <strong className="font-extrabold text-ink">{compact(status.followers_count)}</strong> فالوور
                  </span>
                ) : null}
                {status.total_posts != null ? (
                  <span>
                    <strong className="font-extrabold text-ink">{fa(status.total_posts)}</strong> پست تحلیلی
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        <nav role="tablist" aria-label="بخش‌های پالس" className="flex flex-wrap items-center gap-2">
          {tabs.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={tab === item.key}
              onClick={() => {
                setTab(item.key);
                setSheet(null);
              }}
              className={`cursor-pointer rounded-xl border px-3.5 py-2 text-[12.5px] font-bold transition-colors ${
                tab === item.key
                  ? "border-[var(--pulse)] bg-[var(--pulse)] text-[var(--pulse-ink)]"
                  : "border-line bg-elevated text-muted hover:text-ink"
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </header>

      {status ? <Banner status={status} /> : null}

      {error ? <div className="py-10 text-center text-sm text-muted">پالس بارگذاری نشد.</div> : null}
      {loading && !home ? (
        <div className="mt-4 space-y-3">
          <div className="h-36 animate-pulse rounded-[20px] bg-elevated" />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="h-64 animate-pulse rounded-[20px] bg-elevated" />
            ))}
          </div>
        </div>
      ) : null}
      {home && !home.status.has_data ? <div className="py-10 text-center text-sm text-muted">هنوز داده‌ای همگام‌سازی نشده.</div> : null}

      {home && home.status.has_data ? (
        <div key={tab} className="pulse-rise">
          {tab === "home" ? <HomeTab data={home} onOpenPost={openPost} onOpenProduct={openProduct} /> : null}
          {tab === "products" ? <ProductsTab onOpenProduct={openProduct} /> : null}
          {tab === "hours" ? <HoursTab /> : null}
          {tab === "insights" ? <InsightsTab onOpenPost={openPost} onOpenProduct={openProduct} /> : null}
        </div>
      ) : null}

      <Sheet open={sheet !== null} onClose={close} label={sheet?.type === "product" ? "جزئیات محصول" : "جزئیات پست"}>
        {sheet?.type === "post" ? <PostSheetBody key={sheet.id} id={sheet.id} onOpenProduct={openProduct} /> : null}
        {sheet?.type === "product" ? <ProductSheetBody key={sheet.code} productCode={sheet.code} onOpenPost={openPost} /> : null}
      </Sheet>
    </div>
  );
}
