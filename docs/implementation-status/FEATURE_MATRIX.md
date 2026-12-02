# ELINOR IQ V2 — Feature Verification Matrix

**Document status:** Verified against source code, test definitions, and architectural documentation.  
**Location:** `docs/implementation-status/FEATURE_MATRIX.md`  
**Last updated:** 2026-10-24 (Customer Master test evidence re-run in Docker on 2026-10-24)  

---

## 1. Methodology & Evaluation Dimensions

In accordance with ELINOR IQ verification principles, no feature is classified as "Complete" merely because a file or class exists. Every capability is independently evaluated across three separate dimensions:

1. **Code Implementation:**
   - `IMPLEMENTED`: Full end-to-end backend logic, database persistence, and corresponding frontend interfaces exist in the codebase.
   - `PARTIAL`: Core algorithms or APIs exist, but edge-case handlers, UI connections, or complete sub-workflows remain incomplete or degraded.
   - `NOT_IMPLEMENTED`: Architectural concept or business requirement identified in design documents, but absent from executable code.
   - `UNKNOWN`: Implementation status cannot be verified from available code assets alone.
   - `RETIRED`: Feature was removed from the active app; only historical schema or docs remain.
2. **Test Evidence:**
   - `PASSING`: Tests exist and were executed with verified zero-failure output in the current environment.
   - `FAILING`: Tests exist and failed during execution.
   - `NOT_RUN`: Automated test suites exist in the repository (e.g., Pytest in `backend/tests/` or Vitest in `frontend/src/`), but were not executed in the current documentation session.
   - `NO_TESTS_FOUND`: No automated test file or case was discovered targeting this specific feature.
3. **Deployment Verification:**
   - `VERIFIED`: Confirmed operational against live production endpoints or staging environments.
   - `UNVERIFIED`: Production runtime behavior has not been actively verified in the current evaluation session.
   - `UNKNOWN`: Deployment status cannot be determined.

### Traceability Categories
Every feature entry explicitly identifies its status:
- `[Verified Implementation]`: Grounded in source code with verified classes, models, and endpoints.
- `[Documented Historical Behavior]`: Documented behavior from prior imports or historical system states.
- `[Business Requirement]`: Defined business rule or operational constraint governing system logic.
- `[Planned Feature]`: Backlogged or anticipated capability not yet active in V2.
- `[Unknown / Disputed Behavior]`: Conflicting semantics or unresolved system questions.

---

## 2. Feature Verification Matrix

| Feature Area | Specific Capability | Code Implementation | Test Evidence | Deployment Verification | Key Source Files & Traceability | Category & Notes |
|---|---|---|---|---|---|---|
| **Auth & Security** | Session Login / Logout | `IMPLEMENTED` | `NOT_RUN` (`test_auth.py`) | `UNVERIFIED` | `backend/apps/accounts/views.py` (`login_view`, `logout_view`), `frontend/src/services/auth.ts` | `[Verified Implementation]` High confidence. Standard Django session auth. |
| **Auth & Security** | CSRF Bootstrapping | `IMPLEMENTED` | `NOT_RUN` (`test_auth.py`) | `UNVERIFIED` | `backend/apps/accounts/views.py` (`csrf`), `frontend/src/services/api.ts` (`getCsrfToken`) | `[Verified Implementation]` Sets `csrftoken` cookie and validates header. |
| **Auth & Security** | Role-Based Access Control | `IMPLEMENTED` | `NOT_RUN` (`test_platform_access.py`) | `UNVERIFIED` | `backend/apps/accounts/permissions.py` (`IsSuperAdmin`), `models.py` (`User.role`) | `[Verified Implementation]` Roles: Super Admin, Admin, Manager, Analyst, Staff. |
| **Auth & Security** | Super Admin Management | `IMPLEMENTED` | `NOT_RUN` (`test_platform_access.py`) | `UNVERIFIED` | `backend/apps/system/views.py` (`admins`), `create-superadmin.sh` | `[Verified Implementation]` Restricted to Super Admin users. |
| **Core & Overview** | Service Health Probes | `IMPLEMENTED` | `NOT_RUN` (`test_health.py`) | `UNVERIFIED` | `backend/apps/core/health.py` (`health_check`), `docker/backend.Dockerfile` | `[Verified Implementation]` Healthcheck queries `/api/health/`. |
| **Core & Overview** | Home page on real figures (today, trend, branches, cards, attention) | `IMPLEMENTED` | `PASSING` (`test_home_summary.py`, `test_api.py`, 2026-11-13) | `UNVERIFIED` | `backend/apps/core/home.py`, `frontend/src/pages/HomePage.tsx` | `[Verified Implementation]` On `feature/home-redesign`. Cold 48–255 ms, cached ≤ 1 ms locally. |
| **Core & Overview** | Sales targets per Jalali month and line (Settings grid, home progress) | `IMPLEMENTED` | `PASSING` (`test_sales_targets.py`, 2026-11-13) | `UNVERIFIED` | `backend/apps/sales/targets.py`, migration `sales.0006`, `features/home/TargetsPanel.tsx`, `TargetsSection.tsx` | `[Verified Implementation]` On `feature/home-redesign`; replaces the hard-coded 3-billion target. |
| **Core & Overview** | POS Data Freshness Notice | `IMPLEMENTED` | `NOT_RUN` (`test_pos_sync_coverage.py`) | `UNVERIFIED` | `backend/apps/core/coverage.py` (`coverage_payload`), `HomePage.tsx` | `[Verified Implementation]` Flags store lag > 1 day compared to today's date. |
| **Sales Analytics** | Channel-Specific KPI Cards | `IMPLEMENTED` | `NOT_RUN` (`test_sales_kpis.py`) | `UNVERIFIED` | `backend/apps/sales/kpis.py` (`overview_kpis_payload`), `frontend/src/pages/SalesPage.tsx` | `[Verified Implementation]` High confidence. Separate online and POS calculations. |
| **Sales Analytics** | Time-Series Sales Trends | `IMPLEMENTED` | `NOT_RUN` (`test_sales_overview.py`) | `UNVERIFIED` | `backend/apps/sales/views.py` (`overview_trend`), `frontend/src/components/TrendChart.tsx` | `[Verified Implementation]` Grouped by day, week, or month in Jalali calendar. |
| **Sales Analytics** | Sales Semantics Isolation | `IMPLEMENTED` | `NOT_RUN` (`test_sales_analysis.py`) | `UNVERIFIED` | `backend/apps/sales/semantics.py` (`qualifying_online_orders`, `qualifying_pos_sales`) | `[Business Requirement]` Online order value strictly segregated from POS tickets. |
| **Sales Analytics** | Multi-Branch Physical Sales | `IMPLEMENTED` | `NOT_RUN` (`test_sales_overview.py`) | `UNVERIFIED` | `backend/apps/sales/models.py` (`PosSale`), `semantics.py` (`STORE_SALES_LINE`) | `[Verified Implementation]` Sari (store 3), Gorgan (store 2), Capri (store 4). |
| **Sales Analytics** | Payment Gateway Tracking | `IMPLEMENTED` | `NOT_RUN` (`test_gateway_payments.py`) | `UNVERIFIED` | `backend/apps/sales/models.py` (`OnlinePayment`), `gateway_payments.py` | `[Verified Implementation]` Tracks online gateway attempts (DigiPay, SnappPay, etc.). |
| **Sales Analytics** | Shopino Marketplace Tracking | `IMPLEMENTED` | `NOT_RUN` (`test_sales_overview.py`) | `UNVERIFIED` | `backend/apps/sales/models.py` (`Order.is_shopino`), `semantics.py` | `[Verified Implementation]` Online subchannel flag (28,649 historical orders). |
| **Customer Master** | Unified Customer Registry | `IMPLEMENTED` | `PASSING` (`test_customers.py`, 2026-10-24) | `UNVERIFIED` | `backend/apps/customers/models.py` (`Customer`), `list_query.py` | `[Verified Implementation]` Unique mobile constraint. 270,728 customer master rows. |
| **Customer Master** | Rich Multi-Filter Querying | `IMPLEMENTED` | `PASSING` (`test_customer_list.py`, `customerListFilters.test.ts`, 2026-10-24) | `UNVERIFIED` | `backend/apps/customers/list_query.py`, `frontend/src/features/customers/CustomerListPanel.tsx` | `[Verified Implementation]` Filters by city, province, tier, channel, dates, and order count. |
| **Customer Master** | Customer 360 View | `IMPLEMENTED` | `PASSING` (`test_customer_360.py`, `test_customer_360_redesign.py`, `test_call_center.py`, `customer360Display.test.ts`, `callForm.test.ts`, 2026-11-04) | `UNVERIFIED` | `backend/apps/customers/detail.py` (`customer_360_payload`), `profile360.py`, `Customer360Page.tsx` | `[Verified Implementation]` Aggregates online orders and POS sales per customer. Redesign (value cards, taste, timeline, call cards, agent redaction) on `feature/customer-360-redesign`, not merged. Rules: `docs/business-rules/customer-360.md`. |
| **Customer Master** | Operator Account Exclusion | `IMPLEMENTED` | `PASSING` (`test_operator_accounts.py`, 2026-10-27) | `UNVERIFIED` | `backend/apps/customers/operators.py` (`exclude_operator_accounts`), `InternalAccount` | `[Business Requirement]` Strips staff/desk accounts from purchasing counts and tiers; source is `InternalAccount` (migration `0008_internalaccount`), excluded by customer id. |
| **Customer Master** | Internal (staff/desk) accounts: confirm/restore, exclusion, 15 confirmed accounts | `IMPLEMENTED` | `PASSING` (`test_internal_accounts.py`, `test_internal_accounts_seed.py`, 2026-10-27) | `UNVERIFIED` | `backend/apps/customers/operators.py`, `internal_accounts.py`, migrations `0008_internalaccount`, `0009_seed_internal_accounts`, `frontend/src/features/customers/InternalAccountPanel.tsx` | `[Verified Implementation]` On `main` only (not production). Super admin confirms/restores from Customer 360; sales totals unchanged. Detection signals paused with RFM (decision 0005). |
| **Customer Master** | Customers overview (cards, 7 lenses, custom/preset ranges & compare, sparklines, tier panel, insights) | `IMPLEMENTED` | `PASSING` (`test_customer_overview.py` 2026-10-28, `overviewDisplay.test.ts` 2026-11-30) | `UNVERIFIED` | `backend/apps/customers/overview.py`, `frontend/src/features/customers/CustomerOverview.tsx` | `[Verified Implementation]` Frosted-glass `JalaliRangeField` pickers (`30`/`month`/`90`/`365`/`custom`, `prev`/`yoy`/`custom`/`none`) + shared `DatabaseCache`. Rules: `docs/business-rules/customer-overview-metrics.md`. |
| **Call Center** | Lists (edit, rename, delete), programs, versioned forms, agent work list, logs, dnc confirm and clear, nightly attribution, reports | `IMPLEMENTED` | `PASSING` (`test_call_center.py`, `callForm.test.ts`, `callsUrl.test.ts`, 2026-11-02) | `PASSING` (browser run on synthetic scratch data, 2026-11-02) | `backend/apps/calls/`, `frontend/src/features/calls/` | `[Verified Implementation]` On `feature/call-center` only. Rules: `docs/business-rules/call-center.md`. |
| **Store map («فروشگاه»)** | Layout designer (autosave, version lock), rack templates (line / hub with stepped arms, sync, blocked removals), multi-product slots with history (`store_map.0005`), hover/focus/touch-hold full-title preview, readable short codes & search, roles `sales_staff` / `store_staff` | `IMPLEMENTED` | `PASSING` (`test_store_map.py` 31, `test_store_map_templates.py` 26, `test_store_map_codes.py` 11, `geometry.test.ts`, `autosave.test.ts`, `nav.test.ts`, 2026-12-02) | `UNVERIFIED` (browser run for multi-product slots/hover card pending local check) | `backend/apps/store_map/`, `frontend/src/features/store/` | `[Verified Implementation]` Migration `0005_multi_slot_products` additive; run `migrate` on deploy. Rules: `docs/business-rules/store-map.md`. |
| **Store commission («فروشگاه ← پورسانت»)** | Expandable «فروشگاه» submenu («رگال‌ها» + «پورسانت»), Store Lines (`category_ids` presets) & Commission Staff CRUD (`store_map.0004`, managers only), hourly branch POS item counts (`[hour_from, hour_to)` Tehran) by staff / lines / website categories, per-line & per-category shares + deduplicated product total | `IMPLEMENTED` | `PASSING` (`test_store_commission.py` 22, frontend `tsc -b`, `npm run build`, `vitest`, 2026-12-02) | `PASSING` (owner local browser check prior to multi-product update) | `backend/apps/store_map/commission.py`, `models.py`, `migrations/0004_store_lines_and_staff.py`, `frontend/src/pages/StoreCommissionPage.tsx`, `frontend/src/features/store/CommissionManagePanel.tsx` | `[Verified Implementation]` Committed & pushed `4034899`. Rules: `docs/business-rules/store-map.md`. |
| **Customer Master** | Redesigned list: metrics table, URL filters, summary cards, saved views | `IMPLEMENTED` | `PASSING` (`test_customer_list_redesign.py`, `customerListUrl.test.ts`, 2026-11-02) | `PASSING` (browser on synthetic scratch data, 2026-11-02) | `backend/apps/customers/metrics.py`, `list_query.py`, `frontend/src/features/customers/CustomerListPanel.tsx` | `[Verified Implementation]` On `feature/customer-list-redesign` only. Rules: `docs/business-rules/customer-list.md`. |
| **Customer Master** | Streaming Customer CSV Export | `IMPLEMENTED` | `FAILING` (`test_customer_export.py`, 2026-10-24: 3 tests read `.content` on a `StreamingHttpResponse`; 1 uses missing fixture `api_client`) | `UNVERIFIED` | `backend/apps/customers/export.py` (`iter_customer_export_csv`) | `[Verified Implementation]` Chunked CSV export without buffering in RAM. |
| **Customer Master** | Exclusive RFM Tier Engine | `IMPLEMENTED` | `PASSING` (`test_customer_tiers.py`, `test_customer_tier_rules.py`, 2026-10-24) | `UNVERIFIED` | `backend/apps/customers/tiers.py` (`tier_code_for`, `write_all_tiers`, `refresh_stored_tiers`), `tier_rules.py` (`tier_case_sql`, `evaluate_tier`) | `[Business Requirement]` Tiers: VIP, DIAMOND, GOLD 1/2, SILVER, BRONZE 1/2/3. Tiers and conditions come from the active `TierRuleSet`; see `docs/business-rules/customer-tiers.md`. |
| **Customer Master** | Dynamic Tier Rules (versions, ordered/custom tiers, preview, activation, tier history) | `IMPLEMENTED` | `PASSING` (`test_customer_tier_rules.py`, `tierRules.test.ts`, 2026-10-24) | `UNVERIFIED` | `backend/apps/customers/tier_rule_admin.py`, `tier_rules.py`, `models.py` (`TierRuleSet`, `CustomerTierHistory`), migration `0006_tier_rule_sets`, `frontend/src/features/customers/TierRulesModal.tsx`, `hooks/useTiers.ts` | `[Verified Implementation]` Super admin only, modal on the Customers page. Phase 1 + Amendment A. Checked locally by the owner. |
| **Customer Master** | Channel-based tiers («اینترنتی» / «حضوری») | `IMPLEMENTED` | `PASSING` (`test_tier_channels.py`, `tierDisplay.test.ts`, 2026-10-26) | `UNVERIFIED` | `backend/apps/customers/tier_rules.py`, `tiers.py`, `tier_rule_admin.py`, migration `0007_tier_channels`, `frontend/src/features/customers/TierRulesModal.tsx` | `[Verified Implementation]` On `feature/tier-channels`; draft created by the migration, activation by the owner. |
| **Customer Master** | Scheduled Daily Tier Refresh | `IMPLEMENTED` | `PASSING` (`test_customer_tiers.py`, 2026-10-24) | `UNVERIFIED` | `backend/apps/customers/tier_refresh.py`, `docker/scheduler-entrypoint.sh` | `[Verified Implementation]` Runs daily via scheduler; idempotent CTE update. |
| **Customer Master** | Marketing Campaign Audience & Wallet Gifts | `RETIRED` | `N/A` | `N/A` | Deleted in working changes (2026-11-30) | Removed `campaigns.py`, `/api/customers/campaigns/`, `ElinorClient.get_actions`/`get_action`, `CustomerCampaignsPanel.tsx`, and `campaigns.ts` per owner request. |
| **Merchandising** | Category tree (website mirror) and id filters | `IMPLEMENTED` | `PASSING` (`test_categories.py`, 2026-11-10) | `UNVERIFIED` | `backend/apps/products/categories.py`, `features/categories/` | `[Verified Implementation]` On `feature/products-redesign`. Synced from product payloads (no category endpoint); descendants included; old title filters unchanged. |
| **Merchandising** | Daily product sales, metrics, statuses, central stock | `IMPLEMENTED` | `PASSING` (`test_product_daily.py`, 2026-11-10) | `UNVERIFIED` | `backend/apps/products/daily.py`, `stock.py`, migration `0003_product_summaries` | `[Verified Implementation]` Totals equal semantics on the local dump. Central stock refresh tested with a mock (API unreachable from the dev Mac). |
| **Merchandising** | Products page (cards, branch strip, table, bundles) | `IMPLEMENTED` | `PASSING` (`test_product_report.py`, `productsUrl.test.ts`, 2026-11-10) | `UNVERIFIED` | `backend/apps/products/report.py`, `frontend/src/pages/ProductsPage.tsx` | `[Verified Implementation]` 5–391 ms locally. |
| **Merchandising** | Product 360 and call lists from buyers/prospects | `IMPLEMENTED` | `PASSING` (`test_product_360.py`, 2026-11-10) | `UNVERIFIED` | `backend/apps/products/product360.py`, `frontend/src/pages/Product360Page.tsx` | `[Verified Implementation]` 35–135 ms locally. |
| **Merchandising** | Product Catalog & Hierarchy | `IMPLEMENTED` | `PASSING` (`test_products_and_coverage.py`, 2026-11-10) | `UNVERIFIED` | `backend/apps/products/models.py` (`Product`, `Variant`, `Category`), `ProductsPage.tsx` | `[Verified Implementation]` 7,369 products and 76,097 variants in catalog. |
| **Merchandising** | Stock / Inventory Balances | `NOT_IMPLEMENTED` | `NO_TESTS_FOUND` | `UNVERIFIED` | `docs/CORE_HISTORICAL_IMPORT.md`, `SOURCE_DATABASE_DISCOVERY.md` | `[Planned Feature]` Inventory balances excluded during initial ETL; `Variant.quantity` unpopulated. Central warehouse `main_balance` code and table exist but are disabled (`PRODUCTS_STOCK_ENABLED=false`, owner 2026-11-11); branch stock is not available. |
| **Data Ingestion** | Batch Historical SQL ETL | `IMPLEMENTED` | `NOT_RUN` (`test_import_core.py`) | `UNVERIFIED` | `backend/apps/integrations/elinor/dump_import/runner.py`, `import_elinor_core.py` | `[Verified Implementation]` Single-pass streaming parser + UNLOGGED COPY (125.97s runtime). |
| **Data Ingestion** | Incremental Hourly Online Sync | `IMPLEMENTED` | `NOT_RUN` (`test_sync.py`, `test_details_sync.py`) | `UNVERIFIED` | `backend/apps/integrations/elinor/sync.py` (`execute_hourly`), `client.py` | `[Verified Implementation]` Token-bucket rate limited; cursor-based resumption. |
| **Data Ingestion** | Multi-Day POS Store Sync | `IMPLEMENTED` | `NOT_RUN` (`test_pos_sync.py`) | `UNVERIFIED` | `backend/apps/integrations/elinor/sync.py` (`execute_pos`), `repair_pos_sync.py` | `[Verified Implementation]` Fetches daily store transactions; tracks audit in `PosDaySync`. |
| **Data Ingestion** | API Rate Limiting & Safety | `IMPLEMENTED` | `NOT_RUN` (`test_elinor_client.py`) | `UNVERIFIED` | `backend/apps/integrations/elinor/client.py` (`ElinorClient`) | `[Verified Implementation]` Max 45 req/min, max 900 req/run; handles HTTP 429 backoff. |
| **System Operations** | Settings Management UI | `IMPLEMENTED` | `NO_TESTS_FOUND` | `UNVERIFIED` | `backend/apps/system/views.py`, `frontend/src/pages/SettingsPage.tsx` | `[Verified Implementation]` Sync triggers, store sync coverage heatmap, credentials config. |
| **System Operations** | Automated Database Backup | `PARTIAL` | `NO_TESTS_FOUND` | `UNVERIFIED` | `backend/apps/system/views.py` (`status_view`), `restore-database.sh` | `[Planned Feature]` Status view reports: backup infrastructure prepared, not automated in UI. |
| **Smart Direct** | Instagram messaging (webhook, dedup, 72h context, replies) | `RETIRED` | `N/A` | `N/A` | `backend/apps/smart_direct/models.py`, `migrations/` only | Removed from the active app in commit 3bc0a48; not installed or routed. Historical design: [[SMART_DIRECT_INSTAGRAM]]. |
| **UI & UX** | Persian RTL Layout | `IMPLEMENTED` | `NOT_RUN` (`src/lib/theme.test.ts`) | `UNVERIFIED` | `frontend/src/styles/index.css`, `frontend/src/layouts/AppShell.tsx` | `[Verified Implementation]` Native RTL direction with Vazirmatn Persian typography. |
| **UI & UX** | Jalali Date Range Picker | `IMPLEMENTED` | `NOT_RUN` (`src/lib/dates.test.ts`, `src/lib/format.test.ts`) | `UNVERIFIED` | `frontend/src/components/JalaliDatePicker.tsx`, `frontend/src/lib/dates.ts` | `[Verified Implementation]` Solar Hijri date selection, presets, and conversion to ISO UTC. |

---

## 3. Discrepancies & Historical Differences from Onboarding Report

During the detailed source verification phase, several nuances and concrete implementations were reconciled against initial onboarding assumptions:

1. **POS Revenue vs. Tender Columns:**
   - *Initial Assumption:* POS sales records were assumed to have a single header-level `total_amount` comparable to online orders.
   - *Verified Implementation:* `PosSale` (`mini_orders`) possesses **no total amount column**. Instead, revenue exists only as tender breakdown fields (`cash_amount`, `card_by_card_amount`, `from_wallet_amount`, `digipay_cashier_amount`, `snappay_cashier_amount`) or as item-level products (`amount * quantity`). Semantics enforce strict separation between online order value and store transactions.
2. **Shopino Marketplace Classification:**
   - *Initial Assumption:* Shopino might represent a separate physical branch or fifth sales line.
   - *Verified Implementation:* Shopino is an online subchannel (`Order.is_shopino = True`), representing marketplace orders sharing the central catalog and online fulfillment pipeline.
3. **Customer Identity Uniqueness:**
   - *Initial Assumption:* Mobile number cleanup might require fuzzy matching or deduplication heuristics.
   - *Verified Implementation:* The upstream MariaDB source schema enforced a `UNIQUE` index on `mobile`. All 270,728 customer rows are uniquely identified by mobile; deduplication was unnecessary.
4. **Inventory Balances Exclusion:**
   - *Initial Assumption:* Stock on hand might be reportable alongside catalog items.
   - *Verified Implementation:* The historical ETL pipeline (`import_elinor_core`) intentionally omitted `store_items` and `store_item_transactions` to maximize import speed (125.97s). Consequently, `Variant.quantity` remains unpopulated in the current database.
5. **Smart Direct Storage Scope (historical; module retired in commit 3bc0a48):**
   - *Initial Assumption:* Instagram direct message histories might be permanently archived.
   - *Verified Implementation:* ELINOR IQ explicitly avoids permanent transcript storage for privacy and database sizing. It retains only structured session outcomes (`SmartDirectSession`, `SmartDirectEvent`) and an ephemeral 72-hour context buffer (`TemporaryConversationContext`).
