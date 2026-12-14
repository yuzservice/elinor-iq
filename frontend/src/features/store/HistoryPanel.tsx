import { formatJalali, toFaDigits } from "../../lib/dates";
import type { HistoryRevision } from "./types";

const SOURCE_LABEL: Record<HistoryRevision["source"], string> = {
  live: "زنده",
  backfill: "ثبت تاریخ گذشته",
  sheet_import: "ایمپورت شیت",
};

type Props = {
  revisions: HistoryRevision[];
  loading: boolean;
  activeAt: string | null;
  onSelect: (at: string) => void;
  onClose: () => void;
};

export function HistoryPanel({ revisions, loading, activeAt, onSelect, onClose }: Props) {
  return (
    <aside
      aria-label="تاریخچه نسخه‌ها"
      className="flex max-h-[540px] w-full flex-col gap-2 rounded-[16px] border border-line bg-surface p-3 lg:w-[300px] lg:shrink-0"
    >
      <div className="flex items-center justify-between gap-2 border-b border-line pb-2">
        <div className="flex flex-col">
          <span className="text-[13.5px] font-bold text-ink">تاریخچه نسخه‌ها</span>
          <span className="text-[11px] text-muted">برای پیش‌نمایش هر لحظه کلیک کنید</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="h-7 w-7 cursor-pointer rounded-lg border border-line bg-transparent text-xs text-muted hover:text-ink"
          aria-label="بستن تاریخچه"
        >
          ✕
        </button>
      </div>

      {loading ? <div className="py-6 text-center text-xs text-muted">در حال بارگیری تاریخچه...</div> : null}

      {!loading && !revisions.length ? (
        <div className="py-6 text-center text-xs text-muted">تغییری در این بازه ثبت نشده است.</div>
      ) : null}

      <div className="flex flex-1 flex-col gap-1.5 overflow-y-auto pe-0.5">
        {revisions.map((rev) => {
          const active = activeAt === rev.at;
          return (
            <button
              key={rev.at}
              type="button"
              onClick={() => onSelect(rev.at)}
              className={`flex w-full cursor-pointer flex-col gap-1 rounded-xl border p-2.5 text-start transition ${
                active ? "border-accent bg-accent/10" : "border-line bg-elevated/60 hover:border-accent/40"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-semibold text-ink">
                  {formatJalali(rev.tehran_date)} · {toFaDigits(rev.tehran_time)}
                </span>
                <span className="rounded-full bg-surface px-2 py-0.5 text-[10.5px] text-muted">
                  {toFaDigits(rev.edits)} تغییر
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
                <span>{rev.user || "سیستم"}</span>
                <span>{SOURCE_LABEL[rev.source]}</span>
              </div>
              {rev.changes.length ? (
                <div className="mt-0.5 flex flex-wrap gap-1">
                  {rev.changes.slice(0, 4).map((c, idx) => (
                    <span
                      key={`${c.slot_id}-${idx}`}
                      className="rounded-md bg-surface px-1.5 py-0.5 text-[10.5px] text-muted"
                    >
                      رگال {toFaDigits(c.rack_code)}:{" "}
                      {c.old_code ? toFaDigits(c.old_code) : "—"}{c.old_variant ? ` · ${toFaDigits(c.old_variant)}` : ""} ← {c.new_code ? toFaDigits(c.new_code) : "—"}{c.new_variant ? ` · ${toFaDigits(c.new_variant)}` : ""}
                    </span>
                  ))}
                </div>
              ) : null}
            </button>
          );
        })}
      </div>
    </aside>
  );
}
