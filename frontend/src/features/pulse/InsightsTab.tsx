import { useApi } from "../../hooks/useApi";
import { pulseService } from "../../services/pulse";
import { STATUS } from "../products/display";
import { code as fmtCode, compact, fa, jalali, percent } from "./format";
import { CARD, FAINT, ScoreBadge, SectionTitle } from "./ui";

function DeltaPill({ pct }: { pct: number | null | undefined }) {
  if (pct == null) return null;
  const up = pct >= 0;
  return (
    <span
      className="inline-flex w-fit items-center gap-0.5 rounded-full px-1.5 py-px text-[10px] font-extrabold"
      style={{
        color: up ? "var(--delta-up)" : "var(--delta-down)",
        background: up ? "var(--delta-up-bg)" : "var(--delta-down-bg)",
      }}
    >
      {up ? "▲" : "▼"} {percent(Math.abs(pct), 1)}
    </span>
  );
}

export function InsightsTab({
  onOpenPost,
  onOpenProduct,
}: {
  onOpenPost: (id: number) => void;
  onOpenProduct: (code: string) => void;
}) {
  const { data, loading, error } = useApi(() => pulseService.insights(), []);

  if (error) return <div className="py-8 text-center text-[13px] text-muted">تحلیل عمیق بارگذاری نشد.</div>;
  if (loading || !data) return <div className="mt-4 h-72 animate-pulse rounded-[18px] bg-elevated" />;

  const { takeaways, funnel, velocity, format_lab, opportunities, top_revenue_posts, stories, audience } = data;
  const c = funnel.current;
  const d = funnel.deltas;

  return (
    <div className="space-y-6">
      {/* Actionable Takeaways */}
      {takeaways.length ? (
        <section className="rounded-[20px] border border-[var(--pulse)]/35 bg-[color-mix(in_srgb,var(--pulse)_8%,var(--surface))] p-4">
          <div className="mb-2 text-xs font-extrabold text-[var(--pulse-strong)]">جمع‌بندی هوشمند پیج</div>
          <div className="flex flex-wrap gap-2">
            {takeaways.map((line) => (
              <span key={line} className="rounded-xl border border-line bg-surface px-3 py-1.5 text-xs font-bold">
                {line}
              </span>
            ))}
          </div>
        </section>
      ) : null}

      {/* A2: Funnel */}
      <section>
        <SectionTitle note={`${fa(funnel.days)} روز گذشته در برابر دوره قبل`}>قیف تبدیل پیج تا سفارش آنلاین</SectionTitle>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {[
            {
              label: "Reach پیج",
              value: compact(c.reach),
              delta: d.reach_pct,
              sub: `خالص فالو: ${c.net_follows >= 0 ? "+" : ""}${fa(c.net_follows)}`,
            },
            {
              label: "بازدید پروفایل",
              value: compact(c.profile_views),
              delta: d.profile_views_pct,
              sub: c.profile_per_1k_reach != null ? `${fa(c.profile_per_1k_reach)} در هزار ریچ` : "در انتظار همگام‌سازی",
            },
            {
              label: "کلیک لینک سایت",
              value: compact(c.link_taps),
              delta: d.link_taps_pct,
              sub: c.link_per_profile_pct != null ? `${percent(c.link_per_profile_pct, 1)} از پروفایل` : "در انتظار همگام‌سازی",
            },
            {
              label: "سفارش آنلاین",
              value: fa(c.online_orders),
              delta: d.online_orders_pct,
              sub: c.orders_per_link_pct != null ? `تبدیل لینک: ${percent(c.orders_per_link_pct, 1)}` : "سفارش‌های واجد شرایط",
            },
            {
              label: "درآمد آنلاین",
              value: `${compact(c.online_revenue)} ت`,
              delta: d.online_revenue_pct,
              sub: `${fa(funnel.days)} روز`,
            },
          ].map((item) => (
            <div key={item.label} className={`${CARD} flex flex-col justify-between p-3.5`}>
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11.5px] text-muted">{item.label}</span>
                <DeltaPill pct={item.delta} />
              </div>
              <div className="my-1 text-[20px] font-black">{item.value}</div>
              <div className={`text-[10.5px] ${FAINT}`}>{item.sub}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Content Opportunities & Top Revenue Posts */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className={`${CARD} p-4`}>
          <SectionTitle note="پرفروش‌های ۲۸ روز اخیر بدون پست در ۱۴ روز گذشته">فرصت‌های تولید محتوا (آماده ریلز)</SectionTitle>
          {opportunities.length ? (
            <div className="divide-y divide-line text-xs">
              {opportunities.map((op) => {
                const st = op.status && op.status in STATUS ? STATUS[op.status] : null;
                return (
                  <button
                    key={op.code}
                    type="button"
                    onClick={() => onOpenProduct(op.code)}
                    className="flex w-full cursor-pointer items-center justify-between gap-2 py-2.5 text-right hover:opacity-80"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-bold">
                        <span className="truncate">{op.title}</span>
                        {st ? (
                          <span className="rounded px-1.5 py-px text-[10px]" style={{ color: st.color }}>
                            {st.label}
                          </span>
                        ) : null}
                      </div>
                      <div className={`text-[11px] ${FAINT}`}>
                        فروش ۲۸ روز: {fa(op.units_28)} عدد ·{" "}
                        {op.central_stock != null ? `موجودی مرکزی: ${fa(op.central_stock)}` : `کد ${fmtCode(op.code)}`}
                      </div>
                    </div>
                    <span className="flex-none rounded-lg border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10.5px] font-bold text-[var(--warning)]">
                      {op.days_since_post != null ? `${fa(op.days_since_post)} روز سکوت` : "بدون پست"}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="py-4 text-xs text-muted">همه محصولات پرفروش اخیراً پست داشته‌اند.</div>
          )}
        </div>

        <div className={`${CARD} p-4`}>
          <SectionTitle note="بر اساس فروش سایت بعد از انتشار (۳۰ روز اخیر)">پست‌های پول‌ساز و درآمد هر ۱۰۰۰ ویو (RPM)</SectionTitle>
          {top_revenue_posts.length ? (
            <div className="divide-y divide-line text-xs">
              {top_revenue_posts.map((row) => (
                <button
                  key={row.post_id}
                  type="button"
                  onClick={() => onOpenPost(row.post_id)}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 py-2.5 text-right hover:opacity-80"
                >
                  <div className="min-w-0">
                    <div className="truncate font-bold">{row.caption || "بدون کپشن"}</div>
                    <div className={`text-[11px] ${FAINT}`}>
                      ویو: {compact(row.views)} · فروش بعد از پست سایت: {fa(row.online_units)} عدد
                    </div>
                  </div>
                  <div className="flex-none text-left">
                    <div className="font-black text-emerald-400">{compact(row.online_revenue)} ت</div>
                    {row.rpm != null ? <div className={`text-[10.5px] ${FAINT}`}>RPM: {compact(row.rpm)} ت</div> : null}
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="py-4 text-xs text-muted">داده فروش سایت پس از پست برای ۳۰ روز اخیر ثبت نشده است.</div>
          )}
        </div>
      </section>

      {/* A3: Viral Velocity & Central Stock */}
      <section>
        <SectionTitle note="پست‌های ۷ روز اخیر با رشد ≥ ۱.۵ برابر میانه هم‌سن">شتاب‌سنج وایرال و موجودی انبار مرکزی</SectionTitle>
        {velocity.length ? (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {velocity.map((row) => (
              <div key={row.post_id} className={`${CARD} flex flex-col justify-between gap-2 p-4`}>
                <div className="flex items-start justify-between gap-3">
                  <button type="button" onClick={() => onOpenPost(row.post_id)} className="cursor-pointer text-right">
                    <div className="text-[13px] font-bold leading-6 hover:underline">{row.caption || "بدون کپشن"}</div>
                    <div className={`text-[11px] ${FAINT}`}>
                      سن: {fa(row.age_days)} روز · بازدید: {compact(row.views)} (میانه هم‌سن: {compact(row.baseline_views)})
                    </div>
                  </button>
                  <div className="flex flex-col items-end gap-1">
                    <ScoreBadge score={row.velocity_ratio} />
                    {row.low_stock ? (
                      <span className="rounded-md border border-rose-500/40 bg-rose-500/10 px-1.5 py-px text-[10px] font-bold text-rose-400">
                        موجودی مرکزی کم
                      </span>
                    ) : null}
                  </div>
                </div>
                {row.products.length ? (
                  <div className="flex flex-wrap gap-1.5 border-t border-line pt-2">
                    {row.products.map((p) => (
                      <button
                        key={p.code}
                        type="button"
                        onClick={() => onOpenProduct(p.code)}
                        className="cursor-pointer rounded-lg border border-line bg-elevated px-2 py-1 text-[11px]"
                      >
                        {p.title || `کد ${fmtCode(p.code)}`}
                        {p.central_stock != null ? ` · موجودی مرکزی: ${fa(p.central_stock)}` : ""}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <div className={`${CARD} p-4 text-xs text-muted`}>در ۷ روز اخیر پستی با شتاب بیش از ۱.۵ برابر میانه ثبت نشده است.</div>
        )}
      </section>

      {/* A4: Format Lab */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className={`${CARD} p-4`}>
          <SectionTitle note="ریلز غیرتازه">آزمایشگاه طول ویدیو (Duration)</SectionTitle>
          <div className="divide-y divide-line text-xs">
            {format_lab.durations.map((b) => (
              <div key={b.key} className="grid grid-cols-[1.1fr_0.5fr_0.8fr_0.8fr_0.7fr_0.6fr] items-center gap-2 py-2.5">
                <span className="font-bold">{b.label}</span>
                <span className="text-muted">{fa(b.count)}</span>
                <span>ویو: {compact(b.median_views)}</span>
                <span>رد: {percent(b.median_skip, 1)}</span>
                <span>ذخیره: {percent(b.median_save_rate, 1)}</span>
                <span className="text-left">
                  <ScoreBadge score={b.median_score} />
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className={`${CARD} p-4`}>
          <SectionTitle note="پست‌های محصول‌دار">اثر نوشتن قیمت در کپشن</SectionTitle>
          <div className="divide-y divide-line text-xs">
            {format_lab.caption_price.map((g) => (
              <div key={g.key} className="grid grid-cols-[1.2fr_0.5fr_0.8fr_0.8fr_0.7fr_0.6fr] items-center gap-2 py-3">
                <span className="font-bold">{g.label}</span>
                <span className="text-muted">{fa(g.count)}</span>
                <span>ویو: {compact(g.median_views)}</span>
                <span>ذخیره: {compact(g.median_saves)}</span>
                <span>نرخ: {percent(g.median_save_rate, 1)}</span>
                <span className="text-left">
                  <ScoreBadge score={g.median_score} />
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* A1: Stories */}
      <section>
        <SectionTitle note={`۱۴ روز اخیر (${fa(stories.total_stories)} استوری)`}>استوری‌ها و محصولات معرفی‌شده</SectionTitle>
        {stories.available ? (
          <div className={`${CARD} divide-y divide-line px-4 py-1`}>
            {stories.stories.slice(0, 12).map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs">
                <div className="min-w-0">
                  <div className="font-bold">{s.caption || "استوری بدون متن"}</div>
                  <div className={`text-[11px] ${FAINT}`}>
                    {jalali(s.published_at, { month: "short", day: "numeric" })} · بازدید: {compact(s.views)} · ریچ: {compact(s.reach)} · ریپلای: {fa(s.replies ?? 0)}
                    {s.link_clicks ? ` · کلیک لینک: ${fa(s.link_clicks)}` : ""}
                  </div>
                </div>
                {s.products.length ? (
                  <div className="flex flex-wrap gap-1.5">
                    {s.products.map((p) => (
                      <button
                        key={p.code}
                        type="button"
                        onClick={() => onOpenProduct(p.code)}
                        className="cursor-pointer rounded-lg border border-line bg-elevated px-2 py-0.5 text-[11px]"
                      >
                        {p.title || `کد ${fmtCode(p.code)}`}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <div className={`${CARD} p-4 text-xs text-muted`}>هنوز استوری‌ای از Zernio همگام‌سازی نشده است (در سینک‌های بعدی ذخیره می‌شود).</div>
        )}
      </section>

      {/* A5: Audience vs Buyers */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className={`${CARD} p-4`}>
          <SectionTitle note="۹۰ روز اخیر">شهرهای خریداران واقعی (سفارش آنلاین)</SectionTitle>
          <div className="divide-y divide-line text-xs">
            {audience.buyer_cities.map((c) => (
              <div key={c.name} className="flex items-center justify-between py-2">
                <span className="font-bold">{c.name}</span>
                <span className="text-muted">
                  {fa(c.orders)} سفارش ({percent(c.share_pct, 1)})
                </span>
              </div>
            ))}
          </div>
        </div>
        <div className={`${CARD} p-4`}>
          <SectionTitle note="Zernio">دموگرافیک فالوورهای اینستاگرام</SectionTitle>
          {audience.available ? (
            <div className="divide-y divide-line text-xs">
              {audience.ig_cities.map((c) => (
                <div key={c.name} className="flex items-center justify-between py-2">
                  <span className="font-bold">{c.name}</span>
                  <span className="text-muted">{c.share != null ? percent(c.share, 1) : "—"}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className="py-4 text-xs text-muted">داده دموگرافیک هنوز از Zernio دریافت نشده است (در اسنپ‌شات شبانه بررسی می‌شود).</div>
          )}
        </div>
      </section>
    </div>
  );
}
