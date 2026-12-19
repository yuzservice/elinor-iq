import { useState } from "react";
import { useApi } from "../../hooks/useApi";
import { pulseService } from "../../services/pulse";
import { STATUS } from "../products/display";
import { bandColor, code as fmtCode, compact, coverGradient, fa, GROUP_LABEL, KIND_LABEL, percent, postTitle, scoreBand, scoreText } from "./format";
import type { Band, KpiCard, PostCard, PostSegment, PulseHome } from "./types";
import { CARD, CountUp, FAINT } from "./ui";

const KPI_META: Record<KpiCard["key"], { title: string; badge: string }> = {
  views: { title: "بازدید ۷ روز", badge: "" },
  reach: { title: "Reach", badge: "۷ روز" },
  er: { title: "نرخ تعامل", badge: "میانه" },
  skip: { title: "رد شدن ثانیه اول", badge: "ریل" },
};

const BAND_LABEL: Record<Exclude<Band, null>, string> = {
  great: "عالی",
  good: "خوب",
  mid: "متوسط",
  bad: "ضعیف",
};

const SEGMENT_DEFS: { key: "all" | PostSegment; label: string }[] = [
  { key: "all", label: "همه" },
  { key: "star", label: "⭐ ستاره" },
  { key: "viral_low", label: "🎬 محتوای قوی، فروش کم" },
  { key: "hidden_gem", label: "💎 فروش قوی، محتوای ضعیف" },
  { key: "fix", label: "🛠 نیاز به اصلاح" },
];

const SEGMENT_STYLE: Record<PostSegment, { label: string; color: string }> = {
  star: { label: "⭐ ستاره", color: "var(--s-great)" },
  viral_low: { label: "🎬 محتوای قوی، فروش کم", color: "var(--s-good)" },
  hidden_gem: { label: "💎 فروش قوی، محتوای ضعیف", color: "var(--s-mid)" },
  fix: { label: "🛠 نیاز به اصلاح", color: "var(--s-bad)" },
};

function kpiValue(card: KpiCard, value: number | null) {
  return card.key === "er" || card.key === "skip" ? percent(value, 1) : compact(value);
}

function Kpi({ card, postsCount, index }: { card: KpiCard; postsCount: number; index: number }) {
  const color = card.good === false ? "var(--delta-down)" : "var(--delta-up)";
  const meta = KPI_META[card.key];
  const badge = card.key === "views" ? `${fa(postsCount)} پست` : meta.badge;
  return (
    <div className={`${CARD} pulse-rise flex flex-col justify-between p-3.5`} style={{ animationDelay: `${index * 50}ms` }}>
      <div className="flex items-center justify-between text-[11.5px] text-muted">
        <span>{meta.title}</span>
        <span>{badge}</span>
      </div>
      <div className="my-1 text-[21px] font-black tracking-tight">
        <CountUp value={card.value} format={(value) => kpiValue(card, value)} />
      </div>
      {card.change_pct != null ? (
        <span
          className="inline-flex w-fit items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-extrabold"
          style={{ color, background: card.good === false ? "var(--delta-down-bg)" : "var(--delta-up-bg)" }}
        >
          {card.change_pct > 0 ? "▲" : "▼"} {percent(Math.abs(card.change_pct))}
          {card.key === "skip" && card.good ? " بهتر" : ""}
        </span>
      ) : null}
      <div className={`mt-1 text-[10.5px] ${FAINT}`}>
        {card.key === "skip" ? "هدف: زیر ۶۵٪" : `هفته‌ی قبل: ${kpiValue(card, card.previous)}`}
      </div>
    </div>
  );
}

function IgFeedCard({
  post,
  onSelect,
}: {
  post: PostCard;
  onSelect: () => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const b = post.band ?? scoreBand(post.score);
  const bColor = bandColor(b);
  const seg = post.segment ? SEGMENT_STYLE[post.segment] : null;
  const products = post.products ?? [];

  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex cursor-pointer flex-col overflow-hidden rounded-[20px] border-[1.5px] bg-surface text-right transition-all duration-150 hover:-translate-y-0.5 hover:shadow-[var(--shadow)]"
      style={{
        borderColor: `color-mix(in srgb, ${bColor} 40%, var(--line))`,
      }}
    >
      {/* Cover */}
      <div
        className="relative flex aspect-[4/4.5] w-full flex-col justify-between overflow-hidden p-2.5 text-white"
        style={{ background: coverGradient(post) }}
      >
        {post.thumb && !imgFailed ? (
          <img
            src={post.thumb}
            alt=""
            loading="lazy"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : null}
        <div
          className="pointer-events-none absolute inset-0"
          style={{ background: "linear-gradient(180deg, rgba(0,0,0,0.45) 0%, transparent 42%, rgba(0,0,0,0.86) 100%)" }}
        />

        {/* Top Badges */}
        <div className="relative z-10 flex items-center justify-between gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/70 px-2.5 py-1 text-[10.5px] font-extrabold backdrop-blur">
            {post.group === "reel" ? "▶ ریل" : "❐ اسلاید"}
            {products.length ? ` · ${fa(products.length)} محصول` : ""}
          </span>
          <span
            title={`نسبت بازدید به میانه‌ی ${GROUP_LABEL[post.group]}‌های پیج`}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-black text-white backdrop-blur"
            style={{ background: b ? `color-mix(in srgb, ${bColor} 88%, black)` : "rgba(0,0,0,0.6)" }}
          >
            {b ? `${BAND_LABEL[b]} · ` : ""}
            {scoreText(post.score)} میانه
          </span>
        </div>

        {/* Bottom Bold SVG Icon Stats Bar */}
        <div className="relative z-10 grid w-full grid-cols-3 gap-1 rounded-xl border border-white/15 bg-black/70 px-2 py-1.5 backdrop-blur">
          <span className="flex items-center justify-center gap-1 text-[11.5px] font-black">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="h-3.5 w-3.5 opacity-90">
              <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
            {compact(post.views)}
          </span>
          <span className="flex items-center justify-center gap-1 text-[11.5px] font-black">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="h-3.5 w-3.5 opacity-90">
              <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
            </svg>
            {compact(post.saves)}
          </span>
          <span className="flex items-center justify-center gap-1 text-[11.5px] font-black">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" className="h-3.5 w-3.5 opacity-90">
              <line x1="22" y1="2" x2="11" y2="13" />
              <polygon points="22 2 15 22 11 13 2 9 22 2" />
            </svg>
            {compact(post.shares)}
          </span>
        </div>
      </div>

      {/* Card Footer */}
      <div className="flex flex-1 flex-col gap-2 p-3">
        <div className="flex items-center justify-between gap-1.5">
          {seg ? (
            <span
              className="inline-flex w-fit items-center rounded-full px-2 py-0.5 text-[10px] font-extrabold"
              style={{ color: seg.color, background: `color-mix(in srgb, ${seg.color} 15%, transparent)` }}
            >
              {seg.label}
            </span>
          ) : (
            <span className="text-[10px] text-muted">{KIND_LABEL[post.kind]}</span>
          )}
        </div>

        <div className="truncate text-xs font-extrabold">{postTitle(post.caption, 55)}</div>

        {products.length ? (
          <div className="flex flex-col gap-1.5">
            {products.map((prod) => {
              const st = prod.status && prod.status in STATUS ? STATUS[prod.status] : null;
              return (
                <div key={prod.code} className="rounded-[11px] border border-line bg-elevated px-2 py-1.5">
                  <div className="flex items-center justify-between gap-1.5 text-[11px] font-bold">
                    <span className="truncate">{prod.title || `کد ${fmtCode(prod.code)}`}</span>
                    {st ? (
                      <span
                        className="inline-flex flex-none items-center gap-1 rounded-full border border-line bg-surface px-1.5 py-px text-[9.5px] font-bold"
                        style={{ color: st.color }}
                      >
                        <i className="h-1.5 w-1.5 rounded-full" style={{ background: st.color }} />
                        {st.label}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1.5 grid grid-cols-3 gap-1.5 border-t border-line/60 pt-2 text-center">
                    <div className="flex flex-col justify-between rounded-lg bg-surface/80 px-1 py-1.5" title="فروش بعد از پست سایت">
                      <div className="whitespace-nowrap text-[9.5px] leading-4 text-muted">سایت بعد پست</div>
                      <div className="mt-0.5 text-[13px] font-black text-ink">{fa(prod.since_post_online_units)}</div>
                    </div>
                    <div className="flex flex-col justify-between rounded-lg bg-surface/80 px-1 py-1.5" title="فروش کل سایت">
                      <div className="whitespace-nowrap text-[9.5px] leading-4 text-muted">کل سایت</div>
                      <div className="mt-0.5 text-[13px] font-black text-ink">{fa(prod.total_online_units)}</div>
                    </div>
                    <div className="flex flex-col justify-between rounded-lg bg-surface/80 px-1 py-1.5" title="فروش کل (سایت و شعب)">
                      <div className="whitespace-nowrap text-[9.5px] leading-4 text-muted">فروش کل</div>
                      <div className="mt-0.5 text-[13px] font-black text-ink">{fa(prod.total_units)}</div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className={`text-[10.5px] ${FAINT}`}>پست بدون کد محصول</div>
        )}
      </div>
    </button>
  );
}

export function HomeTab({
  data,
  onOpenPost,
}: {
  data: PulseHome;
  onOpenPost: (id: number) => void;
  onOpenProduct?: (code: string) => void;
}) {
  const [segment, setSegment] = useState<"all" | PostSegment>("all");
  const [content, setContent] = useState("all");
  const [sort, setSort] = useState("new");
  const [page, setPage] = useState(1);

  const { data: list, loading, error } = useApi(
    () => pulseService.posts({ segment, content, sort, page }),
    [segment, content, sort, page]
  );

  const results = list?.results ?? [];
  const weeklyText = data.weekly_insights?.text || data.brief?.text || "تحلیل هفتگی پس از همگام‌سازی پست‌ها آماده می‌شود.";
  const weeklyChips = data.weekly_insights?.chips ?? [];
  const segCounts = list?.segment_counts ?? { all: list?.total ?? 0, star: 0, viral_low: 0, hidden_gem: 0, fix: 0 };

  return (
    <div>
      {/* Top Row: Wider Weekly Analysis Card (1.65fr) + 2x2 KPI Grid (1fr) */}
      <section className="mt-3.5 grid grid-cols-1 gap-3 lg:grid-cols-[1.65fr_1fr] lg:items-stretch">
        <div
          className="flex flex-col justify-between gap-2.5 rounded-[20px] border border-line bg-surface p-4 shadow-[var(--shadow)]"
          style={{ background: "linear-gradient(155deg, var(--pulse-soft), transparent 72%), var(--surface)" }}
        >
          <div className="flex items-center justify-between text-[11.5px] text-muted">
            <span className="inline-flex items-center gap-1.5 font-extrabold text-[var(--pulse-strong)]">
              ✦ تحلیل و پیشنهاد بر اساس آمار و پست‌های هفته اخیر
            </span>
            <span>به‌روزرسانی امروز</span>
          </div>
          <p className="m-0 text-[13px] leading-8 text-ink">{weeklyText}</p>
          {weeklyChips.length ? (
            <div className="flex flex-wrap gap-1.5">
              {weeklyChips.map((chip) => (
                <span
                  key={chip}
                  className="inline-flex items-center rounded-full border border-line bg-elevated px-2.5 py-1 text-[11px] font-semibold text-ink"
                >
                  {chip}
                </span>
              ))}
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {data.kpis.cards.map((card, index) => (
            <Kpi key={card.key} card={card} postsCount={data.kpis.posts} index={index} />
          ))}
        </div>
      </section>

      {/* Full-Width IG Grid Workspace (Details open in Popup) */}
      <section className="mt-5">
        <div>
          {/* Toolbar */}
          <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap gap-1.5">
              {SEGMENT_DEFS.map((def) => {
                const active = segment === def.key;
                return (
                  <button
                    key={def.key}
                    type="button"
                    onClick={() => {
                      setSegment(def.key);
                      setPage(1);
                    }}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11.5px] font-bold transition-colors ${
                      active ? "border-ink bg-ink text-canvas" : "border-line bg-surface text-muted hover:text-ink"
                    }`}
                  >
                    <span>{def.label}</span>
                    <span className="text-[10.5px] opacity-75">({fa(segCounts[def.key] ?? 0)})</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <select
                value={content}
                onChange={(e) => {
                  setContent(e.target.value);
                  setPage(1);
                }}
                aria-label="فیلتر فرمت محتوا"
                className="rounded-[10px] border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink"
              >
                <option value="all">محتوا: همه فرمت‌ها</option>
                <option value="reel">فقط ریل</option>
                <option value="slide">فقط اسلاید</option>
                <option value="multi">ست چندمحصولی</option>
                <option value="single">تک‌محصولی</option>
              </select>

              <select
                value={sort}
                onChange={(e) => {
                  setSort(e.target.value);
                  setPage(1);
                }}
                aria-label="مرتب‌سازی پست‌ها"
                className="rounded-[10px] border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink"
              >
                <option value="new">مرتب‌سازی: جدیدترین</option>
                <option value="score">بیشترین عملکرد نسبت به میانه</option>
                <option value="since_post">بیشترین فروش از انتشار پست</option>
                <option value="total_sales">بیشترین فروش کل</option>
                <option value="saves">بیشترین سیو</option>
              </select>
            </div>
          </div>

          {error ? <div className="py-10 text-center text-sm text-muted">پست‌ها بارگذاری نشد.</div> : null}

          {loading && !list ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {Array.from({ length: 8 }, (_, i) => (
                <div key={i} className="aspect-[4/5.5] animate-pulse rounded-[20px] bg-elevated" />
              ))}
            </div>
          ) : null}

          {!loading && list && !results.length ? (
            <div className="rounded-[18px] border border-line bg-surface p-7 text-center text-[13px] text-muted">
              پستی با این ترکیب سگمنت و فرمت محتوا وجود ندارد.
            </div>
          ) : null}

          {results.length ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {results.map((post) => (
                <IgFeedCard
                  key={post.id}
                  post={post}
                  onSelect={() => onOpenPost(post.id)}
                />
              ))}
            </div>
          ) : null}

          {list && list.total > list.per_page ? (
            <div className="mt-5 flex items-center justify-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-xl border border-line bg-surface px-3 py-1.5 text-xs font-bold text-muted disabled:opacity-40"
              >
                صفحه‌ی قبل
              </button>
              <span className="text-xs text-muted">
                صفحه {fa(page)} از {fa(Math.ceil(list.total / list.per_page))}
              </span>
              <button
                type="button"
                disabled={page * list.per_page >= list.total}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-xl border border-line bg-surface px-3 py-1.5 text-xs font-bold text-muted disabled:opacity-40"
              >
                صفحه‌ی بعد
              </button>
            </div>
          ) : null}
        </div>
      </section>
    </div>
  );
}
