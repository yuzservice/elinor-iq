import { useApi } from "../../hooks/useApi";
import { pulseService } from "../../services/pulse";
import { STATUS } from "../products/display";
import { bandColor, clock, code, compact, coverGradient, fa, GROUP_LABEL, jalali, KIND_LABEL, percent, postTitle, scoreBand, scoreText } from "./format";
import { PostGrid } from "./PostsTab";
import { ProductImage } from "./ProductsTab";
import type { Band, PostDetail, PostSegment } from "./types";
import { CARD, FAINT, SectionTitle } from "./ui";

const BAND_LABEL: Record<Exclude<Band, null>, string> = {
  great: "عالی",
  good: "خوب",
  mid: "متوسط",
  bad: "ضعیف",
};

const SEGMENT_META: Record<PostSegment, { label: string; color: string }> = {
  star: { label: "⭐ ستاره", color: "var(--s-great)" },
  viral_low: { label: "🎬 محتوای قوی، فروش کم", color: "var(--s-good)" },
  hidden_gem: { label: "💎 فروش قوی، محتوای ضعیف", color: "var(--s-mid)" },
  fix: { label: "🛠 نیاز به اصلاح", color: "var(--s-bad)" },
};

function Metric({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl border border-line bg-elevated p-2.5">
      <div className={`text-[10.5px] ${FAINT}`}>{label}</div>
      <div className="mt-0.5 text-[15px] font-black">{value}</div>
      {note ? <div className="text-[10px] text-muted">{note}</div> : null}
    </div>
  );
}

function Growth({ post }: { post: PostDetail }) {
  const values = post.growth.filter((point) => point.views != null);
  if (!post.growth_complete || values.length < 2) {
    return (
      <div className="rounded-xl border border-line bg-elevated px-3 py-2.5 text-[11.5px] leading-7 text-muted">
        {post.tracking_since
          ? `نمودار رشد از ${jalali(`${post.tracking_since}T12:00:00+03:30`, { day: "numeric", month: "long" })} ثبت می‌شود.`
          : "نمودار رشد با اولین اسنپ‌شات روزانه ثبت می‌شود."}
      </div>
    );
  }
  const max = Math.max(...values.map((point) => point.views ?? 0)) || 1;
  return (
    <div className={`${CARD} flex h-28 items-end gap-1 px-3 pb-2 pt-3`}>
      {values.map((point) => (
        <div key={point.date} className="flex flex-1 flex-col items-center gap-1" title={`روز ${fa(point.day + 1)}: ${compact(point.views)}`}>
          <i className="block w-full rounded-t bg-[var(--pulse)]" style={{ height: `${((point.views ?? 0) / max) * 80}px` }} />
          <span className={`text-[9px] ${FAINT}`}>{fa(point.day + 1)}</span>
        </div>
      ))}
    </div>
  );
}

export function PostSheetBody({ id, onOpenProduct }: { id: number; onOpenProduct: (code: string) => void }) {
  const { data: post, loading, error } = useApi(() => pulseService.post(id), [id]);
  if (error) return <div className="py-8 text-center text-[13px] text-muted">جزئیات پست بارگذاری نشد.</div>;
  if (loading || !post) return <div className="h-72 animate-pulse rounded-[18px] bg-elevated" />;

  const reel = post.group === "reel";
  const b = post.band ?? scoreBand(post.score);
  const bColor = bandColor(b);
  const seg = post.segment ? SEGMENT_META[post.segment] : null;
  const skipColor = post.skip_rate == null ? "" : post.skip_rate < post.skip_target ? "var(--s-great)" : post.skip_rate < 80 ? "var(--s-mid)" : "var(--s-bad)";
  const image = post.cover ?? post.thumb;

  return (
    <div>
      {/* Clean Header without redundant aggregate sales lines */}
      <div className="flex items-center gap-3">
        <div
          className="relative grid h-[72px] w-[72px] flex-none place-items-center overflow-hidden rounded-[14px] text-center text-[11px] font-black text-white"
          style={{ background: coverGradient(post) }}
        >
          {image ? <img src={image} alt="" className="absolute inset-0 h-full w-full object-cover" /> : null}
          <div className="absolute inset-0 bg-black/45" />
          <span className="relative z-10 px-1 leading-tight">
            {KIND_LABEL[post.kind]}
            <br />
            {scoreText(post.score)} میانه
          </span>
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[14.5px] font-extrabold leading-6">{postTitle(post.caption, 90)}</div>
          <div className="mt-0.5 text-[11.5px] text-muted">
            {KIND_LABEL[post.kind]} · {jalali(post.published_at, { weekday: "long", day: "numeric", month: "long" })} · {clock(post)} · {fa(post.products.length)} محصول
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            {post.fresh ? (
              <span className="rounded-md border border-amber-500/40 px-1.5 text-[10px] text-[var(--warning)]">کمتر از ۴۸ ساعت؛ در حال جمع شدن</span>
            ) : null}
            <a className="text-[11px] font-bold text-[var(--pulse)] no-underline" href={post.url} target="_blank" rel="noopener noreferrer">
              دیدن در اینستاگرام ↗
            </a>
          </div>
        </div>
      </div>

      {/* Segment & Performance Banner */}
      <div
        className="mt-3 flex items-center justify-between rounded-xl px-3 py-2 text-xs font-extrabold"
        style={{ background: `color-mix(in srgb, ${bColor} 16%, transparent)`, color: bColor }}
      >
        <span>{seg ? seg.label : `وضعیت عملکرد: ${b ? BAND_LABEL[b] : "نامشخص"}`}</span>
        <span>
          {b ? `${BAND_LABEL[b]} · ` : ""}
          {scoreText(post.score)} میانه‌ی {GROUP_LABEL[post.group]}
        </span>
      </div>

      {/* Autopsy */}
      <div
        className="mt-2.5 rounded-[14px] border border-line p-3 text-[12.5px] leading-7"
        style={{ background: "linear-gradient(160deg,var(--pulse-soft),transparent 75%),var(--elevated)" }}
      >
        <strong className="text-[var(--pulse)]">کالبدشکافی عملکرد: </strong>
        <span>{post.autopsy || "برای این پست نکته‌ی خاصی پیدا نشد."}</span>
      </div>

      {reel && post.skip_rate != null ? (
        <div className="mt-3">
          <div className="mb-1 flex justify-between text-[11px] text-muted">
            <span>رد شدن در ثانیه‌ی اول: {percent(post.skip_rate)}</span>
            <span>هدف: زیر {percent(post.skip_target)}</span>
          </div>
          <div className="relative h-2.5 rounded-full bg-[var(--chart-track)]">
            <i className="absolute inset-y-0 start-0 rounded-full" style={{ width: `${post.skip_rate}%`, background: skipColor }} />
            <u className="absolute -bottom-1 -top-1 w-0.5 bg-[var(--text)]" style={{ insetInlineStart: `${post.skip_target}%` }} />
          </div>
        </div>
      ) : null}

      {/* Core Metrics Grid */}
      <div className="mt-3 grid grid-cols-3 gap-2">
        <Metric label="بازدید" value={compact(post.views)} />
        <Metric label="Reach" value={compact(post.reach)} />
        <Metric label="سیو" value={fa(post.saves)} />
        <Metric label="ارسال" value={fa(post.shares)} />
        <Metric label="نرخ تعامل" value={percent(post.er, 2)} />
        <Metric
          label={reel && post.skip_rate != null ? "رد شدن ثانیه اول" : "نوع محتوا"}
          value={reel && post.skip_rate != null ? percent(post.skip_rate) : KIND_LABEL[post.kind]}
        />
      </div>

      {/* Products with 3-Column Sales Split */}
      {post.products.length ? (
        <>
          <div className="mb-2 mt-4 flex items-center justify-between text-[12.5px] font-extrabold">
            <span>محصولات این پست ({fa(post.products.length)})</span>
            <span className={`text-[10.5px] font-normal ${FAINT}`}>از زمان پست · فقط سایت · فروش کل</span>
          </div>
          <div className="space-y-2">
            {post.products.map((product) => (
              <div
                key={product.position}
                className="rounded-[14px] border border-line bg-elevated p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenProduct(product.code)}
                    className="cursor-pointer text-right text-[12.5px] font-bold hover:text-[var(--pulse)]"
                  >
                    {product.matched ? product.title : product.line || `کد ${code(product.code)}`}
                  </button>
                  {product.status && product.status in STATUS ? (
                    <span
                      className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2 py-0.5 text-[10px] font-bold"
                      style={{ color: STATUS[product.status].color }}
                    >
                      <i className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS[product.status].color }} />
                      {STATUS[product.status].label}
                    </span>
                  ) : null}
                </div>
                <div className="mt-1 flex flex-wrap gap-2.5 text-[11px] text-muted">
                  <span>کد {code(product.code)}</span>
                  {product.price ? <span>قیمت {fa(product.price)} ت</span> : null}
                  <span>بازدید سهم‌دار: {compact(product.weighted_views)}</span>
                </div>

                {/* 3-Column Sales Split */}
                <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-3">
                  <div className="rounded-[10px] border border-line bg-surface px-2 py-1.5">
                    <div className={`text-[10px] ${FAINT}`}>فروش از زمان پست</div>
                    <div className="mt-0.5 text-[12.5px] font-black">{fa(product.since_post_units ?? 0)} عدد</div>
                    <div className="text-[10px] text-muted">{compact(product.since_post_revenue ?? 0)} ت</div>
                  </div>
                  <div
                    className="rounded-[10px] border border-blue-400/30 bg-surface px-2 py-1.5"
                    style={{ background: "linear-gradient(160deg, rgba(96, 165, 250, 0.08), transparent 70%), var(--surface)" }}
                  >
                    <div className={`text-[10px] ${FAINT}`}>فقط سایت (از پست)</div>
                    <div className="mt-0.5 text-[12.5px] font-black text-blue-400">{fa(product.since_post_online_units ?? 0)} عدد</div>
                    <div className="text-[10px] text-muted">{compact(product.since_post_online_revenue ?? 0)} ت</div>
                    <div className={`mt-0.5 text-[9.5px] ${FAINT}`}>کل سایت: {fa(product.total_online_units ?? 0)} عدد</div>
                  </div>
                  <div className="rounded-[10px] border border-line bg-surface px-2 py-1.5">
                    <div className={`text-[10px] ${FAINT}`}>فروش کل</div>
                    <div className="mt-0.5 text-[12.5px] font-black">{fa(product.total_units ?? 0)} عدد</div>
                    <div className="text-[10px] text-muted">{compact(product.total_revenue ?? 0)} ت</div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </>
      ) : null}

      <SectionTitle>رشد بازدید در روزهای اول</SectionTitle>
      <Growth post={post} />
    </div>
  );
}

export function ProductSheetBody({ productCode, onOpenPost }: { productCode: string; onOpenPost: (id: number) => void }) {
  const { data, loading, error } = useApi(() => pulseService.product(productCode), [productCode]);
  if (error) return <div className="py-8 text-center text-[13px] text-muted">محصول بارگذاری نشد.</div>;
  if (loading || !data) return <div className="h-72 animate-pulse rounded-[18px] bg-elevated" />;
  return (
    <div>
      <div className="grid grid-cols-[80px_1fr] items-center gap-3.5">
        <ProductImage src={data.thumb} className="h-[100px] w-20" />
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[15px] font-extrabold">{data.title ?? data.line}</span>
            {data.status && data.status in STATUS ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-line bg-elevated px-1.5 py-px text-[10.5px] font-semibold" style={{ color: STATUS[data.status].color }}>
                <i className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS[data.status].color }} />
                {STATUS[data.status].label}
              </span>
            ) : null}
          </div>
          <div className="mt-1 text-xs text-muted">
            کد {code(data.code)}
            {data.price ? ` · ${fa(data.price)} تومان` : ""}
            {!data.matched ? " · هنوز در Elinor IQ نیست" : ""}
          </div>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Metric label="بازدید سهم‌دار" value={compact(data.weighted_views)} note={`${fa(data.posts)} پست`} />
        <Metric label="سیو اینستاگرام" value={fa(data.weighted_saves)} />
        <Metric label="فروش کل" value={data.total_units != null ? `${fa(data.total_units)} عدد` : "—"} note={data.total_revenue != null ? `${compact(data.total_revenue)} ت` : undefined} />
        <Metric label="فروش فقط سایت" value={data.total_online_units != null ? `${fa(data.total_online_units)} عدد` : "—"} note={data.total_online_revenue != null ? `${compact(data.total_online_revenue)} ت` : undefined} />
      </div>
      <SectionTitle>پست‌های این محصول</SectionTitle>
      <PostGrid posts={data.post_cards} onOpen={onOpenPost} label={(post) => (post.primary ? "اصلی" : "همراه")} />
    </div>
  );
}
