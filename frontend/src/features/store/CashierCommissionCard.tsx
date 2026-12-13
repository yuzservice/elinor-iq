/** «پورسانت صندوق»: the counted invoices rung by a staff member's linked cashiers inside that staff's shift. */
import { useEffect, useState } from "react";
import { formatNumber } from "../../lib/format";
import { storeMapService } from "../../services/storeMap";
import type { CashierCommissionResponse } from "./types";

const CARD = "rounded-[18px] border border-line bg-surface p-4 sm:p-5";

export function CashierCommissionCard({
  branch,
  from,
  to,
  hourFrom,
  hourTo,
  staffId,
}: {
  branch: string;
  from: string;
  to: string;
  hourFrom: string;
  hourTo: string;
  staffId?: string;
}) {
  const [data, setData] = useState<CashierCommissionResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    storeMapService
      .cashierCommission({ branch, from, to, hour_from: hourFrom, hour_to: hourTo, staff_id: staffId || undefined })
      .then((res) => {
        if (alive) setData(res);
      })
      .catch((err) => {
        if (alive) setError((err as Error).message || "خطا در محاسبه پورسانت صندوق");
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [branch, from, to, hourFrom, hourTo, staffId]);

  if (error) {
    return <div role="alert" className={`${CARD} text-sm text-rose`}>{error}</div>;
  }

  return (
    <section className={CARD}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="m-0 text-[15px] font-bold text-ink">پورسانت صندوق</h2>
          <p className="m-0 mt-0.5 text-[12px] text-muted">
            تعداد فاکتورهای هر صندوقدار در ساعت شیفت کارمندی که آن صندوق به او وصل است × ضریب صندوق همان کارمند.
          </p>
        </div>
        <span className="text-[12px] text-muted">
          {loading ? "در حال محاسبه..." : `${formatNumber(data?.summary.staff_count ?? 0)} کارمند`}
        </span>
      </div>

      {data ? (
        <div className="mb-3 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          <div className="rounded-xl border border-sage/40 bg-sage/[0.08] px-3 py-2">
            <div className="text-[11.5px] text-muted">تعداد فاکتور</div>
            <div className="mt-0.5 text-base font-extrabold text-sage">{formatNumber(data.summary.invoices)}</div>
          </div>
          <div className="rounded-xl border border-sage/40 bg-sage/[0.08] px-3 py-2">
            <div className="text-[11.5px] text-muted">جمع پورسانت صندوق</div>
            <div className="mt-0.5 text-base font-extrabold text-sage">
              {formatNumber(data.summary.commission ?? 0)} <span className="text-[11px] font-normal">تومان</span>
            </div>
          </div>
          <div className="rounded-xl border border-line bg-elevated/40 px-3 py-2">
            <div className="text-[11.5px] text-muted">کارمندان دارای فاکتور</div>
            <div className="mt-0.5 text-base font-bold text-ink">{formatNumber(data.summary.staff_count)}</div>
          </div>
          <div className="rounded-xl border border-line bg-elevated/40 px-3 py-2">
            <div className="text-[11.5px] text-muted">صندوقدارهای فعال</div>
            <div className="mt-0.5 text-base font-bold text-ink">{formatNumber(data.summary.cashiers)}</div>
          </div>
        </div>
      ) : null}

      {!loading && data && !data.cashiers.length ? (
        <div className="rounded-xl border border-dashed border-line p-4 text-center text-xs text-muted">
          هنوز هیچ کارمندی به صندوقدارش وصل نشده است. در «پورسانت ← کارمندان و ضرایب» هر کارمند را به صندوقدار خودش
          وصل کنید.
        </div>
      ) : null}

      {data && data.staff_rows.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-start text-[12.5px]">
            <thead>
              <tr className="border-b border-line text-muted">
                <th className="px-3 py-2 font-semibold">کارمند</th>
                <th className="px-3 py-2 font-semibold">صندوقدارها</th>
                <th className="px-3 py-2 font-semibold">تعداد فاکتور</th>
                <th className="px-3 py-2 font-semibold">ضریب (تومان / فاکتور)</th>
                <th className="px-3 py-2 font-semibold">پورسانت (تومان)</th>
              </tr>
            </thead>
            <tbody>
              {data.staff_rows.map((row) => (
                <tr key={row.staff_id} className="border-b border-line/60">
                  <td className="px-3 py-2.5 font-bold text-ink">{row.name}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {row.by_cashier.map((cashier) => (
                        <span
                          key={cashier.id}
                          className="rounded-full border border-sage/30 bg-sage/10 px-2 py-px text-[11px] font-semibold text-sage"
                        >
                          {cashier.name}: {formatNumber(cashier.invoices)}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-semibold text-ink">{formatNumber(row.invoices)}</td>
                  <td className="px-3 py-2.5 text-muted">{formatNumber(row.cashier_rate ?? 0)}</td>
                  <td className="px-3 py-2.5 font-extrabold text-sage">{formatNumber(row.commission ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
