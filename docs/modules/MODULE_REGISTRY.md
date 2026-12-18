# ELINOR IQ — Module Registry

**Document status:** Verified against source code and application architecture.  
**Location:** `docs/modules/MODULE_REGISTRY.md`  
**Last updated:** 2026-10-22  

This registry catalogs the core architectural modules of ELINOR IQ. Each entry documents the module's responsibilities, primary source code paths, database models, services, APIs, frontend touchpoints, inter-module dependencies, and traceability status.

---

## Navigation & Cross-References

- [[architecture/SYSTEM_OVERVIEW|System Architecture Overview]]
- [[implementation-status/FEATURE_MATRIX|Feature Verification Matrix]]
- [[CORE_HISTORICAL_IMPORT|Core Historical Import Documentation]]
- [[SOURCE_DATABASE_DISCOVERY|Source Database Discovery Findings]]
- [[SMART_DIRECT_INSTAGRAM|Smart Direct Instagram Integration Guide]] (historical; module retired in commit 3bc0a48)
- [[elinor-pulse-architecture|Elinor Pulse architecture]] (Instagram dashboard, `apps.pulse`)

---

## 1. Accounts & Authentication Module (`apps.accounts`)

- **Responsibility:** Manages user identity, session lifecycle, role-based authorization, and user administration.
- **Traceability Status:** **Verified Implementation** (Confidence: HIGH).
- **Key Source File Paths:**
  - `backend/apps/accounts/models.py`
  - `backend/apps/accounts/views.py`
  - `backend/apps/accounts/permissions.py`
  - `backend/apps/accounts/urls.py`
- **Primary Database Models:**
  - `User` (`users` table): Extends `AbstractUser`, defines custom roles: `ROLE_SUPER_ADMIN` (`super_admin`), `ROLE_ADMIN` (`admin`), `ROLE_MANAGER` (`manager`), `ROLE_ANALYST` (`analyst`), `ROLE_STAFF` (`staff`), `ROLE_SALES_AGENT` (`sales_agent`, Call Center only), `ROLE_CONTENT` (`content`, Elinor Pulse only; `accounts.0004`, choices only). `middleware.py` (`SalesAgentScopeMiddleware`) enforces both scopes for every API.
- **Important Services & APIs:**
  - `POST /api/auth/login/` (`login_view`): Authenticates credentials, establishes Django session.
  - `POST /api/auth/logout/` (`logout_view`): Flushes session.
  - `GET /api/auth/me/` (`me`): Returns authenticated user profile, role, and permissions; `features.pulse` is true when `PULSE_ENABLED` and the role is in `apps.pulse.permissions.PULSE_ROLES`.
  - `GET /api/auth/csrf/` (`csrf`): Generates CSRF cookie token for frontend bootstrapping.
  - `IsSuperAdmin`, `is_super_admin`: Permission class restricting privileged administrative endpoints.
  - `/admin/` users (`admin.py`): Django `UserAdmin` forms with role and password (set twice, change link). `manage.py create_user --username NAME [--role ROLE]` (default `content`) asks for the password interactively. Tests: `tests/test_accounts_users.py`.
- **Frontend Entrypoints & Components:**
  - Page: `frontend/src/pages/LoginPage.tsx`
  - Service: `frontend/src/services/auth.ts` (`authService.login`, `authService.logout`, `authService.me`, `authService.csrf`)
  - Hook / Context: `frontend/src/hooks/useAuth.ts` (`AuthContext`, `useAuth`)
- **Dependencies on Other Modules:** None (foundation module).
- **Existing Technical Documentation:** [[architecture/SYSTEM_OVERVIEW#3-backend--frontend-boundaries--api-contracts]]

---

## 2. Core Infrastructure & Home Page (`apps.core`)

- **Responsibility:** Health checks, JSON error handling, data coverage notices, and the Home page: sales, invoices, basket and
  buyers per period, today so far, branches, trend, sales target progress and «نیاز به توجه». Rules:
  `docs/business-rules/home-and-targets.md`; decision `docs/decisions/0009-home-and-sales-targets.md`.
- **Traceability Status:** **Verified Implementation** on `feature/home-redesign` (not merged).
- **Key Source File Paths:**
  - `backend/apps/core/home.py` (windows, figures, attention), `home_cache.py` (60 s cache), `views.py`, `urls.py`
  - `backend/apps/core/timing.py` (`SLOW_API` log for API requests ≥ `SLOW_REQUEST_MS`, default 300)
  - `backend/apps/sales/daily_summary.py` + command `sales_daily_summary [--if-due]` (nightly, closed days × line)
  - `backend/apps/sales/targets.py` (targets, Jalali periods, progress, copy preview); models `SalesTarget`, `SalesTargetChange`
  - `backend/apps/core/health.py`, `exceptions.py`, `coverage.py`, `metrics.py`, `health_urls.py`
- **Primary Database Models:** `sales_targets`, `sales_target_changes` (`sales.0006`), `sales_daily_summary` (`sales.0007`); reads `Order`, `PosSale`, `PosSaleItem`,
  `CustomerMetrics`, `CustomerTierHistory`, `CallTask`, `CallEscalation`, `SyncRun`, `product_status_changes` (`products.0004`).
- **Important Services & APIs:**
  - `GET /api/health/` (`health_check`).
  - `GET /api/home/summary/?period=today|yesterday|7|30|90|custom&from&to&compare=prev|yoy|none&line=ONLINE|SARI|GORGAN|CAPRI`: cards, branch rows, total, trend (cached 60 s) and role-filtered attention items.
  - `GET /api/home/targets/?scope=…&line=…`: target progress, optionally for one branch.
  - `GET /api/home/targets/?scope=month|quarter|year`: target progress for the current Jalali period.
  - `GET|PUT /api/sales/targets/?year=`, `GET /api/sales/targets/copy-preview/?year&growth`: Settings grid (super_admin, admin, manager).
  - `coverage_payload()` (`apps.core.coverage`), `api_exception_handler()` (`apps.core.exceptions`).
  - Removed 2026-11-13: `apps/core/home_metrics.py` and the old home payload (`metric_cards`, `recent_orders`, `needs_attention`).
- **Frontend Entrypoints & Components:**
  - Page: `frontend/src/pages/HomePage.tsx`; Settings section `features/home/TargetsPanel.tsx`
  - `frontend/src/features/home/` (`TargetsSection.tsx`, `types.ts`); service `frontend/src/services/home.ts`
  - Only `components/dashboard/charts.tsx` `RevenueChart` remains (used by Sales).
- **Dependencies on Other Modules:**
  - `apps.sales` (semantics, targets), `apps.customers` (operators, metrics, tier-change filter), `apps.calls`, `apps.products`,
    `apps.integrations.elinor` (`SyncRun`).
- **Existing Technical Documentation:** [[home-and-targets]], [[architecture/SYSTEM_OVERVIEW#22-container-responsibilities--topology]]

---

## 3. Customer Master, RFM Tiers & 360 Profile (`apps.customers`)

- **Responsibility:** Maintains the canonical customer registry, geographic hierarchy (provinces/cities), address records, RFM-based exclusive customer tier classification, marketing campaign targeting, and Customer 360 detail synthesis.
- **Traceability Status:** **Verified Implementation** (Confidence: HIGH).
- **Key Source File Paths:**
  - `backend/apps/customers/models.py`
  - `backend/apps/customers/views.py`
  - `backend/apps/customers/tiers.py`
  - `backend/apps/customers/tier_rules.py`
  - `backend/apps/customers/tier_rule_admin.py`
  - `backend/apps/customers/tier_refresh.py`
  - `backend/apps/customers/list_query.py`
  - `backend/apps/customers/detail.py`
  - `backend/apps/customers/export.py`
  - `backend/apps/customers/operators.py`
  - `backend/apps/customers/urls.py`
- **Primary Database Models:**
  - `Customer` (`customers` table): Shared identity master with `source_id`, `mobile` (indexed), `first_name`, `last_name`, `tier_code`, `order_count`, `first_order_at`, `last_order_at`.
  - `CustomerAddress` (`customer_addresses` table): Physical addresses with province and city linkages.
  - `Province` (`provinces`), `City` (`cities`): Geographic administrative hierarchies.
  - `CustomerLevel` (`customer_levels`), `CustomerRole` (`customer_roles`): Legacy club and role lookups.
  - `TierRuleSet` (`customer_tier_rule_sets`): Versioned, ordered tier list `{"tiers": [...]}` (`draft` / `active` / `archived`; at most one active and one draft). Version 1 = the former hard-coded rules (migration `0006_tier_rule_sets`).
  - `CustomerTierHistory` (`customer_tier_history`): One row per actual `tier_code` change, with reason (`baseline`, `daily`, `manual`, `sync`, `activation`), rule version and title snapshots (`previous_tier_title`, `tier_title`).
  - `InternalAccount` (`customer_internal_accounts`): desk/staff accounts excluded from customer reports (kind, note, is_active, created/updated by). Source of truth for `operators.py` (exclusion by customer id); migration `0008_internalaccount` moved the former hard-coded desk mobile, `0009_seed_internal_accounts` adds the 15 owner-confirmed accounts. Rules: `docs/business-rules/internal-accounts.md`.
- **Important Services & APIs:**
  - `GET /api/customers/` (`customer_list`): Paginated customer list with rich multi-parameter filters (city, province, tier, channel, purchase frequency, registered-only, order behavior).
  - `GET /api/customers/list-summary/`, `list-options/`, `GET|POST list-views/`, `DELETE list-views/<id>/`: redesigned list totals, filter choices, saved views. `CustomerMetrics` (`metrics.py`, `refresh_customer_metrics`) backs list sorts and filters. Rules: `docs/business-rules/customer-list.md`.
  - `GET /api/customers/<source_id>/` (`customer_detail`): Complete Customer 360 record combining online orders and POS sales; adds `value` (cards + tier-average comparison + purchase rhythm), `taste`, `calls_header` (`profile360.py`). Sales agents get email, national code and full addresses removed.
  - `GET /api/customers/<source_id>/timeline/?type=all|invoice|call|tier|discount&page=` (`customer_timeline`): one paginated timeline (20). Rules: `docs/business-rules/customer-360.md`.
  - `GET /api/customers/<source_id>/purchases/` (`customer_purchases`): Chronological purchase history across online and physical stores.
  - `GET /api/customers/<source_id>/products/` (`customer_products`): Customer product purchase history with category and variant attribution.
  - `GET /api/customers/export/` (`customer_export`): Streaming CSV exporter for filtered customer cohorts.
  - `POST /api/customers/refresh-tiers/` (`refresh_tiers`): Triggers full or incremental RFM tier calculation.
  - `tier_code_for()` & `refresh_stored_tiers()` (`apps.customers.tiers`): High-performance Common Table Expression (CTE) scoring customers into exclusive tiers: `VIP`, `DIAMOND`, `GOLD_1`, `GOLD_2`, `SILVER`, `BRONZE_1`, `BRONZE_2`, `BRONZE_3`. Excludes active internal accounts (by customer id). Tiers, order, titles and conditions come from the active `TierRuleSet` (one general list, or one list per channel «اینترنتی»/«حضوری» chosen by the customer's majority channel; `Customer.tier_channel`, migration `0007_tier_channels`) (`tier_rules.tier_case_sql` / `evaluate_tier`); labels via `tiers.tier_title_map()` / `tier_label()`; every write holds a Postgres advisory lock and records `CustomerTierHistory`. `TIER_LABELS` is only the version-1 default.
  - `GET /api/customers/overview/?period=30|month|90|365|custom&compare=prev|yoy|custom|none` (`overview`, any signed-in user, `overview.py`): Customers page overview, 4 metrics × 7 lenses (all/site/Sari/Gorgan/shopino/snappay/digipay), compare deltas (incl. custom or none), 12-point sparklines, tier counts + net deltas, insights. Split `e_inv` / window-bounded `e_win` SQL over `semantics.py` querysets; internal accounts excluded; 15-minute shared PostgreSQL `DatabaseCache` (`django_cache` + indexes in `customers.0015`, warmed via `warm_customers_cache`). Rules: `docs/business-rules/customer-overview-metrics.md`.
  - `GET /api/customers/tiers/` (`customer_tiers`, any signed-in user): enabled tiers of the active version `[{code, title, priority, summary}]` for filters and badges.
  - Internal accounts API (`IsSuperAdmin`, `internal_accounts.py`): `GET|POST /api/customers/internal-accounts/`, `PATCH /api/customers/internal-accounts/<id>/`; changes start the background tier refresh. Customer 360 adds `internal_account` (super admins only); UI: `features/customers/InternalAccountPanel.tsx` (header menu + confirmed-account banner on `Customer360Page.tsx`).
  - Tier rules API (all `IsSuperAdmin`, `tier_rule_admin.py`): `GET /api/customers/tier-rules/`, `PUT|DELETE /api/customers/tier-rules/draft/`, `POST /api/customers/tier-rules/draft/preview/`, `POST /api/customers/tier-rules/draft/activate/` (202 / 409, background job under the `customer_tiers` lock), `POST /api/customers/tier-rules/<version>/restore/`. Rules: `docs/business-rules/customer-tiers.md`.
- **Frontend Entrypoints & Components:**
  - Pages: `frontend/src/pages/CustomersPage.tsx`, `frontend/src/pages/Customer360Page.tsx` (design `docs/design/customer-360-prototype.html`; call cards in `features/calls/CustomerCalls.tsx`)
  - Overview (list tab, above the filter bar): `frontend/src/features/customers/CustomerOverview.tsx` + `overviewDisplay.ts` (formatting, sparkline, collapsed state in `localStorage` per user); tier legend links open the list with `?tier=CODE`; «ویرایش قوانین» / «به‌روزرسانی سطوح» in its tier panel (super admins only). Design: `docs/design/customers-overview-v3.html`.
  - List filters, sort and page live in the URL: `features/customers/customerListUrl.ts`.
  - Panels: `frontend/src/features/customers/CustomerListPanel.tsx`, `frontend/src/features/customers/CustomerReportsPanel.tsx`
  - Tier rules editor: `frontend/src/features/customers/TierRulesModal.tsx` (+ `tierRules.ts` validation/summary/reorder), opened from `pages/CustomersPage.tsx` («قوانین سطح‌بندی», `?tierRules=1`) for super admins only
  - Dynamic tiers: `frontend/src/hooks/useTiers.ts` (shared fetch of `/api/customers/tiers/`), `features/customers/tierDisplay.tsx` (`TierBadge`, per-code style)
  - Services: `frontend/src/services/customers.ts`
- **Dependencies on Other Modules:**
  - `apps.sales` (queries `Order`, `OrderItem`, `PosSale`, `PosSaleItem` for tiering and purchase histories).
  - `apps.products` (resolves product titles and variant names for 360 view).
- **Existing Technical Documentation:** [[CORE_HISTORICAL_IMPORT#reconciliation-source-tuple-count-vs-v2]], [[SOURCE_DATABASE_DISCOVERY#2-customer-master]]

---

## 4. Sales Semantics, Multi-Channel Transactions & KPI Engine (`apps.sales`)

- **Responsibility:** Enforces the canonical business definitions for sales transactions, isolates online versus physical sales lines, aggregates multi-channel sales KPIs, and manages payment gateway verification.
- **Traceability Status:** **Verified Implementation** (Confidence: HIGH).
- **Key Source File Paths:**
  - `backend/apps/sales/models.py`
  - `backend/apps/sales/semantics.py`
  - `backend/apps/sales/services.py`
  - `backend/apps/sales/kpis.py`
  - `backend/apps/sales/analysis.py`
  - `backend/apps/sales/invoices.py`
  - `backend/apps/sales/views.py`
  - `backend/apps/sales/urls.py`
- **Primary Database Models:**
  - `Order` (`orders` table): Online checkout transactions (website & Shopino). Fields: `source_id`, `customer`, `status`, `total_amount`, `shipping_amount`, `discount_amount`, `is_shopino`, `created_at`.
  - `OrderItem` (`order_items` table): Online purchase line items.
  - `PosSale` (`pos_sales` table): Physical store tickets. Fields: `source_id`, `customer`, `store_source_id`, `sales_line` (`SARI`, `GORGAN`, `CAPRI`), `type` (`sell`, `refund`, `both`), `cash_amount`, `card_by_card_amount`, `from_wallet_amount`, `digipay_cashier_amount`, `snappay_cashier_amount`, `is_cancelled`, `deleted_at`, plus the invoice cashier `cashier_source_id` / `cashier_name` (Elinor `mini_orders.creatorable_id` → `admins`, migration `sales.0009_pos_cashier`).
  - `PosSaleItem` (`pos_sale_items` table): Physical store line items with `quantity`, `amount`, `discount_amount`, `real_amount`, `type` (`sell`, `refund`).
  - `Store` (`stores` table): Physical warehouse and shop metadata.
  - `OnlineInvoice` (`online_invoices`), `OnlinePayment` (`online_payments`): Online payment gateway attempts and transaction statuses (DigiPay, SnappPay, Saman, etc.).
- **Important Services & APIs:**
  - `GET /api/sales/kpis/` (`overview_kpis`): Channel-aware sales metrics (gross order count, order value, comparative changes, return counts).
  - `GET /api/sales/trend/` (`overview_trend`): Time-series trend aggregations grouped by day, week, or month.
  - `GET /api/sales/filters/` (`filter_options`): Dynamic filter options (branches, statuses, payment methods).
  - `GET /api/sales/orders/` (`order_list`): Paginated order inspection table.
  - `GET /api/sales/products/` (`product_list`): Product sales performance by channel.
  - `GET /api/sales/invoices/` (`invoice_list`, `invoice_access`): «فروش ← فاکتورها» — one page (≤ 50, default 20) of the
    invoice list across every visible branch and the online channel. The two sources are shaped into the same columns and
    combined with a UNION, so a page costs one indexed slice plus one `count()`; cashier options are cached 10 minutes.
    Query: `branch` (`all` | a visible sales line | `ONLINE`), `from`, `to` (default last 7 days), `cashier`, `type`
    (POS `sell`/`refund`/`both`), `q` (invoice number, POS tracking code or online receiver), `page`, `per_page`.
    A row carries `channel`, `line`, `kind`, `state`/`state_tone`, `items`, `amount` with `amount_note` («پرداختی» for
    POS = sum of tender columns, «مبلغ سفارش» for online = `Order.total_amount`) and the cashier or receiver. Amounts are
    never added across channels and the payload has no combined money total.
  - `qualifying_online_orders()`, `online_order_value_orders()`, `qualifying_pos_sales()` (`apps.sales.semantics`): Central authority preventing invalid mixing of online revenues with physical store tickets.
  - Hidden sales lines (`HIDDEN_SALES_LINES`, default `CAPRI`; decision 0010, [[hidden-sales-lines]]): reports use `visible_sales_lines()`, `visible_pos_sales()`, `visible_pos_items()`, `exclude_hidden_lines()`; the `qualifying_*` helpers stay all-line for tiers, `CustomerMetrics` and campaigns. `/api/auth/me/` returns `visible_sales_lines`; frontend helper `frontend/src/lib/salesLines.ts`. Test: `tests/test_hidden_sales_lines.py`.
- **Frontend Entrypoints & Components:**
  - Page: `frontend/src/pages/SalesPage.tsx`
  - «فروش ← فاکتورها»: `/invoices` (`frontend/src/pages/InvoicesPage.tsx`, 20 rows per request, Jalali range + branch +
    cashier + type + search and a pager; table on desktop, cards on mobile), `frontend/src/features/sales/SalesSubNav.tsx`
    (mobile switch, desktop items live in `lib/nav.ts` `SALES_SUB_ITEMS`), `frontend/src/features/sales/types.ts`.
  - Components: `frontend/src/features/sales/FilterMultiSelect.tsx`, `frontend/src/components/dashboard/charts.tsx`
  - Service: `frontend/src/services/sales.ts` (`invoices`)
- **Dependencies on Other Modules:**
  - `apps.customers` (foreign keys to `Customer`).
  - `apps.products` (foreign keys to `Product` and `Variant`).
- **Existing Technical Documentation:** [[architecture/SYSTEM_OVERVIEW#41-upstream-database-relationships-mariadb-vs-postgresql]], [[SOURCE_DATABASE_DISCOVERY#3-online-sales-schema]], [[SOURCE_DATABASE_DISCOVERY#4-pos-sales-schema]]

---

## 5. Catalog, Categories & Product Intelligence (`apps.products`)

- **Responsibility:** Product catalog (products, variants, attributes), the shared category tree, daily product sales summaries, statuses, central stock, co-purchase pairs, the Products page and Product 360. Rules: `docs/business-rules/products.md`; decision `docs/decisions/0008-products-summary-tables.md`.
- **Traceability Status:** **Verified Implementation** on `feature/products-redesign` (not merged).
- **Key Source File Paths:**
  - `backend/apps/products/models.py`, `categories.py` (tree, descendants, sync from payloads), `daily.py` (set-based rebuilds), `stock.py` (central stock refresh), `report.py` (page queries), `product360.py`, `views.py`, `urls.py`
  - Commands: `sync_categories`, `products_daily [--if-due]`, `refresh_central_stock [--limit N]` (both run in `docker/scheduler-entrypoint.sh` after the tier/metrics pass)
  - Settings: `PRODUCTS_RULES`, `PRODUCTS_EXCLUDE_INTERNAL_SALES`, `PRODUCTS_STOCK_REFRESH_PER_RUN`, `PRODUCTS_LEAD_TIME_DAYS`
- **Primary Database Models:**
  - `Product` (`products`), `Variant` (`variants`), `Category` (`categories`, parent + status), `ProductCategory` (`product_categories`), attribute tables.
  - Summary tables (migration `0003_product_summaries`, rebuilt daily): `ProductDailySales` (`product_daily_sales`: day × product × variant × sales line), `ProductMetrics` (`product_metrics`), `CentralStock` (`product_central_stock`, `main_balance`, central only), `BasketItemDaily` / `BasketPairDaily` (`product_basket_items_daily`, `product_basket_pairs_daily`).
- **Important Services & APIs:**
  - `GET /api/products/categories/`: active category tree with paths and short labels.
  - `GET /api/products/summary/`: range, four cards, branch strip.
  - `GET /api/products/table/`: top 10 or the full sorted, paged list (`export=1` for the CSV).
  - `GET /api/products/pairs/`: co-purchase pairs (`level`, `channel`, `fresh`, `product_id`).
  - `GET /api/products/<id>/`: Product 360.
  - `POST /api/products/<id>/call-list/` (`kind` buyers or prospects; call managers): call list plus a draft program.
  - Removed 2026-11-10: `GET /api/products/`, `/bundles/`, `/size-color/`, `/<id>/360/` and `intelligence.py`.
- **Frontend Entrypoints & Components:**
  - Pages: `frontend/src/pages/ProductsPage.tsx`, `Product360Page.tsx` (`/products/:id`)
  - `frontend/src/features/products/` (`productsUrl.ts` URL state, `display.ts`, `types.ts`), `features/categories/` (`CategoryTreeSelect`, `useCategoryTree`), `components/JalaliDatePicker.tsx` (`JalaliRangePopover`)
  - Service: `frontend/src/services/products.ts`
- **Dependencies on Other Modules:**
  - `apps.sales.semantics` (every sales figure), `apps.customers` (operators, CustomerMetrics, tiers; the customer list's `category_ids` filter), `apps.calls` (lists and programs), `apps.integrations.elinor` (read-only product API for central stock).
- **Existing Technical Documentation:** [[products]], [[SOURCE_DATABASE_DISCOVERY#6-product--variant-relationships]], [[CORE_HISTORICAL_IMPORT#target-models]]

---

## 6. System Administration, Sync Engine & Diagnostics (`apps.system`)

- **Responsibility:** Provides runtime operational monitoring, manual sync triggers, store sync coverage heatmaps, API credentials management, and administrator user provisioning.
- **Traceability Status:** **Verified Implementation** (Confidence: HIGH).
- **Key Source File Paths:**
  - `backend/apps/system/views.py`
  - `backend/apps/system/urls.py`
- **Primary Database Models:**
  - Inspects `apps.integrations.elinor.models.SyncRun` and `ElinorApiConfig`.
  - Interacts with `apps.accounts.models.User`.
- **Important Services & APIs:**
  - `GET /api/system/status/` (`status_view`): Operational dashboard returning entity record counts, active sync jobs, last success timestamps, and weekly POS sync status.
  - `GET /api/system/sync/coverage/` (`sync_coverage`): Detailed date-range inspection (up to 60 days) reporting verified vs. missing sync days per physical branch.
  - `POST /api/system/sync/` (`trigger_sync`): Triggers asynchronous background thread for recent incremental sync or targeted POS date-range backfill.
  - `POST /api/system/sync/stop/` (`stop_sync`): Safely aborts running sync operations.
  - `PUT /api/system/api-config/` (`api_config`): Super-admin endpoint updating upstream Elinor API credentials in database.
  - `GET|POST /api/system/admins/` (`admins`): Super-admin endpoint managing administrative system users.
- **Frontend Entrypoints & Components:**
  - Page: `frontend/src/pages/SettingsPage.tsx`
  - Service: `frontend/src/services/system.ts`
- **Dependencies on Other Modules:**
  - `apps.integrations.elinor` (controls `SyncService`, reads `SyncRun`).
  - `apps.accounts` (enforces `IsSuperAdmin`).
  - `apps.core` (calls `coverage_payload`).
- **Existing Technical Documentation:** [[architecture/SYSTEM_OVERVIEW#22-container-responsibilities--topology]]

---

## 7. Integrations: Elinor Core ETL & Incremental Sync (`apps.integrations.elinor`)

- **Responsibility:** Handles all data interchange with the upstream Elinor systems: both batch ETL parsing from MariaDB SQL dumps and continuous incremental REST synchronization.
- **Traceability Status:** **Verified Implementation** (Confidence: HIGH).
- **Key Source File Paths:**
  - `backend/apps/integrations/elinor/client.py`
  - `backend/apps/integrations/elinor/sync.py`
  - `backend/apps/integrations/elinor/models.py`
  - `backend/apps/integrations/elinor/gateway_payments.py`
  - `backend/apps/integrations/elinor/dump_import/runner.py`
  - `backend/apps/integrations/elinor/dump_import/mapping.py`
  - `backend/apps/integrations/elinor/dump_import/extract.py`
  - `backend/apps/integrations/elinor/dump_import/load.py`
  - `backend/apps/integrations/elinor/dump_import/timezone_repair.py`
  - `backend/apps/integrations/elinor/management/commands/import_elinor_core.py`
  - `backend/apps/integrations/elinor/management/commands/fix_dump_timestamps.py`
  - `backend/apps/integrations/elinor/management/commands/sync_elinor_hourly.py` (supports `--nightly` 7-day force recheck)
  - `backend/apps/integrations/elinor/management/commands/sync_elinor_pos.py`
  - `backend/apps/integrations/elinor/management/commands/import_elinor_gateway_payments.py`
- **Primary Database Models:**
  - `SyncRun` (`sync_runs` table): Tracks sync batches, status (`RUNNING`, `SUCCESS`, `FAILED`, `PAUSED`), timestamps, request counters, and JSON execution reports.
  - `SyncCursor` (`sync_cursors` table): Stores resumption tokens and timestamps for incremental endpoints.
  - `PosDaySync` (`pos_day_syncs` table): Audit record tracking confirmed vs. unconfirmed sync status for every store-day combination.
  - `ElinorApiConfig` (`elinor_api_configs` table): Database-stored API endpoint credentials.
- **Important Services & APIs:**
  - `ElinorClient` (`apps.integrations.elinor.client`): Resilient HTTP client with rate-limiting, timeout handling, and pagination unpackers.
  - `SyncService` (`apps.integrations.elinor.sync`): Core orchestrator executing hourly synchronizations, POS backfills, and customer profile updates.
  - `import_elinor_core` command: High-throughput single-pass dump extraction and PostgreSQL `COPY` loader (parses MariaDB UTC timestamps as UTC and dates literally via `dump_import/mapping.py`).
  - `import_pos_cashiers` command (`management/commands/import_pos_cashiers.py`): fills `PosSale.cashier_source_id` / `cashier_name` from `mini_orders.creatorable_id` + the dump's `admins` (dry-run default, `--apply`; leaves rows that already have a cashier untouched). The incremental POS sync reads the same field from the API's `creatorable` / `creatorable_id`, so only history needs this command (`import_elinor_core` itself does not write the cashier).
  - `fix_dump_timestamps` command (`dump_import/timezone_repair.py`): Idempotent dump-matched repair (`--dry-run` default, `--apply` to update) for legacy rows imported when UTC dump strings were misparsed as `Asia/Tehran`, preserving post-dump API records and refreshing downstream aggregates.
- **Frontend Entrypoints & Components:**
  - Managed via `SettingsPage.tsx` through `apps.system` endpoints.
- **Dependencies on Other Modules:**
  - Ingests data into `apps.customers`, `apps.sales`, and `apps.products`.
- **Existing Technical Documentation:** [[CORE_HISTORICAL_IMPORT]], [[SOURCE_DATABASE_DISCOVERY]]

---

## 10. Call Center (`apps.calls`)

- **Models:** `CallSettings`, `CallTag`, `CallList`, `CallListMember`, `CallProgram`, `CallProgramAgent`, `CallFormVersion`, `CallTask`, `CallLog`, `CallAnswerFact`, `CallLogPurchase`, `CustomerCallStatus`, `CustomerCallTag`, `CallEscalation`. Role `sales_agent` in `apps.accounts`; scope in `accounts/middleware.py`.
- **Backend:** `lists.py` (lists, eligibility, Excel), `tasks.py` (background activation), `forms.py` (versions), `logs.py` (save/edit), `agent.py` (work list), `reports.py`, `jobs.py` + `calls_daily` (nightly), `call_center_load` (dev-only load test).
- **APIs (`/api/calls/`):** `tasks/`, `tasks/counts/`, `tasks/bulk/`, `tasks/<id>/`, `tasks/<id>/logs/`, `logs/<id>/`, `customers/<source_id>/`, `customers/<source_id>/clear-dnc/`, `lists/` (+ `<id>/` GET/PATCH/DELETE; POST `create_program`), `lists/excel/`, `programs/` (+ `preview/`, `activate/`, `status/`, `form/`, `form/publish/`), `settings/`, `tags/`, `agents/`, `reports/{sales,escalations,customers,answers,team}/`, `escalations/<id>/close/`.
- **Frontend:** lazy route `/calls` (`pages/CallCenterPage.tsx`), `features/calls/` (`AgentPanel`, `CallFormFields`, `FormBuilder` lazy, `ProgramsPanel`, `ReportsPanel`, `SettingsPanel`, `CreateCallList`, `CustomerCalls`, `callsUrl.ts` for URL state), `services/calls.ts`; `?edit_list=` in `CustomerListPanel`.
- **Tests:** `tests/test_call_center.py`, `features/calls/callForm.test.ts`. **Rules:** `docs/business-rules/call-center.md`.

---

## 11. Elinor Pulse (`apps.pulse`), Instagram — Phases 1–2, behind `PULSE_ENABLED`

- **Status:** branch `feature/elinor-pulse`, not merged. No AI code (`PULSE_AI_ENABLED` reserved). Architecture: `docs/elinor-pulse-architecture.md` (§13 = Phase 2).
- **Models (all `ig_`):** `IgAccount` (includes `audience_demographics`), `IgPost` (unique `shortcode`; latest metrics), `IgPostSnapshot` (post × Tehran day, first 30 days), `IgAccountDaily` (followers, reach, views, profile_views, link_taps, follows, unfollows, accounts_engaged, total_interactions), `IgProductCode` (code → `products.id`, no DB constraint), `IgPostProduct` (caption codes by `position`, matched by 4-digit code or normalized catalog title), `IgStory`, `IgMediaAsset`, `IgSyncRun`.
- **Backend:** `captions.py` (caption codes + normalized title matching for carousel slides), `codes.py` (title code `(?<![0-9])([0-9]{4})\s*(?:\||$)`, `build_title_index`, rebuild), `shares.py` (2:1 weights, computed on read), `zernio.py` (read-only Zernio REST client: posts, timeline, account insights, audience, stories), `media.py` (covers through the Cloudflare relay `PULSE_COVER_RELAY_URL`, Meta CDN URLs only; product thumbnails direct), `covers.py` (export / import by shortcode, small-copy backfill); covers get a 600 px list copy (`small_path`, Pillow, `pulse.0004`); `pulse_media` is mounted read-only on `backend`, `sync.py` (jobs, `--if-due`, advisory lock, `ig_sync_runs`).
- **Commands:** `pulse_import_csv <path>`, `pulse_sync --if-due` (3 h), `pulse_match_products --if-due` (after each sync), `pulse_snapshot --if-due` (daily after 00:30 Tehran), `pulse_backfill_snapshots --if-due` (daily, Zernio post-timeline, never replaces our rows), `pulse_daily_brief --if-due` (after 08:00 Tehran). One-off: `pulse_sync --full` (90 days), `pulse_fetch_covers`, `pulse_export_covers <folder|.tar.gz>`, `pulse_import_covers <folder|.tar.gz>`, `pulse_make_small_covers`. New dependency: `Pillow==11.0.0` (Phase 2.2). Run by the `pulse-scheduler` service (`docker/pulse-scheduler-entrypoint.sh`), never by the main scheduler.
- **Phase 2 & 3 backend:** `rules.py` (all thresholds), `analytics.py` (groups, medians, scores, KPIs, golden hours, products, autopsy), `insights.py` (Category A: stories, funnel, viral velocity + central stock alert, format/price lab, audience vs buyers), `texts.py` (all Persian sentences), `brief.py` (6 task rules, brief), `backfill.py`, `permissions.py` (`PULSE_ROLES`, `PulseAccess`), `views.py` + `urls.py` (`/api/pulse/`: status, home, tasks toggle, posts, posts/<id>, products, products/<code>, hours, insights, media/<id>). Models `IgDailyBrief`, `IgDailyTask` (`pulse.0002`; `IgDailyTask.post` and `IgMediaAsset.url_checked_at` in `pulse.0003`; `IgStory`, `IgAccount.audience_demographics`, extended `IgAccountDaily` in `pulse.0005`).
- **Frontend:** lazy route `/pulse` (`pages/PulsePage.tsx`), `features/pulse/` (`HomeTab`, `PostsTab`, `ProductsTab`, `HoursTab`, `InsightsTab`, `Sheets`, `ui`, `format`, `types`), `services/pulse.ts`; Pulse tokens `--pulse*`, `--s-*` in `styles/index.css`; nav item «پالس» via `lib/nav.ts` (`features.pulse`).
- **Isolation:** reads `products` / `variants` only; never calls the Elinor API; never writes core tables (tested).
- **Tests:** `tests/test_pulse.py` (fixture `tests/fixtures/pulse/posts_100.csv`), `tests/test_pulse_phase2.py`; frontend `features/pulse/format.test.ts`, `lib/nav.test.ts`.

---

## 8. Smart Direct (`apps.smart_direct`) — REMOVED

- **Status:** Retired in commit 3bc0a48 (not in `INSTALLED_APPS`, not routed, no frontend page); the whole app, including
  `models.py` and `migrations/`, was deleted on 2026-12-06 with owner approval.
- **Database:** `smart_direct_sessions`, `smart_direct_events`, `smart_direct_temporary_contexts`,
  `smart_direct_processed_events` and `smart_direct_runtime_state` may still exist in restored dumps. No code touches them;
  dropping them needs explicit owner approval.
- **Historical documentation:** [[SMART_DIRECT_INSTAGRAM]] describes the former webhook, session and reply design. Do not
  re-add or build on this module.

---

## 12. Store map (`apps.store_map`), «فروشگاه»

- **Status:** base module released on `production` and `main` (`66a0502` then `d9f1cf4`); optional-variant rack extension is unverified and unmerged on `codex/store-rack-optional-variants`. Rules: `docs/business-rules/store-map.md`; decisions 0011, 0012, and 0016.
- **Models:** `StoreLayout` (`store_layouts`, one per branch, `version` lock), `RackTemplate` (`store_rack_templates`, line/hub, soft delete), `TemplatePiece` (`store_template_pieces`), `TemplateArm` (`store_template_arms`, angle unique among live arms), `Rack` (`store_racks`, `template` PROTECT, rotation 0–270, soft delete, code unique among live racks), `RackSlot` (`store_rack_slots`, one per template element: `template_piece` or `template_arm` + `step_index`, soft delete), `SlotProduct` (`store_slot_products`, ordered by `position`, unique `(slot, product, nullable variant)`; null variant means whole parent product), `SlotProductHistory` (old/new product and optional variant, PROTECT, never cascaded; `at` defaults to `timezone.now` + `source` for backfill/live), `StoreCommissionLine` (`store_commission_lines`, live unique name + `category_ids`, soft delete), `StoreCommissionStaff` (`store_commission_staff`, live unique name, optional `branch`, M2M `lines`, Elinor cashier ids `cashier_ids` for the cashier commission (the `cashier_rate` column of `0012` is deprecated and unused), default shift hours `default_minute_from`/`to`, soft delete), `StoreStaffShift` (`store_staff_shifts`, daily attendance `[minute_from, minute_to)` + `use_staff_lines` + M2M `lines` & `racks` + `is_warehouse` + `StoreStaffShiftLine` `share_percent`), `StoreCommissionRate` (`store_commission_rates`, `(staff, line) -> rate_percent` widened to `Decimal(18,2)` for arbitrary Toman/unit multipliers), `PosItemCommissionOverride` (`store_pos_item_overrides`, manual `pos_item_id -> staff`); `Rack.commission_line` FK to `StoreCommissionLine`. Migrations `store_map.0001`–`0016`; roles `sales_staff`, `store_staff` in `accounts.0005`.
- **Backend:** `templates.py` (all template rules: validation, footprint, slot sync, blocked removals, versioned save/delete), `errors.py`, `layout.py` (payload with templates, `save_layout` atomic + version, `set_slot_products` multi-product add/remove/replace + history, `slot_products_at` / `layout_payload(at=...)` time-travel, `layout_history` grouped timeline, `save_historical_slots` backfill preserving later snapshots `t_next > target_dt` without altering live `SlotProduct`, `repair_historical_backfill_overlap`, `product_cards`), `management/commands/fix_historical_overlap.py`, `codes.py` (short code, digit-agnostic search), `commission.py` (hourly branch POS sales per product/line/category + lines & staff CRUD, half-open Tehran `[hour_from, hour_to)`), `rack_commission.py` (daily shifts CRUD, `(staff x line)` non-negative per-unit multiplier CRUD, chronological `SlotProductHistory` sweep-line POS unit attribution `share_qty * rate` with rack priority + unracked product-category line attribution via `category_ids`, independent per-staff `share_percent / 100` unit credit without diluting across co-present 100% staff, warehouse fallback, and manual overrides), `cashier_commission.py` (per-staff POS invoice counts for the cashiers linked to that staff, inside that staff's shift; one credit per invoice, the earlier shift then the lower staff id winning when a cashier is shared; the credited invoice count is the commission), `views.py`; access `accounts/permissions.py` `store_map_access` (design/edit/view), `store_commission_access`, and `store_commission_manage_access` (managers only), scope in `accounts/middleware.py`.
- **APIs (`/api/store-map/`):** `layout/` GET (view+, optional `?at=`) / PUT (super admin, 409 on stale version), `layout/historical/` PUT (edit+, legacy `product_ids` or variant-aware `items`), `history/` GET (view+, optional `?date=`), `slots/<id>/` PATCH (edit+, `{action: "add"|"remove", product_id, variant_id?}`, `{items: [{product_id, variant_id?}]}`, legacy `{product_ids}` or `{product_id}`), `products/` GET (edit+, `q`, `page`), `products/<product_id>/variants/` GET (edit+, optional `q`, scoped to the selected parent), `commission/` GET (commission access: `branch`, `from`, `to`, `hour_from`, `hour_to`, `staff_id`, `line_ids`, `category_ids`), `commission/rack-report/` GET (commission access, optional `include_unracked=0`), `commission/cashier-report/` GET (commission access: `branch`, `from`, `to`, `hour_from`, `hour_to`, `staff_id`), `commission/cashiers/` GET (commission access; POS cashiers with invoice counts for the staff form), `commission/rack-lines/` GET (commission access) / PUT (manage), `commission/shifts/` GET (commission access) / PUT (manage), `commission/rates/` GET (commission access) / PUT (manage), `commission/overrides/<id>/` PUT (manage), `commission/lines/` GET (commission access) / POST (manage), `commission/lines/<id>/` PUT/DELETE (manage), `commission/staff/` GET (commission access) / POST (manage), `commission/staff/<id>/` PUT/DELETE (manage), `templates/` POST and `templates/<id>/` PUT/DELETE (super admin, versioned). `me.store_map`, `me.store_commission`, and `me.store_commission_manage` in `/api/auth/me/`.
- **Frontend:** lazy routes `/store/*` (`pages/StorePage.tsx` under the «چیدمان» submenu: «چیدمان فروشگاه», «دسته‌بندی رگال‌ها و محصولات», «طراحی نقشه», «قالب رگال‌ها», auto-saved Jalali date/time historical slot editing + `HistoryPanel` version timeline + `keepalive` slot/meta persistence and leave protection; on mobile/touch viewports, `/store` opens by default in an immersive fullscreen/landscape map mode with exit button, portrait-to-landscape prompt + `requestFullscreen` / `orientation.lock("landscape")` helper, search hit navigation, and `fitZoom`) and `/store/commission` (`pages/StoreCommissionPage.tsx` under «پورسانت»: 3 tabs — «گزارش پورسانت», «ثبت عملکرد روزانه», «کارمندان و ضرایب»; «گزارش لاین و کالا» tab removed), `features/store/` (`Board`, `RackDialog` with title/line auto-save and live status, `HistoryPanel`, `RackCommissionView` showing 4 summary cards incl. category revenue and staff breakdowns without unracked review clutter, `ShiftsPanel` with default staff line prefill + independent `%` share, `RackCategoriesPanel` with optional `CategoryTreeSelect` linking website product categories, `CommissionManagePanel` with the cashier picker + per-invoice rate on the employee form, `CashierCommissionCard` (پورسانت صندوق table), `RatesMatrixCard`, `TemplatesPanel`, `LineTemplateEditor`, `HubTemplateEditor`, `StoreSubNav`, `CommissionManagePanel`, `geometry.ts`, `autosave.ts`, `types.ts`), `services/storeMap.ts`; tokens `--map-*` in `styles/index.css`; Sidebar expandable «فروشگاه» submenu («چیدمان» + «پورسانت») via `lib/nav.ts` (`store_map`, `canViewStoreCommission`, `canManageStoreCommission`, `storeSubActive`).
- **Rack metadata UI:** `RackDialog` offers auto-saved title and category editing in `/store/design`.
- **Live planning panel:** `LayoutPlanningPanel` for edit/design roles is a collapsible report body inside the map card, whose controls live in the map toolbar: the sales Jalali range picker (default 24 hours), collapse, and the map search box reused as the report filter. The body shows two side-by-side tables: «فروش کالاهای رگال‌شده» (product, units, amount; a row click highlights the product's racks) and «کالاهای به‌زودی» (product, رگال کردن / حذف, plus an add-product search). The map view has no separate page heading. `GET/POST upcoming/` maintains branch-scoped `StoreUpcomingProduct` rows (migration `0013`). `GET layout/product-sales/?from=…&to=…` reads qualifying POS units and revenue (`amount × quantity`, same expression as the sales summaries) for the current layout's products, with inclusive Tehran dates and sync coverage. With no dates, it reads the last 24 hours. A row missing from an incomplete window is «—», never zero. Confirmed live slot writes consume the corresponding upcoming row atomically.
  `DELETE upcoming/<product_id>/?branch=…` removes only the upcoming entry for that branch.
- **Rack product UI:** `RackDialog` opens search on demand for add or replace. Replace previews the selected product and confirms a single ordered slot update through the existing live or historical save flow.
- **Optional variant assignment:** the picker first searches parent products; selecting one opens a second search scoped to its variants. The user can assign the parent without selecting a variant or choose one exact variant. `SlotProductHistory` keeps the variant across historical edits; rack commission matches the POS item variant when the assignment is specific.
  The interactive rack drawing opens the picker for a clicked product code or empty slot. Enter opens an unambiguous exact parent result, then the user may assign the whole parent or choose one of its variants.
  The rack dialog exposes add, replace, and remove actions above the drawing.
- **Tests:** `tests/test_store_map.py`, `tests/test_store_map_history.py`, `tests/test_store_map_templates.py`, `tests/test_store_map_codes.py`, `tests/test_store_commission.py`, `tests/test_store_rack_commission.py`, `tests/test_store_cashier_commission.py`; frontend `features/store/geometry.test.ts`, `autosave.test.ts`, `commissionAndAutosave.test.tsx`, `lib/nav.test.ts`.

---

## 9. Frontend Web Application (`frontend/src`)

- **Responsibility:** Responsive, right-to-left (RTL) Persian single-page application delivering executive dashboards, operational reports, interactive filters, and data visualizations.
- **Traceability Status:** **Verified Implementation** (Confidence: HIGH).
- **Key Source File Paths:**
  - `frontend/src/app/App.tsx`
  - `frontend/src/layouts/AppShell.tsx`
  - `frontend/src/layouts/Sidebar.tsx`
  - `frontend/src/components/JalaliDatePicker.tsx`
  - `frontend/src/components/TrendChart.tsx`
  - `frontend/src/components/dashboard/`
  - `frontend/src/types/index.ts`
  - `frontend/src/lib/dates.ts`
  - `frontend/src/lib/format.ts`
- **Key Modules & Feature Structure:**
  - `layouts/AppShell.tsx`: Collapsible RTL sidebar navigation, active user status, and theme switching.
  - `components/JalaliDatePicker.tsx`: Solar Hijri (Jalali) single date and date range picker using `jalaali-js`.
  - `components/dashboard/`: Reusable metric cards, comparison gauges, revenue breakdown charts, and progress bars.
  - `types/index.ts`: Strict TypeScript type definitions for API contracts, customer profiles, sales filters, and dashboard payloads.
- **Frontend-Backend Contract Verification:**
  - All frontend API clients in `frontend/src/services/` map directly to verified Django REST framework view endpoints.
- **Existing Technical Documentation:** [[architecture/SYSTEM_OVERVIEW#21-core-technologies]]
