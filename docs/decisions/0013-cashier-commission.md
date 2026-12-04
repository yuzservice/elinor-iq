# 0013 — Cashier commission («پورسانت صندوق»): staff linked straight to their cashiers

- **Date:** 2026-12-04
- **Status:** implemented, awaiting owner review on real data
- **Owner decision:** no cashier categories. هر کارمند به صندوقدار(های) خودش وصل می‌شود؛ یک **ضریب عددی** به ازای هر فاکتور
  هم روی همان کارمند ثبت می‌شود (تومانی نیست و تعداد فاکتور دستی وارد نمی‌شود). The calculation ships with the link UI.

## Decision

1. `StoreCommissionStaff` gains `cashier_ids` (Elinor `pos_sales.cashier_source_id` values that this employee rings for)
   and `cashier_rate` (numeric coefficient per invoice, `Decimal(18,2)`). Additive migration `store_map.0012`; commission
   lines stay rack/product only,
   so nothing changes for rack commission.
2. The employee form («کارمندان و ضرایب») is one row — نام کارمند، شعبه پیش‌فرض، دسته‌بندی پیش‌فرض (چند انتخابی از دسته‌های
   رگال) و ساعت ورود/خروج — and selecting the «صندوق» option reveals a cashier picker plus the per-invoice coefficient. The
   picker only offers the cashiers of the chosen branch (`GET /api/store-map/commission/cashiers/?branch=`), so a SARI
   employee can never be linked to a GORGAN cashier. An employee may be cashier-only or rack-only.
3. Invoice attribution: an invoice is credited to the staff whose recorded shift on the branch covers the invoice minute
   and who owns that cashier. If several owners are on shift, the highest `cashier_rate` wins (then the earlier shift,
   then the lower id), so an invoice is never counted twice.
4. Only qualifying invoices count: not deleted, not cancelled, `type` = `sell` or `both`; refund-only invoices earn
   nothing, an exchange (`both`) counts once. Branch, Tehran local time, and both the shift window and the report
   `[hour_from, hour_to)` must contain the invoice.
5. Commission = credited invoices × `cashier_rate` (a plain number; rounded to two decimals). It is reported separately (`/api/store-map/commission/cashier-report/`
   and the «پورسانت صندوق» card) and never added to rack/product revenue.
6. A cashier can only be linked if it appears on real POS invoices (validated), so the picker list and the saved value
   always come from Elinor data.

## Consequences

- No per-cashier category object to maintain; the picker is the cached cashier list of the invoices page.
- The coefficient is unitless, so the «پورسانت صندوق» card shows a number instead of a Toman amount; the invoice count is
  always measured from POS data, never typed.
- A filtered report (`staff_id`) keeps the global attribution: if a shared cashier's invoices went to a higher-rate
  colleague, the filtered row shows zero instead of silently re-attributing them.
- Days without a recorded shift earn no cashier commission (presence is still the evidence, as with rack commission).
