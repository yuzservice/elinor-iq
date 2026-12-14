# Store map («فروشگاه»)

Source: `backend/apps/store_map/` (`models.py`, `templates.py` (every template rule), `layout.py`, `codes.py`, `views.py`), `backend/apps/accounts/permissions.py`
(`store_map_access`), `backend/apps/accounts/middleware.py`, `frontend/src/pages/StorePage.tsx`, `frontend/src/features/store/`.
Prototype: `docs/design/store-map-prototype.html`. Decision: [[0011-store-map]].

## Access (checked on every endpoint; `me.store_map` drives the menu)
| Role | Menus | Map | Products on racks | Designer «طراحی نقشه» |
|---|---|---|---|---|
| `super_admin` | all | yes | yes | yes |
| `admin`, `manager` | as before | yes | yes | no |
| `sales_staff` «کارمند فروش» | فروش، مشتریان، محصولات، فروشگاه; no settings, no calls, no Pulse | yes | yes | no |
| `analyst`, `staff` | as before | read-only | no | no |
| `store_staff` «کارمند فروشگاه حضوری» | فروشگاه only | read-only | no | no |
| `sales_agent`, `content` | as before | no | no | no |

- `store_staff` reaches only `/api/auth/`, `/api/health/` and `GET /api/store-map/layout/` (middleware); every other API is 403.
- `sales_staff` never reaches `/api/system/` or `/admin/` (middleware), so no settings or user management.
- `sales_agent` is now labelled «کارشناس تماس» so that «کارمند فروش» means `sales_staff`.

## Layout
- The live map's planning panel lists branch-specific upcoming products and sales for the currently racked products. The site
  product status is independent. A confirmed live placement removes the product from that branch's upcoming list in the same
  transaction. Historical layouts do not change the live list. View-only roles keep their existing map access.
- Staff with edit access can also remove an upcoming entry manually. This affects only the selected branch's list and does
  not change product assignments or the catalog.
- The live map's report body is collapsible and pairs two tables: «فروش کالاهای رگال‌شده» counts qualifying in-store POS units and
  amount (`amount × quantity`) for the branch, for the products currently placed on the layout's racks, and «کالاهای به‌زودی» lists
  the branch's upcoming products with رگال کردن / حذف actions. Its Jalali range (default: last 24 hours) changes the sales window,
  not the live layout. Custom ranges include both selected Tehran calendar dates. An unsynced or unverified period can show
  observed counts but does not imply zero sales for a missing count («—»). Clicking a sales row highlights its racks on the map.
- Select a code or an empty slot on the rack preview to focus the product search directly. Enter applies an unambiguous exact
  code or an explicitly selected result. Escape closes the picker before closing the rack dialog.
- The rack dialog offers add, replace, and remove actions for the selected slot. Remove opens the slot's product list before a product is removed.
- Rack product replacement is an explicit action on one product. Confirming it submits one ordered list for the
  selected slot, retaining the other products and using the date context from the map. Adding a product is a separate action.
- One layout per store branch (`store_layouts.branch`, unique). Only visible store lines (not ONLINE, not `HIDDEN_SALES_LINES`);
  the page shows SARI («ساری»). Built from scratch by the super admin: no import, no seed.
- Units are cm. The floor grid is 50 cm a cell; racks snap to it. Store size 8×6 m to 45×35 m in the designer (API: 4–60 m).
- Every rack is an instance of a **rack template** (`store_rack_templates`, per layout). A template change applies to all its
  racks. A rack has a code (unique among live racks of the layout), position (top-left, cm), rotation and its template; the
  template never changes on an existing rack (place a new rack instead).
- **Line template**: a spine, length 50–1200 cm and arm 20–150 cm (depth of one side), with pieces (`store_template_pieces`):
  side a/b, kind full (with a length ≥ 30 cm) or half (a point), offset from the right end, always inside the template; at
  least one piece. Footprint: length and arm × sides, each rounded up to whole cells (at least 2 × 1); one-sided = wall rack.
  Rotation 0/90.
- **Hub template**: a centre post (6 cm radius) with 1–8 arms (`store_template_arms`): angle 0–315 in 45° steps (0 = right,
  counter-clockwise; one arm per direction), length 20–90 cm, 1–5 steps; each step is one product slot (step 1 next to the
  post). A cross rack = 4 arms × 2 steps = 8 products. Footprint: the bounding box of the rotated arms plus the post, rounded
  up to whole cells (at least 1 × 1). Rotation 0/90/180/270.
- Slots stay per rack (`store_rack_slots`): one live slot per template element (`template_piece`, or `template_arm` +
  `step_index`), so products and history are per rack. Copying a rack copies its template and rotation; the copy's slots start
  empty.
- Saving a template (super admin, under the layout version, one transaction) syncs every rack built from it: new pieces/steps
  get slots, removed ones are soft-deleted. Removing a piece, an arm or a step that holds a product on any rack is refused with
  409 «blocked» and a message naming it and the racks, e.g. «پله ۲ این بازو روی رگال‌های نقشه کالا دارد (رگال X-2). اول کالا را
  بردارید.»; nothing changes. A template used by any rack cannot be deleted.
- Migration `store_map.0002` turned the racks drawn before templates into line templates: one per distinct geometry (length,
  arm, pieces), named «رگال وسط دوطرفه / رگال کامل و نیم / رگال دیواری {طول} متری»; racks and their live slots were linked,
  products and history untouched. The old rack/slot geometry columns are kept but no longer read. Reversible only while no rack
  was added after 0002 (later racks have no length/arm); otherwise one-way.
- Door: one wall (left/right/top/bottom), offset along it, 150 cm wide.

## Saving
- Designer: autosave about 1 s after the last change and on page hide or leave; one save in flight; the body is the whole
  layout. Status «ذخیره شد ✓» / «در حال ذخیره…» / «ذخیره نشد — تلاش دوباره» (with a retry button).
- Each save runs in one transaction with `SELECT … FOR UPDATE` on the layout and checks `version`; a stale version returns
  409 («نقشه در این فاصله در جای دیگری ذخیره شده است …») and the page offers «بارگیری دوباره». Nothing is overwritten silently.
  Autosave stops after a 409.
- New racks come back with their ids and slots (`created`, by client key); new pieces/arms with their ids (`ids`). The next
  save always carries them. Designer and template autosave share the layout version and one save queue.
- A refused template change («blocked») is reported in the template page's message bar and the saved template is put back.
- Leaving with an unsaved change: the page saves first; if the last save failed it asks before leaving.
- Products on racks are saved per slot at once (`PATCH /api/store-map/slots/<id>/`), shown optimistically and rolled back on error.
- Nothing is hard-deleted. A removed rack or piece gets `deleted_at`; its product is cleared with a `slot_removed` history row.
  `store_slot_product_history` (slot, old/new product, user, time, reason assign/clear/slot_removed) is never cascaded.
- The whole-database `pg_dump` in `docs/runbooks/backup.md` already holds the five `store_*` tables.

## Products
- Multiple product entries per rack slot/piece (`SlotProduct` ForeignKey + `position`). An entry targets either the whole parent product (default) or one optional variant; assigning the parent covers all its variants for rack attribution, while a variant entry covers POS items carrying that variant id. Search first returns parent products; choosing one opens a separate, optional search over only that product's variants. Migration `store_map.0016` adds nullable variant references and variant-aware uniqueness without changing existing assignments. Search: active local products (every status except `draft`), title or
  number with Persian or Latin digits, 20 a page; with no query, the 200 most recently sold. No Elinor API calls.
- `PATCH /api/store-map/slots/<id>/` supports `{action: "add"|"remove", product_id}`, `{product_ids: [...]}`, and legacy `{product_id: id|null}`, preserving `SlotProductHistory` (`assign` / `clear` / `slot_removed`) for every item.
- Short code = the number at the end of the title before «|» («وست جین زنانه ۷۵۵۶ | الینور» → 7556); the product id when there is
  none. The full title (before «|») shows on hover, keyboard focus, touch long-press, and in the popup.
- Colour: the first variant's colour; for variants with only a colour name, the colour table matched by that name. Status from
  `product_metrics`. Both may be empty.

## Map display
- Readable without zooming: 44 px per 50 cm on desktop, 32 on mobile (zoom 14–64); the board grows and scrolls.
- Line racks: a spine plus pieces, no frame; full pieces with 2+ products split into side-by-side color bars with per-product short codes; half pieces split color stripes on the spine pin with «·»-joined codes on the pill; short codes on pieces at 9–14 px when «کد کالا روی رگال» is on and each segment is at
  least 24 × 10 px (half pieces always).
- Hub racks: the arms with a dot per step (multi-product steps rendered as conic color slices); one label per arm just outside its tip listing that arm's step codes top to
  bottom in step order («—» for an empty step, multiple items joined by «·»); the rack code at the top-right corner.
- Hover, keyboard focus, and touch long-press open a viewport-safe card displaying full non-truncated product titles; tapping a piece or rack opens the rack popup pre-selected to that slot.
- «این کالا کجاست؟» matches title or short code (either digits) across all products on each slot; matching racks are outlined, the rest dimmed.
- Rack popup: the drawing (line: spine and segmented pieces; hub: a 260 px top view that never shrinks, a button per step with its code(s) or
  «+» on its own arm, arm numbers at the tips), the slots in reading order («طرف الف · رگال کامل», «بازوی ۱ (راست) · پله ۲»),
  full unwrapped product titles in both the slot list and detail card, and product search staying on the active slot so multiple products can be stacked quickly. Read-only roles also see the detail card for the selected slot. A bottom sheet on phones. Codes on
  product colours use dark or white text by the colour's luminance.

## Pages
- «چیدمان فروشگاه» (every allowed role), «طراحی نقشه» and «قالب رگال‌ها» (super admin, badge «فقط مدیر»).
- Edit a rack's title and assigned category in «طراحی نقشه» via the rack's «کالاها» dialog.
- Designer: «+ رگال» opens a template picker; rack tools کالاها، قالب (opens its template)، کپی، چرخش، حذف; racks are dragged,
  their size comes from the template; the store's right and bottom edges and the door are dragged.
- «قالب رگال‌ها»: library with mini drawings and the number of racks using each template; «+ قالب جدید» with starters
  (صلیبی ۴ بازو، سه بازو، دو بازو روبه‌رو، بازوی دیواری، رگال خطی); copy and delete; the line editor (pieces, length and depth
  handles) or the hub editor (drag an arm tip: 45° snap and length; − / + steps; copy/delete arm; side view of the stepped arm);
  message bar «تغییر این قالب روی همه‌ی N رگال … اعمال … می‌شود» and the blocking errors.

## Submenu & Commission («رگال‌ها» و «پورسانت»)
- Sidebar «فروشگاه» expands into two submenu items (`STORE_SUB_ITEMS` in `lib/nav.ts`): «رگال‌ها» (`/store`, holding the store map, designer and templates tabs) and «پورسانت» (`/store/commission`), with a mobile-only `StoreSubNav` switcher (`lg:hidden`).
- Commission page has two tabs: «گزارش پورسانت» (for all `store_commission_access` roles: store-map roles except `store_staff`) and «لاین‌ها و کارمندها» (manager-only `store_commission_manage_access`: `super_admin`, `admin`, `manager`). Exposed as `me.store_commission` and `me.store_commission_manage`.
- **Lines & Staff (`StoreCommissionLine`, `StoreCommissionStaff`, migration `store_map.0004`):** each line holds a unique live name and website `category_ids`; each employee holds a unique live name, optional branch (`SARI`, `GORGAN`, or `""` for all branches), and 1+ lines (`M2M`), soft-deleted via `deleted_at`.
- `GET /api/store-map/commission/` aggregates POS items (`PosSaleItem`) on visible store branches (`SARI`, `GORGAN`, `ALL`; never `ONLINE` or `HIDDEN_SALES_LINES`) using `apps.sales.semantics` (`visible_pos_items()` minus `pos_refund_items()`, and `PRODUCTS_EXCLUDE_INTERNAL_SALES`). Filtering supports `staff_id` (auto-defaults branch to `staff.branch`), `line_ids`, and manual `category_ids`.
- Tehran local hour filtering uses half-open intervals `[hour_from, hour_to)` (default `00:00` to `24:00`) via `TruncTime(..., tzinfo=TEHRAN)` so adjacent shifts (e.g. `09:00–16:00` and `16:00–22:30`) never double-count boundary invoices.
- Multi-line / multi-category rule (owner decision, 2026-12-02): when selected lines or website categories overlap on a product, `total.units` and `results` count each sold product once (`DISTINCT` product union), while `lines` and `categories` grant each selected line/category its full unit count. Prototype: `docs/design/commission-prototype.html`.

## Cashier commission («پورسانت صندوق»)
- **No cashier categories.** Each employee holds its own Elinor cashier ids (`pos_sales.cashier_source_id`, an `admins` row with role
  «صندوقدار») in `StoreCommissionStaff.cashier_ids` — and nothing else: there is **no rate or coefficient field**. The credited invoice
  count itself is the cashier commission. Commission lines stay rack/product only, so nothing in the rack engine changes.
  An employee may be cashier-only or rack-only. (The `cashier_rate` column from migration `0012` is deprecated: it stays in
  the table for additive-migration safety and is never read or written.)
- The link lives in «پورسانت ← کارمندان و ضرایب» (the employee form), whose fields are: name, default branch, default categories
  (multi-select: rack categories plus a «صندوق» option), default hour-from and hour-to. Choosing «صندوق» reveals a cashier picker
  that only lists the cashiers of the selected branch (branch «همه شعب» lists every branch) and the per-invoice coefficient.
  A cashier can only be saved if it appears on real POS invoices. There is no amount, coefficient or invoice-count input on the
  form: the invoices are measured by the system. The daily performance form is unchanged.
- **Attribution rule:** an invoice is credited to the staff whose recorded shift on that branch covers the invoice minute and who owns
  that cashier. If several owners are on shift, the earlier shift start wins (then the lower staff id), so one invoice is never counted
  twice. Filtering the report by staff keeps the global attribution; a row can honestly show zero.
- Commission = the number of credited invoices (one credit per invoice). A day without a recorded shift earns no cashier commission (presence is the evidence,
  as in rack commission).
- Invoice eligibility: qualifying POS invoices only — not deleted, not cancelled, `type` = `sell` or `both` (refund-only rows are not
  invoices for commission), the requested branch, and Tehran local time inside both the shift `[minute_from, minute_to)` and the report
  `[hour_from, hour_to)` window. Online orders never take part.
- Money never mixes: the cashier report returns invoice counts and its own commission total; it is not added to the rack/product
  revenue figures.
