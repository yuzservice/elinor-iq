# Project Handoff — Elinor IQ

Durable state for the next engineer or AI assistant. Do not rely on chat history; this file plus the repo is the source of truth.
Update this file at the end of every implementation task (newest entry first in the Log).

## Start here (updated 2026-12-19)
1. Read `AGENTS.md` (rules for every tool), then this file, then `docs/process/context-loading.md` and the
   `docs/modules/MODULE_REGISTRY.md` section for the module at hand. How work is run: `docs/process/ai-workflow.md`.
2. **2026-12-19 — Pulse Category A analytics & title-based carousel matching (`production`):**
   - Added normalized catalog title matching (`captions.py`, `codes.py`, `sync.py`) so carousel/showcase slides without 4-digit codes (e.g. «کت لامر یقه ایستاده زنانه») resolve to their `IgProductCode`.
   - Extended `zernio.py`, `models.py` (`pulse.0005`), and `sync.py` with full `account-insights` (`profile_views`, `link_taps`, `follows`, `unfollows`, `accounts_engaged`, `total_interactions`), `audience_demographics`, and `IgStory` preservation.
   - Added `apps/pulse/insights.py` + `GET /api/pulse/insights/` + `InsightsTab.tsx` («تحلیل عمیق»): Stories, Funnel (`Reach -> Profile -> Link Tap -> Online Order`), Viral Velocity + Central Stock alerts, Format/Price Lab, and Audience vs Real Buyers.
3. **2026-12-07 — Project rename & Elinor sync redesign (`feature/store-layout-rack-metadata`):**
   - Renamed project branding/docs/packages from `ELINOR IQ v2` / `elinor-iq-v2` to `ELINOR IQ` / `elinor-iq`.
   - Redesigned `apps/integrations/elinor/sync.py`: deduplicated `source_id` counting per day/branch, removed `max(seen_count, stored)` hiding in `_note_branches`, fixed `_reconcile_coverage` premature exit on partial days, removed duplicate `_sync_orders` in `execute_hourly`, set `REPAIR_LOOKBACK_DAYS = 30`, added `sync_elinor_hourly --nightly` (7-day force recheck in `scheduler-entrypoint.sh`), and removed redundant `sync_elinor_bootstrap`, `sync_elinor_recent`, and `repair_pos_sync` commands.
3. **Current work: store map «فروشگاه» and store commission «پورسانت»** (`feature/store-layout-rack-metadata`; latest merge
   and push 2026-12-06 — `production` `7d1b220`, `main` `f9f1677`; branch tip `1d81a74`):
   - map, designer (autosave + version lock), rack templates, rack metadata, multi-product slots, historical layout
     editing with `fix_historical_overlap`;
   - commission: rack and website product-category lines, daily staff shifts, independent per-staff `share_percent`,
     arbitrary per-unit `(staff × line)` rates, `units × rate` engine, 4-card report without the unracked review table.
   - planning report on the live map: collapsible body in the map card pairing «فروش کالاهای رگال‌شده» (qualifying POS units and
     `amount × quantity` for racked products) with «کالاهای به‌زودی» (branch upcoming list, رگال کردن / حذف), sales Jalali range
     in the map toolbar; rack dialog add/replace/remove (decisions 0014, 0015).
   - Server: last confirmed `production` `54b0d89` (2026-12-02, dump-timestamp repair applied there). The next `update.sh`
     ships 20 commits; `store_map.0006`–`0013` are the new migrations (check `showmigrations store_map` for `0004`/`0005`), and
     the backend entrypoint applies them automatically.
   - After the update: `docker compose exec backend python manage.py fix_historical_overlap` (dry run; add `--apply` only
     if it lists overlapping slots), then review «فروشگاه» and «پورسانت» on real data.
3. **Released earlier, all on `production` and `main`:** products redesign (2026-11-11, `44fb072`), Home v3 + Hide Capri
   (`74fbbf3`: «دیروز», multi-day hourly custom ranges, branch tiles, `HIDDEN_SALES_LINES`), sales merged into home
   (`/sales` → `/`, «شلوغ‌ترین ساعت‌ها»), Call Center, Elinor Pulse.
4. **Roles and rules:** `sales_staff` «کارمند فروش» and `store_staff` «کارمند فروشگاه حضوری» (`sales_agent` relabelled
   «کارشناس تماس»); every rack is a line or hub (stepped arms) template instance under «قالب رگال‌ها». Rules
   `docs/business-rules/store-map.md`, decisions 0011 and 0012.
5. **Open items:**
   - Local online item details are incomplete from 2026-09 (the dev Mac cannot reach the Elinor API).
   - `docs/stock-discovery` branch (`docs/SOURCE_STOCK_DISCOVERY.md`) is pushed but not merged.
   - The Graphify graph was built from `3bc0a48` and is stale.
   - `fix/products-no-stock` (from `production`): stock disabled behind `PRODUCTS_STOCK_ENABLED` (default false); card 3 is
     «رو به رشد», Product 360 shows a 14-day forecast, stock params ignored, no stock API calls. Awaiting owner review; not merged.
   - Commission rules for warehouse (`soon`) items and manual overrides are documented but untested on real data.
6. **Deferred decisions:**
   - Home ideas from the owner (not built): a daily summary to the owner's Telegram group (aggregates only; first check that the
     server can reach Telegram, which may be filtered); «امروز در برابر معمول همین ساعت» with an hourly chart; a role-based
     default home (a branch manager sees their own branch); auto-refresh.
   - Products stock (central and branch) is off until the warehouse API exists; re-enable with `PRODUCTS_STOCK_ENABLED=true`.
   - Pulse stock alerts wait for branch stock (vendor warehouse API: receipts, transfers, manual adjustments,
     balance per warehouse).
   - Pulse `.sm.jpg` in cover export/import, and `timeout 1800` around the build in `update.sh`.
   - Internal accounts stay in product sales (owner, 2026-11-10).

Last updated: 2026-12-06 · **typography settings (self-hosted Yekan Bakh Pro + variable Vazirmatn) and Smart Direct deleted** · **repo hygiene: `graphify-out` untracked, dead files removed, vendor chunk split, `npm ci`** · **store map planning report + rack product replacement merged into `production` (`7d1b220`) and `main` (`f9f1677`), pushed; the server is at `54b0d89` and gets them on the next `update.sh`** · **`feature/store-layout-rack-metadata` `1d81a74`, in sync with `origin`** · RFM/Club reverted on `main` 2026-10-27 (decision 0005)

## 1. Current priority

**Store map «فروشگاه» and store commission «پورسانت»** (since 2026-11-30). The Customers area below is released and in
maintenance; its rules and tests stay authoritative. Requirements and specs come from the Product Architect session; the
engineer implements only explicitly approved tasks.

- Customers, released: tier rules (Phase 1 + Amendment A + Correction), «از» day bound, channel-based tiers,
  Customers overview v3, internal (staff/desk) accounts (`0008`/`0009`), customer list redesign, speed work.
- Never re-add: RFM/«باشگاه مشتریان» (reverted 2026-10-27, decision 0005; archive branch only), campaigns/wallet gifts
  (removed 2026-11-30), Smart Direct (retired `3bc0a48`).
- Store commission rules: `docs/business-rules/store-map.md`; decisions 0011, 0012.

Details and history: §3 (Customers area only) and the Log.

## 2. Workflow

1. Read `CLAUDE.md`, then use the `elinor-context` skill to pick one module.
2. Read that module's `## N.` section in `docs/modules/MODULE_REGISTRY.md` and the source files it names.
3. Use Graphify MCP (`.mcp.json` → `graphify-out/graph.json`) only for cross-module impact. Verify against source.
4. Present a plan and wait for explicit authorization before editing.
5. Run the module's tests (backend tests need PostgreSQL via Docker Compose).
6. Update module docs and this file. No commit/push unless asked.
7. Tests: run the module's test files while working and read only the summary
   (`pytest -q <files> 2>&1 | tail -30`). Run the full backend suite only when the owner asks for it
   (it is slow: the export tests alone take about 10 minutes).
8. **Branches** (owner rule, 2026-10-26):
   - `production` = what the server runs. `update.sh` deploys only `origin/production`
     (`bash -c "$(curl -fsSL https://raw.githubusercontent.com/yuzservice/elinor-iq/production/update.sh)"`;
     the old URL on `main` now deploys `production` too).
   - `main` = development. Unreleased work (internal accounts) lives here and is not on the server.
   - A feature that should ship alone branches from `production`, merges into `production` for release, then
     `production` is merged into `main`.
   - Work in progress is parked on its own branch, e.g. `wip/rfm-stage-1b`.
   - Never run anything on the server; the owner runs `update.sh`.

## 3. State of the Customers area

| Feature | Source | Tests | Status |
|---|---|---|---|
| Tier engine + tier rules admin/modal + channel tiers | `tiers.py`, `tier_rules.py`, `tier_rule_admin.py`, `TierRulesModal.tsx` | `test_customer_tiers.py`, `test_customer_tier_rules.py`, `test_tier_channels.py`, `tierRules.test.ts` | PASSING; on `production` |
| Internal (staff/desk) accounts | `operators.py`, `internal_accounts.py`, migrations `0008_internalaccount`, `0009_seed_internal_accounts`, `InternalAccountPanel.tsx` | `test_internal_accounts.py`, `test_internal_accounts_seed.py`, `test_operator_accounts.py` | PASSING; `main` only |
| Customers overview (cards, lenses, compare, tier panel) | `overview.py`, `CustomerOverview.tsx`, `overviewDisplay.ts` | `test_customer_overview.py`, `overviewDisplay.test.ts` | PASSING; `feature/customers-overview`, uncommitted |
| RFM report + club menu | archive branch only | — | REVERTED 2026-10-27 (decision 0005) |
| Customer export | `export.py` | `test_customer_export.py` | FAILING before this work (3× `.content` on a streaming response, 1× missing fixture `api_client`) |
| Campaign report | `campaigns.py` | `test_customer_campaigns.py` | FAILING before this work (`assert 0 >= 600000`) |

**Full backend suite not run (owner rule); targeted suites only.** Latest targeted run: see the Log.

Rules and decisions: `docs/business-rules/customer-tiers.md`, `internal-accounts.md` (`customer-rfm.md` = reverted);
`docs/decisions/0001`–`0006`.

**Local database state (dev only):** customers `0001`–`0006`, `0007_tier_channels`, `0008_internalaccount`,
`0009_seed_internal_accounts` applied; 15 active internal accounts (6 staff, 9 desk), none with a tier. No RFM tables.
Tier rule sets: v1 active (general), v2 draft (channel, recreated by `0007_tier_channels`).

**Production steps when internal accounts are released (not run; needs owner approval to merge into `production`):**
1. `update.sh`; migrations `0008_internalaccount` and `0009_seed_internal_accounts` run when the backend starts.
2. `docker compose exec backend python manage.py refresh_customer_tiers --force` (clears the accounts' tiers).

Notes for the Product Architect / next task:
- `campaigns.py` imports `exclude_operator_accounts` but never calls it; internal accounts drop out of campaign
  reports only through their NULL tier. Left unchanged by rule.
- Reintroducing RFM: new migrations after production's latest, and signal scoring rebuilt on them (decision 0005).

## 4. Knowledge infrastructure

| Item | Location | State |
|---|---|---|
| Project rules | `CLAUDE.md` | Present |
| Context skill | `.claude/skills/elinor-context/SKILL.md` | Present |
| Docs index (Obsidian vault root) | `docs/00-HOME.md` | Present |
| Module registry | `docs/modules/MODULE_REGISTRY.md` | Present |
| Architecture / risks | `docs/architecture/SYSTEM_OVERVIEW.md` (section 8) | Present |
| Feature verification | `docs/implementation-status/FEATURE_MATRIX.md` | Present; Customer Master rows re-run 2026-10-24, others `NOT_RUN` |
| Graphify graph | `graphify-out/` (tracked since `b238c21`) | Rebuilt at `accb9d8` on 2026-10-25 (2,176 nodes, 6,566 edges, 125 communities); community labels not refreshed (`graphify label` needs an LLM key). Graph files are modified but not committed |

## 5. Shared workspace rules

- Two sessions share this local repo. **Product Architect** is read-only by default; **Software Engineer** makes approved code and doc changes.
- Never edit the same file from both sessions at once.
- Git-tracked docs are the source of truth, not chat history or account memory. Keep `CLAUDE.md`, this file, business rules and decisions aligned with the code; do not duplicate docs.
- Commit and push to the approved remote only when explicitly authorized. Verify `git status` and ahead/behind counts; never assume work is backed up.
- Never commit secrets, credentials, database dumps (`source/`, `backups/`) or customer records. `.env` is gitignored.

## 6. Git and backup state (checked 2026-12-05)

- Remote `origin` → GitHub `yuzservice/elinor-iq`.
- `production` = `1de6105` (merge of `feature/store-layout-rack-metadata`), pushed; it carries the POS cashier
  (`sales.0009_pos_cashier`), the invoices page and its move under «فروش». Server still runs the pre-cashier build until
  the owner runs `update.sh`.
- `main` = `f329a31` (merge of `production`), pushed.
- `feature/store-layout-rack-metadata` = `5602b20`, in sync with `origin`; only `e2e/` and its `.env.example`/`.gitignore`
  lines stay uncommitted (unrelated to the invoices work).
- Still open, not merged: `fix/products-no-stock`, `docs/stock-discovery` (both pushed).
- `feature/customers-overview` (local `d4cab16`) is on `production`.
- `archive/rfm-club-2026-10-27` (= old `main` `4a69c5d`, pushed): RFM Stage 1, club menu, internal accounts with the
  old migrations `0007_customer_rfm` … `0010_merge_tier_channels`. Reference only.
- `wip/rfm-stage-1b` (`d7bb88f`, pushed, untouched): built on the archived migration graph; needs rebasing onto new
  RFM migrations if RFM resumes.
- Uncommitted: nothing (clean working tree on 2026-12-04). `graphify-out/` is tracked but stale (built at `accb9d8`).
- Tracked docs: `CLAUDE.md`, `docs/`, `.claude/skills/`.
- `b238c21` (owner) tracks Graphify artifacts, `.mcp.json`, `.graphifyignore` and the UI prototypes, and updates `.gitignore`.
- Auth: git uses the GitHub CLI credential helper (`gh auth setup-git`, account `yuzservice`). The remote URL no longer embeds a token.
- The old personal access token was revoked by the owner on 2026-10-24.

## 7. Open gaps

- Pre-existing test failures, unrelated to this work: `test_customer_export.py` (3 failed: `.content` on a
  `StreamingHttpResponse`; 1 error: missing fixture `api_client`) and `test_customer_campaigns.py`
  (`test_customer_campaigns_api_and_redemptions`: `assert 0 >= 600000`).
- `campaigns.py` imports `exclude_operator_accounts` but never calls it; internal accounts leave campaign reports only
  through their NULL tier. Left unchanged by rule; needs an owner decision.
- Full backend suite not run (owner rule); targeted suites only.
- Internal accounts are on `main` only; releasing them needs owner approval (steps in §3).
- Graphify community labels are stale (`graphify label`); README index pages listed in `00-HOME.md` do not exist.

## 8. Next step

- Owner: run `update.sh` to deploy `production` `66a0502` (store map + «پورسانت»), then
  `docker compose exec backend python manage.py fix_historical_overlap` (dry run) and review the pages on real data.
1. Owner: review the commission figures for a recent day against the store's own numbers before relying on reports.
2. Decide on the pre-existing export test failures (the campaign report and its test were removed 2026-11-30).
3. Optional: `graphify update .` after this structural change (apps/store_map grew); propose before running.
4. Paused: faster server updates (`chore/faster-deploy`, no changes yet), products stock (`fix/products-no-stock`).

## 9. Log

### 2026-12-13 — Optional rack variant selection (`codex/store-rack-optional-variants`)
- The rack picker keeps parent product search as its first step; after selection, users may assign the whole parent or choose a specific variant. Variant ids are stored in live assignments and historical events, and the rack commission sweep matches POS items by parent or exact variant.
- Additive migration `store_map.0016_optional_slot_variants`; decision 0016 and store-map docs updated. The local backend exposed a missing `]` in the new variants endpoint at startup, causing restarts and 502 login/API errors; fixed. Backend is healthy and `/api/auth/csrf/` returned HTTP 200. Feature tests/build were not run; work is uncommitted and unpushed.

### 2026-12-06 (later) — Typography settings and Smart Direct removal
- Yekan Bakh Pro+ v5 (purchased license, fontiran.com) is self-hosted: `frontend/src/assets/fonts/YekanBakh-VF.woff2` (220 KB,
  variable `wght` axis) is bundled by Vite, so no CDN request and no manual upload — `update.sh` ships it inside the frontend
  image, and `docker/frontend.Dockerfile` already builds from source.
- Vazirmatn moved from three static weights (400/500/600) to the variable font (`vazirmatn-arabic-wght-normal.woff2`,
  `vazirmatn-latin-wght-normal.woff2`, subsets declared with `unicode-range`), so 100–900 are real weights instead of
  browser-synthesized ones. The three static files were deleted.
- Settings → «ظاهر و زمینه رنگی» gained «فونت و وزن متن»: family (وزیرمتن / یکان‌بخ) and weight scale (نازک / معمولی / ضخیم)
  with a live preview line. Preferences are per device in `localStorage` (`elinor-font-family`, `elinor-font-weight`) and land as
  `data-font` / `data-font-weight` on `<html>`; code in `src/lib/typography.ts`, `theme/ThemeProvider.tsx` (`useTheme`),
  `components/ui.tsx` (`TypographySwitch`), `styles/index.css` (`--app-font`, `--fw-*`) and `tailwind.config.js` (`font-sans`
  reads `--app-font`).
- The weight option shifts the whole scale one step (body 400 → 300/500 and `font-medium` … `font-black` likewise), so no page
  needed new classes.
- `backend/apps/smart_direct/` (models + migrations) deleted with owner approval. `smart_direct_*` tables in restored dumps are
  unmanaged and only dropped with explicit approval. `AGENTS.md`, `SYSTEM_OVERVIEW`, `MODULE_REGISTRY`, `FEATURE_MATRIX` and
  `docs/SMART_DIRECT_INSTAGRAM.md` updated.
- Verification: `npx tsc -b` and `npm run build` pass and the three woff2 files are emitted into `dist/assets`. No browser check
  of the two families or the three weight steps.

### 2026-12-06 — Repo hygiene, dead code, build and Docker trim
- `graphify-out/` (117 files, 11 MB, stale since `3bc0a48`) is untracked and ignored; the generated report stays local only and
  is refreshed with `graphify update .` when asked.
- Local-only tooling is now ignored: `e2e/` (Playwright/Browserless, token in `.env`), `prototypes/`, `docs/design/_preview-*.png`.
- Dead code removed: `frontend/src/components/TrendChart.tsx` and `features/customers/CustomerReportsPanel.tsx` (no importers,
  checked with an import-graph scan) and `docker/nginx.conf` (never mounted; `nginx-entrypoint.sh` writes the config).
- `backend/apps/smart_direct` stayed here; it was deleted later the same day (see the newer entry above).
- Fonts: `index.html` no longer loads Vazirmatn from the Google CDN; the three self-hosted woff2 files are the only source
  (removes a render-blocking third-party request on a filtered network).
- Bundle: React is split into a `vendor` chunk. Measured entry `index` 199.22 kB (62.74 gzip) → `vendor` 164.47 (53.66) +
  `index` 34.80 (9.66); the total is unchanged, but dependency code is now cached across deploys.
- Docker: `docker/frontend.Dockerfile` copies `package-lock.json` and runs `npm ci` instead of `npm install`.
- Verification: `npx tsc -b` and `npm run build` pass; `docker compose build frontend` passes; no browser check.

### 2026-12-05 — Rack sales report card (UI/UX)
- The planning panel is now a collapsible report body inside the live map card. Its controls (Jalali sales range, collapse) sit in the
  map toolbar, and the map's search box filters both tables. The body pairs «فروش کالاهای رگال‌شده» (product, units, amount) with a
  «کالاهای به‌زودی» table (رگال کردن / حذف, add search). Range presets, the sort select, the tabs, the rack/bar columns, the header
  stat chips and the map page heading/subtitle were removed on request.
- Local demo data for review: 5 racks / 16 racked products on the SARI layout, branch POS sales and complete `PosDaySync` rows.
- `GET /api/store-map/layout/product-sales/` also returns `revenue` per product (`amount × quantity`, the sales-summary
  expression). A missing row in an incomplete window stays «—».
- Verification: `tsc -b`; backend `tests/test_store_map.py` not run (Docker not available in this session).

### 2026-12-05 — Live layout planning panel
- Collapsible planning panel above the live map: POS units, a Jalali date range or rolling 24 hours, sorting, and rack highlighting.
- Sales appear in compact multi-column rows. Choosing a row highlights the matching racks.
- Trimmed map controls outside the designer and grouped planning filters beside their tabs. Upcoming entries can be removed manually after confirmation.
- Branch-specific upcoming list and confirmed placement with transactional removal. Apply additive migration `store_map.0013` locally.

### 2026-12-05 — Rack product picker
- Local rack dialog redesign: on-demand search, explicit per-product replacement, and the map's selected date in the dialog.
- Slot selection happens on the rack drawing. The selected slot's product panel fills the width below it.
- The drawing now opens search directly from a product code or empty slot. Enter accepts an exact code or explicit result, and Escape cancels.
- The rack dialog now has add, replace, and remove actions above the drawing with a short keyboard hint.
- Uses the existing slot queue for live and historical saves. Local browser verification pending.

### 2026-12-05 (part 12) — Cashier commission: no coefficient field, the counted invoices are the commission
- **Why (owner):** «قرار بود فرم ضریب عددی صندوقدار از فرانت حذف شه … تعداد فاکتور مشخصه». The numeric coefficient input was the
  wrong shape: the system already measures the invoices, so nothing should be typed.
- **Backend:** `cashier_commission.py` reports the counted invoices only — `commission`, `cashier_rate` and the summary's
  `commission` were removed from the payload; a shared cashier now goes to the earlier shift (then the lower staff id).
  `save_commission_staff` no longer accepts or validates a rate, and `_serialize_staff` no longer returns one. The
  `cashier_rate` column of `store_map.0012` is deprecated (kept unused for additive-migration safety); no new migration.
- **Frontend:** the cashier block in the employee form is just the branch-scoped picker; the staff card no longer shows a
  coefficient; `CashierCommissionCard` lists کارمند / صندوقدارها / پورسانت (تعداد فاکتور) and its headline card is the invoice total.
- **Verification:** `tsc -b`, `npm run build`, `tests/test_store_cashier_commission.py` (10 passed).

### 2026-12-05 (part 11) — Cashier commission: numeric per-invoice coefficient + branch-scoped cashier picker
- **Why (owner):** «ضریب نباید تومانی باشد باید عددی باشد به ازای هر فاکتور … تعداد فاکتور مشخص» and the employee form should read
  نام کارمند / شعبه پیش‌فرض / دسته‌بندی پیش‌فرض / ساعت ورود / ساعت خروج, with the cashier field appearing only when the «صندوق»
  default is chosen and listing only the cashiers of the selected branch.
- **Backend:** `GET /api/store-map/commission/cashiers/?branch=SARI` now scopes the cached cashier list to one branch (unknown or
  empty → all branches, response carries `branch`). `cashier_commission.py` keeps `invoices × cashier_rate` but the rate is a plain
  coefficient (rounded to two decimals) instead of a Toman amount. No model or migration change.
- **Frontend:** `CommissionManagePanel` rebuilt as one row (name, branch, default-category multi-pick, hour from/to). The category
  picker lists rack categories plus a «صندوق» option; choosing it reveals the branch-filtered cashier picker and the numeric
  coefficient field, with removable chips above. `CashierCommissionCard` shows the coefficient and the commission as numbers.
- **Verification:** `tsc -b` + `npm run build`; `tests/test_store_cashier_commission.py` (10 passed).

### 2026-12-05 (part 10) — Cashier commission «پورسانت صندوق»: staff linked straight to their cashiers
- **Why (owner):** first built as a «دسته‌بندی صندوق» line kind; the owner rejected that (one category per cashier is too much
  work) — «ما نباید دسته‌بندی بسازیم؛ ما فقط باید هر کارمند به صندوقدارش وصل کنیم». The line-kind design was reverted.
  Decision: `0013`.
- **Model (additive `store_map.0012`):** `StoreCommissionStaff.cashier_ids` (Elinor `pos_sales.cashier_source_id`s the employee
  rings for) and `cashier_rate` (`Decimal(18,2)`, Toman per invoice). `StoreCommissionLine` is untouched: no `kind`, no
  `cashier_ids`. An employee may be cashier-only (no rack line) or rack-only. Run `migrate` on the server (no data change).
- **Backend:** staff CRUD validates the linked cashiers against real invoices and the non-negative rate; `commission/rack-lines/`
  and the rack engine are unchanged. New `apps/store_map/cashier_commission.py` + `GET /api/store-map/commission/cashier-report/`
  (`branch`, `from`, `to`, `hour_from`, `hour_to`, `staff_id`) and `GET /api/store-map/commission/cashiers/` (cached POS cashier
  list with invoice counts). Rule: an invoice is credited to the staff whose shift covers its minute and who owns that cashier;
  a shared cashier goes to the highest `cashier_rate` (then earlier shift, then lower id), so an invoice is never double-counted;
  amount = credited invoices × `cashier_rate`. Qualifying invoices only (`sell`/`both`, not cancelled/deleted), Tehran time,
  online orders excluded.
- **Frontend:** the employee form in `CommissionManagePanel` has a «صندوقدارهای این کارمند» picker + per-invoice rate and renders
  them on each staff card; new `CashierCommissionCard` renders the cashier report under «گزارش پورسانت». `RackCategoriesPanel`,
  `ShiftsPanel` and `RatesMatrixCard` are back to their previous behaviour (no cashier categories).
- **Verification:** `tests/test_store_cashier_commission.py` **10 passed**; `tests/test_store_commission.py` +
  `tests/test_store_rack_commission.py` **29 passed, 1 failed** — `test_rack_commission_rules_midday_move_overlap_absence_warehouse_and_override`
  (`warehouse_revenue` 0 instead of 1,000,000) fails identically in isolation and against a `rack_commission_report` that is
  byte-identical to `HEAD` (`f06cd857…`), so it is **pre-existing** from `3efd7dd`'s category attribution, not this change.
  Frontend `npx tsc -b` clean, `npm run build` ok (1.09 s). Pages not opened in a browser; nothing committed yet.
- **Note:** the first (category) build was applied to the local dev DB and then rolled back (`migrate store_map 0011`) before this
  migration was applied, so local and server history match again: only `0012_staff_cashiers` remains.

### 2026-12-05 (part 9) — «فاکتورها» moved under «فروش» and opened to every channel
- **Why (owner):** «فاکتورها باید در زیر منو فروش باشد و شامل کل شعبات و اینترنتی باشد نه فقط مختص حضوری». The first
  version lived under «فروشگاه» and read only branch POS receipts; it also owned no place for online orders.
- **Backend:** the list now lives in `apps.sales.invoices` and is served by `GET /api/sales/invoices/` (`invoice_list`,
  `invoice_access` = the report roles, store-floor staff and agents excluded). Both sources are narrowed by the same
  window, shaped into one column set and combined with `.union()`, so a page is one indexed slice plus one `count()`:
  `pos_sales` (amount = sum of the five tender columns) and `orders` (amount = `Order.total_amount`, `items_count`,
  receiver as the party, Elinor status label). `branch` accepts `all` (default), a visible sales line, or `ONLINE`;
  `cashier` and POS `type` drop online rows because only the register has them. No combined money total is produced.
- **Frontend:** `/invoices` (`pages/InvoicesPage.tsx`) sits in the «فروش» submenu (`SALES_SUB_ITEMS` in `lib/nav.ts`, new
  `SalesSubNav` for mobile, expandable «فروش» group in the sidebar and the mobile drawer). `/store/invoices`,
  `features/store/invoices` types, `storeMap.invoices` and `canViewStoreInvoices` are gone; the store submenu is back to
  «چیدمان» + «پورسانت».
- **Timings (local, 30-day window = 10,543 invoices / 5,617 POS + 4,926 online):** UNION `count()` 21 ms, page 10 ms,
  page 3 10 ms.
- **Verification:** `tests/test_sales_invoices.py` 6 passed; `tsc -b`, `npm run build` (946 ms) and `nav.test.ts` 7 passed.
  Page not opened in a browser.

### 2026-12-04 (part 8) — Store invoices page «فروشگاه ← فاکتورها»
- **Why:** the owner had nowhere to look at branch POS invoices (with cashiers). Built deliberately light: one page of 20
rows, `count()` for the pager, cashier options cached 10 minutes; nothing aggregates over the history on page load.
- **Backend:** `apps/store_map/invoices.py` + `GET /api/store-map/invoices/` (`branch`, `from`, `to`, `cashier`, `type`,
`q` = invoice number or tracking code, `page`, `per_page` ≤ 50; defaults to the last 7 days, SARI). `view` access via
`store_map_access`; `store_staff` stays blocked by `accounts/middleware.py`. Rows carry the cashier, type, item count,
tenders and status (`paid` is the sum of tender columns, never an order total).
- **Frontend:** lazy `/store/invoices` (`pages/StoreInvoicesPage.tsx`), third submenu item «فاکتورها» (hidden for
`store_staff`), table on desktop and cards on mobile, Jalali range + cashier + type + number filter and a pager.
- **Timings (local, 197k POS rows):** 7 days 16 ms cold / 5 ms warm, 90 days 23 ms, page 3 16 ms, cashier options
29 ms cold / 0 ms cached.
- **Verification:** `tests/test_store_invoices.py` 5 passed; `tsc -b`, `npm run build` (968 ms) and `nav.test.ts`
7 passed. Page not opened in a browser.

### 2026-12-04 (part 7) — POS invoice cashier (صندوقدار) stored on every POS sale
- **Why:** the cashier commission (next step) counts invoices per cashier. Elinor keeps the cashier in
`mini_orders.creatorable_id` (an `admins` row, role «صندوقدار»); the API also returns `creatorable.name`.
- **Code:** additive `sales.0009_pos_cashier` adds `PosSale.cashier_source_id` (indexed) and `cashier_name`;
`sync.py:pos_cashier_fields()` fills them in the POS header upsert and the detail pass; `/api/sales/orders/` POS rows now
carry `cashier_name` / `cashier_source_id`.
- **History:** new command `import_pos_cashiers` reads the dump (`mini_orders.creatorable_id` + `admins`), dry-run by
default. Local run: `[APPLIED] 177,840 POS sales` — Sari 107,674 of 109,337 invoices carry a cashier; 1,663 have none
(invoices after the dump cutoff, filled by the next API sync) and 313 point at the deleted admin id 60 (id kept, no name).
Capri matched 0 locally because `sales.0008_remove_capri_branch` removed that line.
- **Server steps (owner):** `update.sh` (runs `sales.0009`), then once
`docker compose exec backend python manage.py import_pos_cashiers` (dry-run) and repeat with `--apply`.
- **Verification:** `tests/test_pos_cashiers.py` (3) + `tests/test_pos_sync.py` (22): **25 passed** (54.5 s).

### 2026-12-04 (part 6) — Store submenu renamed to «چیدمان»
- `STORE_SUB_ITEMS` in `frontend/src/lib/nav.ts` and the mobile switch in `features/store/StoreSubNav.tsx` now label
`/store` «چیدمان» instead of «رگال‌ها»; `nav.test.ts` updated. The page's own tabs («چیدمان فروشگاه», «دسته‌بندی رگال‌ها و
محصولات», «طراحی نقشه», «قالب رگال‌ها») are unchanged.
- Cashier (صندوق) commission and side-work commission were reviewed but not built: cashier identity exists in the source
data (`mini_orders.creatorable_id` → `admins`), while parcel counts have no data source yet. Awaiting owner decisions.

### 2026-12-04 (part 5) — Handoff state resynced after the store work was released
- Documentation only; no code, migrations or tests touched.
- «Start here», the «Last updated» line, §6 (git state) and §8 (next step) were stale at 2026-11-14/2026-10-27 and still
described the store map as unmerged. They now show the verified git state: `production` `66a0502`, `main` `1af88b0`,
`feature/store-layout-rack-metadata` `3efd7dd` (clean, in sync), server at `54b0d89` waiting for `update.sh`, and the
post-deploy step `fix_historical_overlap` (dry run).
- `docs/design/README.md`: `home-prototype.html` and `store-map-prototype.html` moved from «In progress» to Implemented with
their merge commits.

### 2026-12-04 (part 4) — Non-Rack Product-Category Commission Lines & Removal of Unracked Review Clutter
- **Category-backed commission lines (`RackCategoriesPanel.tsx`, `rack_commission.py`):**
  - Added optional `CategoryTreeSelect` website-category picker to `RackCategoriesPanel.tsx` so non-rack categories (e.g. `اکسسوری`) link directly to website categories (`StoreCommissionLine.category_ids`), prefill by default only for assigned staff in `ShiftsPanel.tsx` (via `Staff.line_ids`), show `(محصول)` badges across manage/rate/shift views, and display combined rack + product-category coverage.
  - Updated `rack_commission.py` (`_shift_line_weights`, `list_shifts`, `list_rates`, `rack_commission_report`) so unracked POS items matching a category-linked line attribute directly to co-present shifts carrying that line with their independent `share_percent / 100`, while keeping physical rack attribution (`active_racks`) first priority so racked items never double-count; also fixed line-matching priority (`staff_rack_lines or cat_matched_lines or all_rack_line_ids`).
- **UI cleanup (`RackCommissionView.tsx`, `StoreCommissionPage.tsx`):**
  - Removed the «بدون مسئول / نیازمند بررسی» KPI card and the entire «اقلام بدون رگال / نیازمند بررسی» table/override section per owner request (`soon`/warehouse items should not clutter the commission report), replacing the 4th KPI card with «فروش از دسته‌بندی محصول» (`summary.category_revenue`). No destructive DB migrations.
  - Removed the redundant «گزارش لاین و کالا» tab from `StoreCommissionPage.tsx` (leaving «گزارش پورسانت», «ثبت عملکرد روزانه», «کارمندان و ضرایب»; backend `/api/store-map/commission/` kept intact for compatibility/tests).
- **Optimizations (`layout.py`, `rack_commission.py`, `StorePage.tsx`, `StoreCommissionPage.tsx`):**
  - Historical slot auto-save (`PUT /api/store-map/layout/historical/`) now passes `include_layout=false` from `StorePage.tsx` so backend reconstructs and returns only the edited `slots` (`_historical_slot_payloads`) instead of replaying and serializing the full branch `layout` on every click.
  - Commission report (`GET /api/store-map/commission/rack-report/`) now supports `include_unracked=0` (sent by `StoreCommissionPage.tsx`) to skip querying unused `Product.title` rows and building/serializing `unracked_items` payloads.

### 2026-12-04 (part 3) — Independent Per-Staff `share_percent` Credit (`rack_commission.py`)
- **Cause:** On `2026-12-02` (`11 Azar`), multiple staff worked overlapping hours with `100%` on «رگال چپ سالن»; dividing by `max(100.0, sum(staff_weights.values()))` diluted Fatemeh Zaheri's sold garment units by 3 (morning) and 5 (afternoon overlap) down to `7.32` instead of granting each `100%` assignee the full units of their rack line.
- **Fix (owner rule: when multiple staff are given `100%`, each receives the full category count independently without taking from anyone else):**
  - Updated `backend/apps/store_map/rack_commission.py` (`rack_commission_report`) so each matching shift receives `staff_weights[sid] / 100.0` directly (`100%` = full `1.0 × qty`, partial `%` = fractional share; branch summary `total_units` / `racked_revenue` remain single-counted).
  - Updated helper text in `frontend/src/features/store/ShiftsPanel.tsx` to state `مستقل؛ ۱۰۰٪ = عدد کامل فروش بدون تقسیم بین نفرات`.
  - Updated `test_rack_commission_rules_midday_move_overlap_absence_warehouse_and_override` and added `test_concurrent_100_percent_staff_on_same_line_receive_full_units` in `backend/tests/test_store_rack_commission.py`.

### 2026-12-04 (part 2) — Preserve Later Snapshots on Backward Historical Backfill (`fix_historical_overlap`)
- **Root cause:** `save_historical_slots` in `backend/apps/store_map/layout.py` inserted incremental `SlotProductHistory` rows (`old=None -> new=C`) at `target_dt` without adding compensating clear/restore transitions at the earliest subsequent snapshot `t_next > target_dt`. When the owner entered `11 Azar 09:00` first and `1 Azar 09:00` second, replaying events `<= 11 Azar` merged `1 Azar` items into `11 Azar` slots (including previously empty slots).
- **Fix (`layout.py`):**
  - Updated `save_historical_slots` to snapshot `expected_next = slot_products_at(valid_slots, t_next)` for `t_next = earliest at > target_dt` before modifying `target_dt`, write `target_dt` events, and emit minimal compensating events (`_slot_diff_events`) at `t_next` so later snapshots and live history remain unchanged.
  - Added `repair_historical_backfill_overlap` + management command `fix_historical_overlap` (dry-run by default unless `--apply` is passed) comparing per-slot cutoff (`id <= max_id_at(slot, T)`) vs all events `<= T` so post-backfill edits on a handful of slots never mask earlier overlap on remaining slots.
- **Verification:** Added `test_backward_backfill_preserves_later_snapshots_and_empty_slots`, `test_repair_historical_backfill_overlap_fixes_mixed_snapshots_idempotently`, and `test_repair_uses_per_slot_cutoff_when_later_edits_follow_backfill` in `backend/tests/test_store_map_history.py`; `python3 -m py_compile` and `git diff --check` passed locally (container pytest pending local Docker startup; earlier 5-test run on server passed).

### 2026-12-04 — Arbitrary Per-Unit Commission Multipliers (`units × rate`) & Store Layout Auto-Save
- **Per-unit commission multiplier (`store_map.0011`):**
  - Widened `StoreCommissionRate.rate_percent` in `backend/apps/store_map/models.py` via additive migration `0011_commission_rate_unit_scale` (`max_digits=5` -> `max_digits=18, decimal_places=2`) and removed the `0..100` cap in `rack_commission.py:save_rates` and `RatesMatrixCard.tsx` (now accepts any non-negative finite number including `1200`, `۱٬۲۰۰`, decimals).
  - Changed rack commission calculation in `rack_commission.py:rack_commission_report` from `share_rev * (chosen_rate / 100)` to **`share_qty * chosen_rate`** (staff unit share from attendance hours, assigned rack categories, and line share %, multiplied by configured `(staff, line)` rate; e.g. `100 × 1200 = 120,000` Toman), and scoped `staff_rack_lines` cleanly per staff's matching racks before cross-rack fallback.
  - Updated UI text & formatting in `RatesMatrixCard.tsx`, `RackCommissionView.tsx`, and `StoreCommissionPage.tsx` to display `(تومان / عدد)` and `units × rate = commission` cleanly.
- **Store layout & rack metadata auto-save (`storeMap.ts`, `StorePage.tsx`, `RackDialog.tsx`):**
  - Added `keepalive` (`body < 60KB`) to `updateSlot`, `updateRackMeta`, and `saveHistorical` so edits survive immediate tab closes.
  - Removed the manual «ذخیره برای این تاریخ» bottleneck in historical layout mode (`StorePage.tsx`): slot product edits on past dates now auto-save immediately through a serialized queue (`slotSerial`), updating the saved slot in place, keeping failed items for one-click retry (`SaveState`), flushing when switching dates/revisions, and guarding `beforeunload` / navigation while saves are in flight.
  - Added debounced (`500ms`) + `onBlur` + close-flush auto-save for `RackDialog` rack code & immediate auto-save on rack category select changes (alongside live `slotSaveStatus` feedback).
- **Verification (local uncommitted working tree on `feature/store-layout-rack-metadata` `b55f7ab`, also carrying the earlier `pos_refund_items` fix):**
  - Frontend: `npx tsc -b`, `npx vitest run src/features/store` (`3 files / 30 passed`, including new `commissionAndAutosave.test.tsx`), and `npm run build` (`924ms`) all passed after final edit. (`npx vitest run` full earlier run: 22/23 passed; pre-existing Node `localStorage` failure in `src/lib/theme.test.ts`).
  - Backend: `python3 -m py_compile` passed on all modified Python files; `pytest tests/test_store_rack_commission.py` & `tests/test_product_daily.py` require container PostgreSQL (Docker Desktop was not running on the Mac during this step — run once Docker is up or before pushing).

### 2026-12-03 — Store layout tab and rack metadata
- Renamed the `/store` tab and heading to «چیدمان فروشگاه». The shared rack dialog offers title and category editing in «طراحی نقشه» only. See decision 0012.

### 2026-12-02 (part 5) — Guard `pos_refund_items` against orphan `PosSaleItem`s (`pos_sale=None`)
- **Production verification & uncovered bug:** On `/opt/elinor-iq` (commit `54b0d89`), `fix_dump_timestamps --apply` repaired and committed **2,306,303** rows (`customers` `287,573`, `customer_addresses` `235,077`, `products` `7,894`, `variants` `80,729`, `orders` `323,095`, `pos_sales` `192,294`, `pos_sale_items` `394,574`, `online_invoices` `569,269`, `online_payments` `215,798`); SARI `lt10` dropped from `17,940` (`06:21..23:51`) to **`0`** across all Nov–Dec days (`10:01..23:02`, Fridays `16:06..21:54`). However, `_refresh_downstream_views()` halted in `products.daily.refresh_daily_sales` with `NotNullViolation: null value in column "day" of relation "product_daily_sales"`.
- **Root cause (`apps/sales/semantics.py`):** `pos_refund_items()` filtered only `pos_sale__deleted_at__isnull=True` on nullable FK `pos_sale`, producing a `LEFT OUTER JOIN pos_sales` that admitted orphan `PosSaleItem(pos_sale=None, type="refund")` rows with `day=NULL` and `sales_line=NULL` (e.g. items whose header belonged to filtered/missing `mini_orders`).
- **Fix & tests:** Added `pos_sale__isnull=False` to `pos_refund_items()` in `apps/sales/semantics.py` and added `test_orphan_refund_item_without_pos_sale_is_ignored_in_daily_sales` in `tests/test_product_daily.py`.
- **Verification:** `tests/test_product_daily.py` (`6 passed`), `tests/test_product_mix_returns.py` (`4 passed`), `tests/test_sales_kpis.py` (`2 passed`), `tests/test_store_commission.py` (`22 passed`), `tests/test_dump_timezone_fix.py` (`3 passed`), and `git diff --check` all passed locally (uncommitted on `main`).
- **Next for server (after commit & push to `main`/`production`):** Run `update.sh`, then finish the interrupted post-repair refreshes (`products_daily`, `refresh_customer_metrics`, `home_cache.clear()`).

### 2026-12-02 (part 4) — Dump Import UTC Fix & Idempotent Timestamp Repair (`fix_dump_timestamps`)
- **Root cause:** MariaDB SQL dumps store naive datetimes in **UTC**, whereas REST API responses return naive datetimes in **Asia/Tehran**. `dump_import/mapping.py` (`as_dt` / `as_date`) previously attached `Asia/Tehran` and converted to UTC (`-03:30` after Sept 2022, `-04:30` summer 2022 DST, `-1` day on `birth_date`). As a result, Sari POS sales ingested from `/source/elinor_new28nov2026.sql` appeared starting around `06:21–07:00` Tehran instead of `10:00+`, causing commission `hour_from` changes before `10:00` to change unit totals. API-synced rows (`parsers.py:parse_datetime`) were already accurate.
- **Importer fix (`backend/apps/integrations/elinor/dump_import/mapping.py`):** Updated `as_dt` to interpret MariaDB dump datetimes directly as UTC, `as_date` to keep literal `YYYY-MM-DD`, and added `legacy_tehran_dt` / `legacy_tehran_date` / `dt_repair_pair` / `date_repair_pair` strictly for idempotent repair matching (`docs/CORE_HISTORICAL_IMPORT.md`, `MODULE_REGISTRY.md` `## 7.`, `FEATURE_MATRIX.md` updated).
- **Idempotent repair (`timezone_repair.py`, `management/commands/fix_dump_timestamps.py`):** Streams the historical dump (defaulting to latest successful `ImportRun.dump_path`), computes exact `(old_legacy_tehran, new_utc)` pairs per column, and uses `IS NOT DISTINCT FROM` column-level guards (`dry-run` default, `--apply` to execute) across `customers` (`birth_date`, `created_at_source`, `updated_at_source`), `customer_addresses`, `products`, `variants`, `orders` (plus `details_synced_at`), `pos_sales`, `pos_sale_items`, `online_invoices`, and `online_payments` (plus `paid_at` recomputation + `_refresh_customer_stats`), then refreshes `refresh_daily_summary()`, `run_daily(if_due=False)`, `refresh_customer_metrics()`, `warm_customers_cache(force=True)`, and `home_cache.clear()`. Preserves API-synced/updated rows and never double-shifts.
- **Verification (local, uncommitted on `main` `e1c9ff4`; note `origin/production` is at `e40a0e6`, 27 commits behind `main`):**
  - `tests/test_dump_timezone_fix.py`: `3 passed` (`1.99s`); `tests/test_dump_import_extract.py`: `3 passed`; `tests/test_store_commission.py`: `22 passed`; `tests/test_product_daily.py`: `5 passed`. (`tests/test_home_summary.py`: `12 passed, 3 failed` due to pre-existing removed `SalesLine.CAPRI` references).
  - Read-only `--dry-run` on `/source/elinor_new28nov2026.sql` against local DB (prior to `dt_repair_pair` single-parse micro-optimization): matched `1,374,412` rows (`customers` `265,641`, `customer_addresses` `219,700`, `products` `7,369`, `variants` `76,097`, `orders` `288,022`, `pos_sales` `169,479`, `pos_sale_items` `348,104`, `online_invoices` `0`, `online_payments` `0` because local `online_invoices`/`online_payments` only start `2026-09-21` from API sync); Sari before `n=108,893`, `lt10=15,790` (`06:21 .. 23:51`).
- **Next for server (after commit, push `main`, and merge `main` -> `production`):** Back up PostgreSQL (`docs/runbooks/backup.md`), run `update.sh`, run `fix_dump_timestamps` dry-run then `--apply`, and verify Sari `lt10 == 0`.

### 2026-12-02 (part 3) — Multi-product Rack Slots & Hover/Touch Full Titles (`store_map.0005`)
- **Models & migration (`0005_multi_slot_products`):** Changed `SlotProduct.slot` from `OneToOneField` to `ForeignKey(..., related_name="assignments")` with `position` (`PositiveSmallIntegerField`) and `UniqueConstraint(fields=["slot", "product"], name="store_slot_product_unique")`. Strictly additive; preserves all existing slot items and `SlotProductHistory`.
- **Backend (`layout.py`, `views.py`, `templates.py`):** Replaced single-slot mutation with `set_slot_products` supporting `{action: "add"|"remove", product_id}`, `{product_ids: [...]}`, and legacy `{product_id: id|null}` (max 15 products/slot), keeping `slot_payload` backward compatible (`products: [...]` + `product: first|null`) and logging accurate per-item `SlotProductHistory` (`assign` / `clear` / `slot_removed`).
- **Frontend (`Board.tsx`, `RackDialog.tsx`, `StorePage.tsx`, `geometry.ts`, `storeMap.ts`, `types.ts`):**
  - Linear full pieces with 2+ garments render as segmented side-by-side color bars with per-item short codes; half pieces split color stripes on the spine pin with `·`-joined codes; hub step dots render conic color slices with `·`-joined arm-tip codes.
  - Added `InspectCard` on `Board.tsx` (`hover`, `focus`, and 280ms touch long-press; Escape / outside tap dismissible; `z-index: 58` over immersive fullscreen overlay) showing full non-truncated product titles; tapping a piece/step opens `RackDialog` pre-selected to that slot.
  - Updated `RackDialog.tsx` so multiple garments can be stacked or removed per slot without jumping slots, and removed `truncate` on all slot list, detail, and search titles (plus enabled detail card for read-only roles). Queued optimistic slot updates per slot in `StorePage.tsx`.
- **Verification:** `pytest tests/test_store_map.py` (31 passed), `tests/test_store_map_templates.py` (26 passed), `tests/test_store_map_codes.py` (11 passed), `tests/test_store_commission.py` (22 passed); frontend `npx tsc -b`, `vitest run` (`4 files / 37 tests`), `npm run build` (`914ms`), and `git diff --check` all passed locally (`fa43231` on `main` / `origin/main`; `store_map.0005` applied locally; docs updated in working tree).

### 2026-12-02 (part 2) — Store Commission Lines & Staff (`store_map.0004`)
- **Models & migration (`0004_store_lines_and_staff`):** Added `StoreCommissionLine` (`store_commission_lines`: live unique `name`, `category_ids` ArrayField, `deleted_at`) and `StoreCommissionStaff` (`store_commission_staff`: live unique `name`, optional `branch`, M2M `lines`, `deleted_at`). Additive migration; requires `manage.py migrate` on server.
- **Permissions & APIs:** Added `store_commission_manage_access` (`super_admin`, `admin`, `manager`) and `me.store_commission_manage` (`accounts/permissions.py`, `views.py`), `/api/store-map/commission/lines/` & `.../staff/` GET/POST/PUT/DELETE, and extended `commission_report` (`commission.py`) to accept `staff_id` (auto-defaults branch to `staff.branch`), `line_ids`, and manual `category_ids`, returning per-line counts (`lines`) and deduplicated product totals (`results`, `total`).
- **Frontend:** Added `CommissionManagePanel.tsx` and two tabs in `StoreCommissionPage.tsx` («گزارش پورسانت» and manager-only «لاین‌ها و کارمندها»), plus `کارمند` & `لاین` pickers in the report bar and `canManageStoreCommission` in `lib/nav.ts`.

### 2026-12-02 — Store submenu («رگال‌ها» / «پورسانت») & commission report
- **Submenu split under «فروشگاه»:** Updated `Sidebar.tsx`, `lib/nav.ts` (`STORE_SUB_ITEMS`, `canViewStoreCommission`), `app/App.tsx`, `StorePage.tsx`, and added `features/store/StoreSubNav.tsx` (mobile `lg:hidden`) so existing racks/map/templates move cleanly under **«رگال‌ها»** (`/store`) while **«پورسانت»** lives on `/store/commission`.
- **Role access:** Added `store_commission_access` in `accounts/permissions.py` and `store_commission` in `/api/auth/me/` (`accounts/views.py`); allowed for all store-map roles except `store_staff`.
- **Backend commission endpoint (`GET /api/store-map/commission/`):** Added `backend/apps/store_map/commission.py`, `views.py:commission`, `urls.py`, and `backend/tests/test_store_commission.py`. Uses `visible_pos_items()` minus `pos_refund_items()`, `PRODUCTS_EXCLUDE_INTERNAL_SALES`, `TruncTime(..., tzinfo=Asia/Tehran)` with half-open `[hour_from, hour_to)` shift slicing, in-memory subtree map + `Exists(ProductCategory)` query optimization, and counts overlapping categories fully in `categories` while deduplicating `results` and `total.units`.
- **Frontend UI (`StoreCommissionPage.tsx`):** Calm `HomePage`-matched header, picker bar (`BranchPicker`, `JalaliRangeField`, `HourPicker`, `CategoryTreeSelect`), 2 summary cards (top 8 categories when «همه» is active), and 4-column table + total footer (`docs/design/commission-prototype.html`).
- **Verification:** `npx tsc -b`, `npm run build`, `vitest run` (`4 files / 34 tests` passed), and `python3 -m py_compile` passed locally; `pytest tests/test_store_commission.py` awaits container run on PostgreSQL.

### 2026-11-30 — Coverage notice removal, Campaigns removal, Customers speed & Jalali date filter (+ working-tree CAPRI removal)
- **Coverage notice removed:** Deleted `DATA_COVERAGE_MESSAGE` and `CoverageNotice` from `AppShell.tsx`, `components/ui.tsx`, `lib/nav.ts`, and `lib/nav.test.ts`.
- **Campaigns & Wallet Gifts removed:** Deleted `apps/customers/campaigns.py`, `tests/test_customer_campaigns.py`, `/api/customers/campaigns/` route/view, `ElinorClient.get_actions`/`get_action`, `CustomerCampaignsPanel.tsx`, and `services/campaigns.ts` (`CustomersPage.tsx` now renders tier rules modal + `CustomerListPanel`). `PosSale.from_wallet_amount` kept for sales & Customer 360.
- **Customers performance (`~291k` customers):**
  - Switched `settings.CACHES` to shared PostgreSQL `DatabaseCache` (`django_cache`, migration `customers.0015_performance_indexes_and_cache`) and added `warm_customers_cache()` after `refresh_customer_metrics` / `tier_refresh` / `sync_elinor_hourly`.
  - Added B-tree indexes (`last_purchase_at`, `first_purchase_at`, `total_amount`, `avg_basket`, `invoice_count`, `channel`, `birth_month` on `customer_metrics`; `created_at_source`, `(last_name, first_name, -source_id)`, `gender` on `customers`) and GIN indexes (`lines`, `payments`, `sizes`, `cities`, `province_ids`, `city_ids`).
  - Replaced `LEFT OUTER JOIN customer_internal_accounts` in `exclude_operator_accounts` with `pk__in`; added `_fast_metric_page` index lookup for descending metric sorts; consolidated `hydrate_customer_rows` (reuses `select_related("metrics")`, 1 `Order` query, 1 `PosSale` query, skips `_pos_amounts` when `CustomerMetrics` is current); deduplicated unfiltered `list_summary` baseline; consolidated `_fill_rates` into 1 SQL filter scan + `COUNT(DISTINCT customer_id)` on `customer_tier_history`.
  - Optimized `overview.py` with single-pass `online_gw` CTE and split `e_inv` (no `pos_sale_items` scan) from window-bounded `e_win` (`pos_amounts`). Removed initial 300ms mount debounce in `CustomerListPanel.tsx` `useLiveQuery`.
- **Customers top date filter unified:** Upgraded `CustomerOverview.tsx` top bar to frosted-glass `JalaliRangeField` («بازه» & «مقایسه») matching `HomePage.tsx`, with `period=custom` (`from`/`to`) and `compare=custom|none` (`cfrom`/`cto`) support in `overview.py`, `services/customers.ts`, `types/index.ts`, and `overviewDisplay.ts`.
- **Pre-existing working tree changes committed together (owner approved):** `CAPRI` branch removal across `sales`, `store_map`, `products`, `customers/overview.py`, frontend helpers, plus `home-header-prototype.html`.
- **Checks (Mac, Docker off):** `py_compile` pass on all modified Python files; frontend `tsc -b`, `npm run build`, and `vitest` (`overviewDisplay`, `customerListUrl`, `nav`) passed (41/41); full `vitest` and Django `pytest` need Docker Postgres + migration `0015` (and remaining `capri` references in older tests like `test_customer_overview.py` lines 113/184 may need updating separately if CAPRI is removed from `SalesLine`).

### 2026-11-14 — Hide Capri (`feature/hide-capri`, from `production` `514e542`)
- `HIDDEN_SALES_LINES` (default `CAPRI`) removes a store line from every report; data, sync, tiers, `CustomerMetrics` and campaigns unchanged (decision 0010, `docs/business-rules/hidden-sales-lines.md`). Merged into `production` and `main` 2026-11-14 (`74fbbf3`). Server: `update.sh`, then once `docker compose exec backend python manage.py products_daily`.

### 2026-11-14 — Home v3 (`feature/home-v3`, from `production` `514e542`)
- Reference updated (`home-prototype.html`, sha256 cba2d982…). Backend: `period=yesterday` (whole previous Tehran day, 24 hourly buckets, vs −7 days or the same Jalali day last year); custom ranges of 1–3 days hourly with ISO hour keys and future flags, longer ranges daily; summary cache key carries the Tehran date (`home_cache.summary_key`).
- Frontend: «دیروز» in «بازه»; multi-day hourly axis (MM/DD at 0, «۱۲» at noon, dashed day separators, 1 px gap over 40 bars); branch table replaced by tiles above the cards (total with share donut; per branch rank, change, sparkline from `trend[].lines`, comparison marker; click toggles «شعبه»; `features/home/tiles.ts`). With a branch selected the tiles read the unfiltered payload of the same range (same endpoint, cached), so the other branches stay visible.
- Tests: `test_home_summary` 15, `test_home_performance` 7, vitest `tiles.test.ts` 4; tsc clean. Merged into `production` and `main` 2026-11-14 (`74fbbf3`, after resolving conflicts with `feature/hide-capri` in `home.py` / `HomePage.tsx`).

### 2026-11-13 — Home hover details (`feature/home-hovers`, from `production` `ef47b78`)
- Reference updated (`home-prototype.html`, sha256 b7275afd…). «روند فروش» bars are buttons (hover, Tab focus, tap) opening a card beside the bar, clamped inside the chart: time («ساعت ۱۴:۰۰ تا ۱۵:۰۰» / weekday + date), sales, named comparison with change (hidden when off or not comparable), invoices / items, per-branch sales for «همه شعب»; Escape and leaving the chart close it. The summary payload carries per-bucket `invoices`, `items`, `lines` and per-row `compare_sales`; no extra request on hover.
- Native tooltips on card deltas, branch rows, the target «expected by today» marker (now with a 10 px hit area) and each line's target bar. Weekday names come from `jalaliWeekday()` (fixed +03:30 offset; 1405/08/20 = چهارشنبه). Tests: `test_home_summary` 13, `test_home_performance` 7, vitest weekday test. Not merged; owner reviews locally.

### 2026-11-13 — Home v2 and speed pass (`feature/home-v2-performance`, from `production` `766bff9`), checkpoints
- Step 0: reference v2 saved as `docs/design/home-prototype.html` (sha256 3b124b47…, replaces v1); sample data only. Not merged; owner reviews locally.
- Step 1: Home rebuilt to v2: pickers «بازه» (امروز default) / «مقایسه» / «شعبه» in the URL with a range line; four cards → branch table (with «کل الینور») → one «روند فروش» (hourly 0..23 for امروز, future hours faded; dashed comparison markers) → targets (branch-aware) → attention. Fixed: «امروز» compared against the previous 24 h; now the same weekday last week or the same Jalali day last year, up to the same time. Other ranges shift by whole days. `test_home_summary` rewritten (14 with targets file: 20 passed).
- Step 2 speed: `SLOW_API` request log (≥ 300 ms, `apps/core/timing.py`) and Postgres `log_min_duration_statement=500ms`; additive `sales.0007` `sales_daily_summary` (closed days × line: sales, invoices, items, buyer ids; nightly `sales_daily_summary --if-due`, 1.4 s locally) read by Home for closed days (equal to the live path on every tested range); `customers.0014` GIN index on `customer_metrics.product_ids`; pairs answers cached 1 h; Postgres sized for 8 GB in compose; heavy jobs only 02:00–05:00 Tehran; every route lazy (main bundle 487 → 193 kB, gzip 146 → 62 kB).
- Local timings (cold, before → after): home 90 d 279 → 81–114 ms, custom 8 months 615 → 195–221 ms; customer list by category (258 products) 106 → 38 ms query; pairs 12 months 324 ms cold → 1 ms cached. Runbook: `docs/runbooks/performance.md`.
- Step 3: `scheduler` now mounts `docker/scheduler-entrypoint.sh` (run with `/bin/sh`), so scheduler changes need no rebuild; owner then removes the temporary `products_daily` crontab line (runbook). Optional build args `APT_MIRROR`, `PIP_INDEX_URL`, `PIP_TRUSTED_HOST` from `.env` (empty = unchanged); `update.sh` builds under `timeout 1800` and falls back to existing images. Mirror test with curl → 200 in the runbook (goal: Pillow for Pulse).
- Step 4 tests: new `test_home_performance.py` (7: summary table = semantics, idempotent, no today row, home stored = live on 4 ranges, partial-day split, slow-request log only for slow /api/ without query strings); `test_home_summary` 11, `test_sales_targets` 9, `test_customer_list_redesign` 21, `test_product_report` 6; tsc clean; vitest 108 passed, 1 known failure (theme, no localStorage).
- Step 5 docs: `home-and-targets.md` (v2 filters, comparisons, sections, speed), `docs/runbooks/performance.md` (slow-endpoint and slow-SQL commands, Postgres settings, nightly window, crontab removal, mirror test), MODULE_REGISTRY §2.
- Step 6: screenshots 1440/375 px, dark/light, امروز and ۳۰ روز with ساری (local data, not in the repo). Differences from the reference: amounts use the app's میلیارد/میلیون formatting instead of the prototype's fixed «میلیون»; the daily axis shows Jalali month/day instead of day numbers; today with no sales shows ۰ and «▼ ۱۰۰٪» as data, not a placeholder. Not merged; owner reviews locally.

### 2026-11-12 — Home redesign with sales targets (`feature/home-redesign`, from `production` `401c018`), checkpoints
- Step 0: reference saved as `docs/design/home-prototype.html` (sha256 2bd24581…); sample data only. Not merged; owner reviews locally.
- Step 1: additive `sales.0006` (`sales_targets`, `sales_target_changes` audit). `apps/sales/targets.py`: Jalali month/season/year bounds (Esfand 29/30), progress (expected = elapsed ÷ total days, pace, forecast, required daily, line status ±3 points), copy-from-last-year preview (last year's target, else sales; in-store months before 1404/03/10 left empty). APIs `GET|PUT /api/sales/targets/`, `GET /api/sales/targets/copy-preview/` (super_admin, admin, manager), `GET /api/home/targets/?scope=` (cached 60 s).
- Step 1 UI: Settings «تارگت‌ها» grid (`features/home/TargetsPanel.tsx`), home «تارگت فروش» section (`TargetsSection.tsx`). Removed the hard-coded 3-billion target: `TargetGauge` (home), and the Sales page's in-memory target section, modal, card footer and CSV rows.
- Step 2: Home rebuilt in the reference order (`pages/HomePage.tsx`; `apps/core/home.py`): sync pill, period bar (امروز/۷/۳۰/۹۰/دلخواه, URL state, `JalaliRangePopover`), «امروز تا این لحظه» vs the same weekday last week, trend with dashed comparison, branches, targets, four real cards with sparks and links, «نیاز به توجه» (targets behind, new drivers via additive `products.0004` status log, overdue calls/escalations for call managers, tier drops, failed sync for super admin). `GET /api/home/summary/` 17–228 ms uncached locally, cached 60 s.
- Tier-change fix (customer list «تغییر سطح» and Home): natural changes only (reason daily/sync), same channel only (both empty = same), a move to no tier is not a drop. Local 30-day drops 14,482 → 14,468 (real daily moves, spike of 5,375 on 2026-11-02); rises 2,663. Tests in `test_customer_list_redesign.py`.
- Step 3: removed the old home payload and fake numbers with the page rewrite, `apps/core/home_metrics.py` (only its test used it), `components/dashboard/metricCards.tsx`, `primitives.tsx`, `tokens.ts`, `ChannelMix`, the `HomeSummary`/`HomePeriod` types (callers checked; only `RevenueChart` remains, used by Sales). `test_api` checks the new payload.
- Step 4 timings (local, API, after process warm-up): summary cold 48 ms (today) / 78 (30 d) / 255 (90 d) / 167 (custom month), cached ≤ 1 ms; targets cold 4–40 ms. The first request after a backend restart reached 502 ms (90 d) before the shared attention counts were cached; attention is now cached 60 s, with roles applied per request.
- Step 5 tests: `test_home_summary.py` (7: figures from semantics, internal accounts not buyers, «—» before in-store history, no old payload keys, today vs same weekday, each attention rule, role filtering, agent 403) and `test_sales_targets.py` (9). Home, sales, customer-list and product files pass; known failures unchanged (`test_gateway_payments` 1, vitest theme 1).
- Step 6 docs: `docs/business-rules/home-and-targets.md`, decision 0009, MODULE_REGISTRY §2, FEATURE_MATRIX, customer-list tier-change rule, deferred owner ideas in «Start here».
- Step 7: screenshots at 1440 and 375 px, dark and light, with and without a target (local data; not in the repo). Differences from the reference: the expected-pace marker uses the ink token and is labelled «خط عمودی» (dark in light mode); «امروز» is hourly; partial-target companies name the lines they add up; the demo toggle «نمایش بدون تارگت» is not built. Not merged; owner reviews locally.
- Home tier-drop item limited to drops from the top N tiers per channel (`HOME_TIER_DROP_TOP_N`, default 3, read from the active rules): local count 2,473 (was 14,468 for all tiers). New customer-list param `tier_change_from` (removable chip «تنزل از سطوح») makes the Home link return exactly the counted customers. Tests: `test_home_summary` 10, `test_customer_list_redesign` 21, customer vitest 61.

### 2026-11-10 — Products redesign (`feature/products-redesign`, from `production` `79e1cb8`), checkpoints
- 2026-11-11: merged on the owner's go: `feature/products-redesign` (`98028b7`) → `production` (`44fb072`) → `main`. Server: run `update.sh`, then once `docker compose exec backend python manage.py products_daily`; central stock fills through the scheduler.
- Step 0: references saved as `docs/design/products-prototype.html` (sha256 3998463c…) and `docs/design/product-360-prototype.html` (sha256 e6084528…); source of truth for layout and copy, sample data only. Not merged; owner reviews locally.
- Step 1: shared category tree (`apps/products/categories.py`, `GET /api/products/categories/`, `features/categories/CategoryTreeSelect`): paths, short labels for repeated titles, inactive hidden, descendants. No category endpoint in our Elinor client (API unreachable from the dev Mac); `sync_categories` keeps the tree and product links current from product payloads (local: +2 categories, 284 products relinked, 0 products without a category). Customer list filter `category_ids` (with descendants) on `CustomerMetrics.product_ids`; old `categories` titles map to exact categories (same customers); the older free-text `category` param is unchanged.
- Step 2: additive `products.0003` (product_daily_sales, product_metrics, product_central_stock, product_basket_items_daily, product_basket_pairs_daily). `products_daily --if-due` (categories → daily sales → bundles → metrics, full rebuild, 13.8 s locally) and `refresh_central_stock` (≤150 products per run, `main_balance`, central only) run in the scheduler after the tier/metrics pass. Thresholds: `settings.PRODUCTS_RULES`.
- Step 2 data (local): 781k daily rows (150 MB), 1.71M pair rows (189 MB); totals equal semantics exactly. Online `amount` is per unit (old `intelligence.py` summed it without × qty). Internal accounts are ~34% of online item revenue, so they stay in product sales (operators.py rule); `PRODUCTS_EXCLUDE_INTERNAL_SALES=true` drops them. Owner confirmed keeping them (2026-11-10).
- Step 3: Products page rebuilt (`pages/ProductsPage.tsx`, `features/products/`): URL state, report bar with `JalaliRangePopover`, the category tree and filters, four cards, branch strip, top-10/full sorted paged table with column help and CSV export, bundles. APIs `GET /api/products/summary|table|pairs/` (`apps/products/report.py`) read only the summary tables: 5–140 ms locally, pairs 12 months 358 ms.
- Local data gap (not code): only 14 of 851 online orders since 2026-10-12 have item details locally (details need the API), so local online product sales are incomplete from 2026-09.
- Step 4: Product 360 `/products/:id` (`pages/Product360Page.tsx`, `GET /api/products/<id>/`, `apps/products/product360.py`): header, KPIs, rule-based suggestions (charge need = 28-day speed × lead time − central stock with top variant needs; best branch by branch index; bundle; discount; prospects), tabs sales/size, branches, co-purchase, buyers. 51–221 ms locally.
- Call lists: `POST /api/products/<id>/call-list/` (call managers) uses the call center's `new_list`/`start_fill` + draft `CallProgram` and the page lands on the program's form step. Buyers = filter list `{products: id}`; prospects (category bought in 90 days, never this product, internal accounts out) = fixed list.
- Step 5 cleanup: removed `apps/products/intelligence.py` (Python-loop reports, fixed-threshold statuses, dead-stock alert, hard-coded «پوشاک زنانه»), endpoints `GET /api/products/`, `/products/bundles/`, `/products/size-color/`, `/products/<id>/360/` (only the old page and `tests/test_product_intelligence.py` used them; both removed), old product types and service calls. The old page's fake sell-through, «فعال گردید» alerts, bundling-activation button and top-20% card went with the rewrite.
- Steps 6–8: API timings (local, median of 3): Products page ≤140 ms with filters, Product 360 35–135 ms, pairs ≤348 ms (12 months); every page query is index-backed on the summary tables. Docs: `docs/business-rules/products.md`, decision 0008, MODULE_REGISTRY §5, FEATURE_MATRIX, SYSTEM_OVERVIEW. Next: owner review locally; on the server run `products_daily` once and let `refresh_central_stock` fill (≈150 products per loop).

### 2026-11-09 — Elinor Pulse first deploy preparation (`feature/elinor-pulse`), committed `369c8f0`, merged in `79e1cb8`
- Runbook (Persian) `docs/runbooks/pulse-first-deploy.md`: backup with `pg_dump -Fc`, update with Pulse off, enable, full sync, covers, users, rollback. Owner runs every server step.
- `pulse-scheduler` reuses the `elinor-iq-backend` image; scheduler entrypoints no longer crash when `pip install` fails. `/admin/` creates users with a password and role; `create_user` command (password by prompt). Flag-off suites unchanged; new tests `test_accounts_users.py` (4 passed).
- Local: 308 posts and covers; export `backups/pulse-covers-2026-11-09.tar.gz` (308 files, 135 MB). The 11-06 tarball is no longer in `backups/` (not removed by the engineer); the new one is a superset.

### 2026-11-06 — Elinor Pulse Phase 2.2: media served, small covers (`feature/elinor-pulse`), committed `320c977`, pushed
- Fixed: `backend` mounts `pulse_media:/pulse-media:ro` (covers were invisible to the API). Covers moved into the volume with `pulse_import_covers` (101 ok); duplicate `backups/pulse-media` removed; tarball kept.
- 600 px list copies (`Pillow==11.0.0`, `pulse.0004`): 101 made, avg 55 KB vs 568 KB originals. Lists use `/sm/`, the post sheet the original. Tests: Pulse 52 passed; Vitest 98 passed. Server steps: architecture §16.

### 2026-11-06 — Elinor Pulse covers through the Cloudflare relay (`feature/elinor-pulse`), committed `593a445`, pushed
- Covers only from Instagram's CDN via `PULSE_COVER_RELAY_URL` / `_TOKEN` (token only in a header); Zernio-hosted cover URLs are never downloaded; expired Meta links become `expired` (fallback image). Removed `PULSE_MEDIA_PROXY` and `pulse_refresh_covers`. New: `pulse_fetch_covers`, `pulse_export_covers`, `pulse_import_covers`; status shows ok / pending / failed / expired / skipped and relay errors.
- Real local run: all 101 covers downloaded (65 MB on disk) in one `pulse_sync --full`; export `backups/pulse-covers-2026-11-06.tar.gz` (55 MB, 101 files). Server steps: architecture §15. Tests: Pulse 48 passed; Vitest 98 passed.

### 2026-11-06 — Elinor Pulse Phase 2.1 corrections (`feature/elinor-pulse`), committed `1f671e9`, pushed
- No score for fresh posts in generated text; star = most viewed with raw numbers; weakest and repeat_winner use non-fresh posts of the last 3 days (no repeat within 2 days, `pulse.0003`); same-age day comparison; «ارسال» for shares; clean post names; growth note with the first snapshot date.
- `pulse_sync --full` ran on real data: 101 posts, 21 CSV-only posts became Zernio posts, missing post `DfaQS0sGz4j` (2026-11-06 22:00) imported. `pulse_refresh_covers` added; 101 covers waiting until the Meta links expire around 2026-11-11. Tests: Pulse 44 passed; Vitest 98 passed.

### 2026-11-06 — Elinor Pulse Phase 2 (`feature/elinor-pulse`), committed `e161e14`, pushed
- Gate passed: real `pulse_sync` (79 posts updated, 2 requests) and `pulse_snapshot` (74 posts, date 11-05) locally; 100 posts = 79 Zernio + 21 CSV-only.
- Built: role `content` (`accounts.0004`, choices only), read-only `/api/pulse/` + task toggle, `me.features.pulse`, `/pulse` UI with 4 inner tabs and post/product sheets, rule-based brief and 3 tasks (`pulse_daily_brief`), post-timeline backfill (`pulse_backfill_snapshots`), `pulse.0002`. Tests: Pulse backend 37 passed; frontend 98 passed (full suite). Details and real-data findings: architecture §13.
- Open (needs owner decision): brief sentence 1 compares fresh posts with full days; "weakest non-fresh post of yesterday" never exists; Zernio history starts 11-06, so backfill cannot fill older days.

### 2026-11-06 — Elinor Pulse Phase 0 + Phase 1 (`feature/elinor-pulse`, from `main` `d6e3ba9`), uncommitted
- Architecture proposal `docs/elinor-pulse-architecture.md`: app `apps/pulse`, `ig_` tables, Zernio REST (`https://zernio.com/api`, verified with read-only calls), separate `pulse-scheduler`, `pulse_media` volume, no new dependencies. Parser probe on `posts_100.csv` matches 88 / 137 / 69.
- Server checks: Zernio and `api.elinorboutique.com` reachable, Instagram CDN blocked; owner chose cover option C (wait for Zernio's copy, or `PULSE_MEDIA_PROXY`).
- Phase 1 implemented, uncommitted: `apps/pulse` (8 `ig_` tables, migration `pulse.0001`), 4 `pulse_*` commands, `pulse-scheduler` service + `pulse_media` volume, `tests/test_pulse.py` (16 passed). Local: CSV 100 posts / 88 with codes; 132 of 137 codes matched (unmatched 1042, 1143, 5205, 7685, 9233). First real `pulse_sync` (local, 2026-11-06): 79 posts of the last 30 days updated from Zernio in 3.5 s with 2 requests; codes unchanged (88 / 137); followers 899,508; 79 covers waiting (Meta CDN, no proxy). The 21 older CSV posts (09-29 to 10-05) are outside the 30-day window and keep their CSV numbers.

### 2026-11-04 — Customer 360 redesign (`feature/customer-360-redesign`, from `production`), checkpoints
- Backend: `profile360.py` (value cards with tier-average comparison, purchase rhythm, taste, call header, timeline), `customers/<id>/timeline/`, call cards with stats/tags/purchase/attempt/follow-up, sales-agent redaction (email, national code, full address). Detail for the largest local customer (147 invoices): 474 ms cold, 301 ms warm; customers with 283 and 368 invoices: 175 and 138 ms cold.
- Reference saved as `docs/design/customer-360-prototype.html`. Frontend rebuilt to it (header, cards, taste, lazy tabs: timeline, invoices, product cards, call cards, profile); invoice rows add `payment` and `amount`. Re-timed after that: 356 ms cold / 223 ms warm, timeline 22 ms. Rules: `docs/business-rules/customer-360.md`.
- Not merged; waiting for the owner's local review.

### 2026-11-03 — Customer filter v2 (`feature/customer-filter-v2`, from `production`)
- Panel opens under its button (600 px), bottom sheet on phones; compact dropdowns with ✕ clear, search over 8 items, counts. «استان» + dependent «شهر» by id (old `cities` names still work), «تاریخ عضویت», «تغییر سطح اخیر», «خرید کالای مشخص»; ماه تولد and جنسیت are built but hidden (fill < 5%).
- `CustomerMetrics` gains `province_ids, city_ids, product_ids, birth_month` (`customers.0013`); refresh stays ~9 s. Synced birth dates are Jalali stored as dates. Owner approved; merged into `production`, then `main`. Reaches the server on the next `update.sh`; the daily refresh fills the new metric columns (until then the new filters match nobody).

### 2026-11-03 — Customer filter cleanup (`feature/customer-filter-cleanup`, from `production`)
- One «تاریخ خرید» field (rows: آخرین/اولین خرید + از/تا, at most one row per type); day presets removed from the panel. Old `last_days`/`first_days` and the «غیرفعال ۹۰ روز» preset still work as removable chips. No API change: `last_after/before`, `first_after/before` already existed.
- Every option list is now the shared `MultiSelect` dropdown (search for city, category, size); panel is two columns on desktop. Owner approved; merged into `production`, then `main`. Frontend only; reaches the server on the next `update.sh`.

### 2026-11-02 — Customers list redesign (`feature/customer-list-redesign`, from `production`), checkpoints
- Step 1: `CustomerMetrics` (`customers.0010`), `metrics.py` one-statement refresh after the daily tier pass, `refresh_customer_metrics` (first fill runs itself from the scheduler). Local: 273,705 rows, 30 MB, first fill 9 s, no-change run 4.2 s. Next: list API.
- Step 2: list API on metrics (`dir`, new filters, comma lists, `ids`), `list-summary/`, `list-options/`. Without `dir` the old filters and sorts behave as before. Next: saved views, then UI.
- Step 3: `CustomerListView` (`customers.0011`), list/create/delete per user. Next: UI.
- Step 4: new `CustomerListPanel` and `customerListUrl.ts` (filters, sort, page in the URL); old drawer and `customerListFilters.ts` removed. Not yet checked in the browser. Next: performance on real data.
- Step 5: on real local data the sales-table filters missed the target (city 2.1 s, category 4.7 s), so `CustomerMetrics` gained `lines, payments, has_discount, sizes, categories, cities` (`customers.0012`) and the UI uses new params `branches, payments, discount, sizes, categories, cities`. Old names keep their old path. All list cases now < 300 ms, summary cold < 150 ms; no new index was needed. Next: browser check, docs.
- Step 6-7: tests, docs, browser check on a scratch DB (dropped). Owner approved.
- Released: merged into `production`, then `main`. Reaches the server on the next `update.sh`; the scheduler fills metrics by itself on first start. Amounts show «—» until then.

### 2026-11-02 — Call Center (`feature/call-center`, from `production`), checkpoints
- Review fix 1: «ذخیره و ساخت برنامه تماس» (list + draft program in one transaction), section/program/tab in the URL, step strip. Next: list edits; dnc; nightly timing; label; browser checks.
- Review fix 2: PATCH/DELETE `lists/<id>/`, rename and delete in the list row, «ویرایش فیلترها» on the customers page (`?edit_list=`). Fixed list used by a non-draft program refuses filter edits. Next: dnc safety.
- Review fix 3: dnc outcomes confirm before saving; managers clear dnc on Customer 360 with reason and audit fields (`calls.0004`). Cancelled tasks stay cancelled; dynamic programs pick the customer up on the next daily run, fixed lists do not. Next: nightly job timing on real data.
- Review fix 4: `attribute_purchases` on local real rows (272,209 online, 175,237 POS) with 50,000 synthetic logs in a rolled-back transaction: 1.6-1.7 s, so no narrowing needed. `attribution_sql()` split out for EXPLAIN.
- Review fix 5: UI label «کارمند فروش»; stored value stays `sales_agent`. Next: browser checks, docs, report.
- Review fixes 6-8: tests, docs, full browser run on a scratch DB (dropped). Browser run found and fixed: new program opened «پیدا نشد» before the list refreshed; edit banner moved to the top; preview refreshes after activation. Owner approved.
- Released: merged into `production`, then into `main`. The server gets it on the next `update.sh` (migrations and the scheduler's `calls_daily` come with the rebuilt image). Create agents in Settings.
- Checkpoint 1: `apps/calls` models + migrations (`calls.0001`, `0002_seed_tags`, `accounts.0003`), role `sales_agent`, `SalesAgentScopeMiddleware`. Next: lists and tasks. No API yet.
- Checkpoint 2: lists (filters/manual/excel), programs, forms (draft/publish), settings, tags, activation in background (`lists.py`, `tasks.py`, `forms.py`, `views.py`); `test_call_center.py` 8 passed. Next: saving logs. Daily dynamic-list job not yet.
- Checkpoint 3: saving logs (`logs.py`: retry/unreachable, dnc, no-call, followup, escalation, facts, 24h edit), agent list API (`agent.py`), customer calls endpoint; 18 tests passed. Next: agent UI; then builder, reports + nightly job, performance.
- Checkpoint 4: agent UI (`/calls` lazy route, `AgentPanel`, form renderer, 360 «تماس‌ها» tab + badges, sidebar/role redirect, Settings can create `sales_agent`). Manager sections are empty until the next steps. Next: form builder + programs UI.
- Checkpoint 5: form builder (autosave draft, publish, copy), programs + audience UI, settings/tags UI, «ساخت لیست تماس» on the customers page. Next: nightly job + reports.
- Checkpoint 6: nightly `calls_daily` (attribution, tag resolve, dynamic lists; hooked into `scheduler-entrypoint.sh`), reports API + UI (`reports.py`, `ReportsPanel`). Next: performance (load seed, EXPLAIN, timings), docs, screenshots.
- Checkpoint 7: `call_center_load` (dev-only, refuses a DB without "load" in its name), reports split into small GROUP BYs. All targets met on 300k logs / 1M facts / 505k tasks. Next: docs, screenshots, final report.
- Checkpoint 8 (feature complete, awaiting owner review): docs, screenshots done on a scratch DB (dropped afterwards), agent-only sidebar fixes. Not done: nothing merged; on deploy run nothing extra (migrations + scheduler pick it up). Create agents in Settings. Local dev DB has `calls` migrations applied, no call data.

### 2026-10-28 — Customers overview, prototype v3 (`feature/customers-overview`, uncommitted)

- Reference copied to `docs/design/customers-overview-v3.html` (sample numbers).
- Backend: `apps/customers/overview.py` + `GET /api/customers/overview/?period=&compare=` (`IsAuthenticated`, like
  `reports`). One SQL query: events from `semantics.py` querysets (compiled with `sql_with_params`), per-lens firsts,
  per-(window, customer) aggregation, `width_bucket` for the 12 sparkline buckets, daily first-purchase histogram;
  JIT off for that statement. Tier counts/net deltas from `Customer` + `CustomerTierHistory`. 15-minute cache.
- Deviation from the spec: no `lens`/`focus` query params. The response holds all 8 lenses (sparklines included), so
  lens and card focus switch on the client without a request; cache key = (period, compare, today).
- Frontend: `CustomerOverview.tsx`, `overviewDisplay.ts`; `CustomerListPanel` lost the old title and 4 hard-coded
  KPI cards, «خروجی اکسل» moved into the filter row, «به‌روزرسانی سطوح» + «ویرایش قوانین» into the tier panel (super
  admins only; the refresh button was visible to every role before). `?tier=CODE` filters the list. New tokens
  `--ch-shopino`, `--ch-snappay`, `--ch-digipay` (dark + light).
- Local timings (cold, 2026-10-28): 30 ≈ 2.1 s, month ≈ 2.0 s, 90/365 ≈ 2.7 s; cached ≈ instant. Target 2 s missed
  for 90/365.
- Gap: total customers 199,732 vs `purchasing_customers` 204,266 (local data; not investigated).
- Tests: `test_customer_overview.py` + `test_customers.py`, `test_operator_accounts.py`, `test_customer_tier_rules.py`,
  `test_tier_channels.py` → 74 passed; `tsc -b` OK; Vitest `src/features/customers` 31 passed.

### 2026-10-27 — Revert RFM/Club on `main`, keep internal accounts (decision 0005)
- Archived old `main` (`4a69c5d`) as `archive/rfm-club-2026-10-27` (pushed).
- Local DB (owner-approved): `migrate customers 0006_tier_rule_sets` (unapplied 0009, 0008, `0007_customer_rfm`,
  `0007_tier_channels`; `migrate customers 0007_tier_channels` planned nothing because `0007_customer_rfm` is its
  sibling). Then applied `0007_tier_channels`, `0008_internalaccount`, `0009_seed_internal_accounts`;
  `clear_operator_tiers()` cleared 14 stale tiers of the internal accounts.
- Code: `backend` and `frontend` from `origin/production`, plus internal accounts only (`InternalAccount`, exclusion by
  id in `operators.py`/`tiers.py`/list ranking, API, Customer 360 menu + confirmed banner). Removed `rfm.py`,
  `ClubPage`, `RfmReportPanel`, `rfmDisplay`, `backfill_rfm_snapshots`, RFM list filters, suspected-signals banner.
- Checks: `makemigrations --check` no changes; 15 internal accounts (6 staff, 9 desk), 0 with a tier.
- Tests: `test_internal_accounts.py`, `test_internal_accounts_seed.py`, `test_operator_accounts.py`,
  `test_customer_tier_rules.py`, `test_tier_channels.py`, `test_customers.py`, `test_customer_360.py`: 71 passed.
  Frontend: `tsc -b` OK; Vitest `src/features/customers` 26/26.

### 2026-10-27 — «ساخت پیش‌نویس اینترنتی / حضوری» button (`fix/channel-draft-button`, from `production`)
- Server state (owner, read-only): migration 0007 applied; v1 archived, **v2 active (general), v3 draft (general)**.
  The migration skipped its draft because v3 existed, so the modal had no way to reach channel mode.
- Added `build_channel_rules_from()` (tier_rules.py; migration file untouched), `create_channel_draft()` and
  `POST /api/customers/tier-rules/channel-draft/` (super admin; 400 channel active, 409 draft exists without `replace_draft`,
  otherwise old draft archived + channel draft from the active version). Modal banner with confirm over a general draft.
- Tests: `test_tier_channels.py`, `test_customer_tier_rules.py`, `test_customer_tiers.py`, `test_operator_accounts.py`,
  `test_customer_list.py`, `test_customer_360.py`, `test_customers.py`: 112 passed. Frontend: `tsc -b` OK, Vitest 46/46, build OK.
- Released: merged into `production` as `3f5de33` (pushed; 112 passed, `tsc -b` OK, Vitest 46/46, build OK) and then into `main`.
- Next (owner): run `update.sh` → open the modal, press the banner button (confirm archiving v3), preview, activate.

### 2026-10-27 — Channel tiers released to `production` and merged into `main`
- `production`: `git merge --no-ff feature/tier-channels` → `1400d6b`, pushed. Targeted tests on `production`:
  110 passed; frontend `tsc -b` OK, Vitest 43/43, build OK.
- `main`: merged `production`. Resolutions: internal accounts stay excluded by customer id (main) and
  `clear_operator_tiers` also clears `tier_channel`; `/api/customers/tiers/` returns channel groups and each tier keeps
  its `customers` count; list rows / 360 carry `tier_channel` next to RFM and internal-account fields; the list keeps
  main's RFM column (no tier filter grid); the club page («باشگاه مشتریان») groups tier population by channel.
  Merge migration `0010_merge_tier_channels` (0007_tier_channels + 0009_seed_confirmed_internal_accounts);
  `makemigrations --check`: no changes. `test_tier_channels.py` desk setup now creates an `InternalAccount` row.
- Tests on `main` (`test_tier_channels`, `test_customer_tier_rules`, `test_customer_tiers`, `test_operator_accounts`,
  `test_customer_list`, `test_customer_360`, `test_customers`, `test_customer_rfm`, `test_internal_accounts`,
  `test_internal_accounts_seed`): 183 passed. Frontend: `tsc -b` OK, Vitest 48/48, build OK. Full suite not run.
- Local DB `elinor_iq` not migrated (needs owner approval).


### 2026-10-26 — Channel-based tiers (`feature/tier-channels`, from `production`)
- Branches: `production` = what the server runs (`f308fec` + deploy change `b69af90`); `update.sh` deploys only
  `production`. `main` = development (RFM, internal accounts). Features that ship alone branch from `production`.
- Two tier lists «اینترنتی» / «حضوری» per version; channel = majority of invoices (tie → in-store); conditions use
  all-channel facts. Migration `0007_tier_channels` adds `Customer.tier_channel`, history channel fields, and a
  **draft** channel version (not activated). Modal tabs, preview per channel with «توزیع مشتریان بین کانال‌ها»,
  grouped `/api/customers/tiers/`, `tier_channel` list filter, badges «… · حضوری».
- Production steps (owner): run `update.sh` → migration creates the draft → preview and activate it in the tier
  rules modal → the background refresh writes channels and history.
- Release path: merge into `production` (owner approval) → owner runs `update.sh` → merge `production` into `main`
  with a Django merge migration for the two 0007 leaves.
- Local check on a temporary copy of the dev database (`elinor_iq_channels`, dropped afterwards; `elinor_iq` untouched):
  purchasing customers by channel online 125,659 / in-store 73,621. Draft tiers: online ONLINE_BRONZE_3 98,655,
  ONLINE_BRONZE_2 15,631, ONLINE_SILVER 5,123, ONLINE_GOLD_2 2,274, ONLINE_DIAMOND 2,013, ONLINE_GOLD_1 1,137,
  ONLINE_VIP 442, ONLINE_BRONZE_1 384; in-store BRONZE_3 44,565, BRONZE_2 13,187, SILVER 5,500, GOLD_2 3,925,
  DIAMOND 3,781, GOLD_1 1,359, VIP 883, BRONZE_1 421. **Level changes: 0**; prefix/channel mismatches: 0.
  About 8,715 customers move from campaign codes (VIP, DIAMOND, GOLD_1, SILVER) to ONLINE_ codes on activation.
- Tests: `test_tier_channels.py`, `test_customer_tier_rules.py`, `test_customer_tiers.py`, `test_operator_accounts.py`,
  `test_customer_list.py`, `test_customer_360.py`, `test_customers.py`: 110 passed. Frontend: `tsc -b` OK, Vitest 43/43, build OK.

### 2026-10-25 — Committed and pushed Stage 1 and internal accounts
- Owner approved after local review. `SUSPECTED_MIN_SCORE` raised from 2 to 3 (`test_internal_accounts.py` +
  `test_internal_accounts_seed.py`: 10 passed). Local suspected accounts at ≥ 3: 10 (score 3: 9, score ≥ 4: 1).
- Commits: `a8198d2` (Stage 1, verified alone: 163 backend tests passed, `tsc -b` OK, Vitest 44/44, build OK),
  `a76cdd8` (internal accounts, 0008, 0009), `accb9d8` (prototypes removed). Pushed; ahead/behind 0/0.
- `graphify update .` run: graph built from `accb9d8`.


### 2026-10-25 — Confirmed internal accounts registered (uncommitted)
- Migration 0009 seeds the 15 owner-confirmed accounts (6 staff, 9 desk; the desk row from 0008 kept as is).
  Movement reads exclude active internal accounts; snapshot history is kept. `refresh_customer_tiers --force` now also refreshes RFM.
- Local before → after: active internal accounts 1 → 15; RFM purchasing 199,280 → 199,266; tiered customers
  199,280 → 199,266 (VIP 1,402 → 1,397, DIAMOND 5,807 → 5,805, GOLD_1 2,463 → 2,460, BRONZE_3 142,855 → 142,851, others unchanged);
  segments champions 4,129 → 4,122, loyal 7,555 → 7,553, cant_lose 3,950 → 3,945, others unchanged; suspected 213 → 200.
  Sales for 2025-09-23..2025-10-23 unchanged (online 5,018 orders / 6,761,406,550; POS 13,138 sales; purchase_count 18,156);
  buyer count 12,727 → 12,717.
- Tests: `test_internal_accounts_seed.py`, `test_internal_accounts.py`, `test_operator_accounts.py`, `test_customer_tiers.py`,
  `test_customer_rfm.py`: 121 passed. Full backend suite not run (owner rule).


### 2026-10-25 — RFM Stage 1, club menu and internal accounts (uncommitted)
- RFM Stage 1: `rfm.py` (facts from the tier CTE with as_of and 12-month columns, fixed thresholds, 8 segments),
  `customer_rfm` + `customer_rfm_snapshots` (migration 0007), daily refresh after tiers, monthly Jalali snapshots,
  `backfill_rfm_snapshots`, `GET /api/customers/rfm/summary/`, list/export filters and `sort=rfm`, Customer 360 RFM block;
  frontend «گزارش RFM» tab, «لیست مشتریان» rework, `/club` page (tiers + campaigns), RFM card in 360.
- Step-0 distribution (local data, purchasing non-internal customers = 199,280; registered without purchase = 74,022):
  R5..R1 = 2,121 / 23,035 / 30,990 / 49,658 / 93,476; F5..F1 = 10,263 / 11,364 / 13,725 / 32,252 / 131,676;
  M5..M1 = 1,870 / 6,069 / 16,524 / 40,449 / 134,368. R×F rows (F5..F1): R5 507/266/221/318/809, R4 3,356/2,526/2,307/4,000/10,846,
  R3 2,450/2,579/2,816/5,733/17,412, R2 1,671/2,638/3,462/8,421/33,466, R1 2,279/3,355/4,919/13,780/69,143.
- Payment filter «سایر» = purchasers who never paid with SnappPay or DigiPay (owner decision).
- Internal accounts: `InternalAccount` (migration 0008 moved the desk mobile), `operators.py` reads the table and
  excludes by customer id, signals scored in the RFM refresh, management API, 360 banners/menu/dialog, list filter.
  Local suspected counts: score 2 = 194, 3 = 13, 4 = 6 (213 total); score 1 = 1,854. Fired signals among suspected:
  high_frequency 195, same_day_burst 202, many_cities 34, many_receivers 20, many_branches 0. p99.5 of 12-month purchases = 9.
- Tests (targeted: `test_customer*.py`, `test_customers.py`, `test_operator_accounts.py`, `test_internal_accounts.py`, `test_sales_*.py`, `test_api.py`): 199 passed, 5 failed, 1 error in 9m47s. Failures: the 4 pre-existing export failures + 1 error and the pre-existing campaign failure, plus `test_api.py::test_customer_list_is_paginated` (old `"rfm" not in` 360 assertion) which was then updated: `test_api.py` 2 passed. Frontend: `tsc -b` OK, Vitest 45/45, `npm run build` OK.
  **Full backend suite not run (cancelled by owner); targeted suites only.**
- Older tests that asserted "no RFM in 360" and that created the desk account by mobile were updated (decisions 0003, 0004).


### 2026-10-24 — Tier rules: Phase 1, Amendment A and Correction
- Phase 1: versioned tier thresholds, preview with samples, background activation in one transaction, advisory-locked writers, `customer_tier_history`. 79 backend tests passed; Vitest 34/34; build OK. Owner applied 0006 to the local DB; live counts under version 1 matched stored tiers exactly (199,280 tiered customers, 199,280 baseline rows).
- Amendment A + Correction: ordered/custom tiers (`{"tiers": [...]}`), server-issued `CUSTOM_<n>` codes, gte/lte for count and amount, days upper-bound only, titles from versions with history snapshots, `GET /api/customers/tiers/`, preview warnings (unmatched, held, campaign, empty), modal on the Customers page, dynamic tier options/badges. Migration 0006 rewritten in place (only local + test DBs had it).
- Tests: `test_customer_tier_rules.py` + `test_customer_tiers.py` + `test_operator_accounts.py` + `test_customer_list.py` + `test_customer_360.py`: 90 passed (re-run before commit). Frontend: `tsc -b` OK, Vitest 38/38, `npm run build` OK. Full backend suite: not completed.
- Local DB: rewritten 0006 rolled back and re-applied with approval; parity with stored tiers verified. Owner checked the modal and list locally: no bugs. Committed and pushed on owner request.
- Baseline before this work (customer suites): 56 passed, 4 failed, 1 error (export and campaigns, see §3).


### 2026-10-24 — Orientation and handoff created
- Read `CLAUDE.md`, `docs/00-HOME.md`, MODULE_REGISTRY `## 3.`, FEATURE_MATRIX (RFM/360 rows), `elinor-context` skill.
- Verified Graphify MCP access; graph matches HEAD.
- Created this file; added shared-workspace rules and verified git/backup state. Linked from `docs/00-HOME.md`. Committed docs and CLAUDE.md collaboration rules; removed the embedded token from the remote URL; pushed `main` to `origin` (`793edcd..494e3f4`). No code, migrations or tests touched or run.
