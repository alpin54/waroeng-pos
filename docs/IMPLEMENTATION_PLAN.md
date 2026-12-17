# Implementation Plan & Status

Living document. Update the status table whenever a module lands. Requirements live in
`CLAUDE.md` / `docs/SPEC.md`; this file records how they are being met and what is left.

## Architecture in one paragraph

Next.js App Router (server components for reads, server actions for writes) on Supabase.
**Every business write goes through a `SECURITY DEFINER` PL/pgSQL RPC** that checks
`auth.uid()`, role and location access itself, runs in one transaction, and writes the
immutable `inventory_movements` ledger via `record_inventory_movement()` (moving
weighted-average cost, balance row locked `FOR UPDATE`, negative stock impossible).
Tables that hold business documents have **no INSERT/UPDATE RLS policy** for API users, so
the RPCs are the only write path. Cost/HPP data is unreadable by cashiers (RLS + column
grants + owner/admin-only report functions).

## Critical business assumptions

| Topic | Decision |
| --- | --- |
| Inventory costing | Perpetual moving weighted average per item per location. |
| Units | Stock is held in the item's base unit. Purchases and recipes may use any unit with a `unit_conversions` row; conversion happens in the database (`convert_to_base_quantity`). |
| Purchases vs expenses | Purchase total (incl. extra costs, minus invoice discount, allocated to lines by value) is capitalised into inventory. It never appears as an operating expense; it reaches profit only as COGS when sold. |
| Prices at checkout | Resolved server-side: outlet override, else base price, plus variant delta. Client prices are ignored. |
| Recipes | One active recipe per product/variant. Items can be limited to order types (e.g. packaging only for takeaway/delivery). No recipe = no stock deduction and HPP 0. |
| Transfers | Dispatch deducts source at its current average cost (snapshotted on the line). Receipt adds the received quantity at that cost. A shortfall is booked as an inventory loss (`inventory_wastes`, reason `lainnya`) at the source. Cancelling an in-transit transfer reverses the deduction. Transfers are never purchases, sales, or expenses. |
| Locations | One inventory location per outlet. The central warehouse is an `outlets` row with `is_central_warehouse = true` plus a `warehouse` location. Admins can manage their assigned outlets and the warehouse; owners can manage everything. |
| User roles | Taken only from `auth.users.raw_app_meta_data.role` (server-set). Self-sign-up becomes an inactive `cashier` (0030) until an owner/admin activates it. |

## Applying database changes

There is no Supabase CLI link in this repo. Migrations are applied by running the files in
`supabase/migrations/` **in order** in the Supabase SQL editor. For a fresh project, paste
`docs/ALL_MIGRATIONS_COMBINED.sql` (regenerate it after adding a migration; the command is in
its header), then run `node supabase/seed/run-seed.mjs` for demo data.

**Live project status (checked 2026-12-18):** 0001–0035 are applied, 0036 is pending (0021–0035 were applied
in one combined paste after a rehearsal, then verified live: every new RPC
exists, internal helpers are not executable by API roles, settings and backfills are present).
Before applying further migrations to a project
with data, rehearse them on a copy: `npm run db:rehearse -- <last applied number>` reads every
table through the service role (read-only), loads it into an in-memory Postgres at that
migration, applies the rest and runs sanity checks. Nothing is written to Supabase.

Database logic is tested without a live project: `npm run test:db` applies every migration
to an in-process Postgres (PGlite) with a stub `auth` schema and runs `tests/db/*.test.mjs`.
PGlite has a single connection, so races are tested separately: `npm run test:concurrency`
starts a throwaway PostgreSQL 17 server (`embedded-postgres`) and runs each call on its own
connection the way PostgREST does (one transaction, role `authenticated`, JWT subject set).

## Status

Legend: ✅ done and tested · 🟡 partial · ⬜ not started

### Phase 1 – Foundation
| Item | Status | Notes |
| --- | --- | --- |
| Schema, RLS, core RPCs (0001–0016) | ✅ | Hardened in 0017–0020. |
| Auth, session helpers, app shell, outlet switcher | ✅ | |
| Outlet management | ✅ | 0030 `save_outlet`: owner creates (stock location created with it), edits and deactivates; admin edits details of assigned outlets only. Deactivation refused while stock, open shifts, held orders, unfinished transfers or pending opnames remain. Audited. |
| User management | ✅ | 0030: `authorize_user_creation` → Auth admin API (server only) → `setup_new_user` (rolled back on failure); `update_user_access`; `authorize_password_reset`; `list_users` (email, last sign-in). Admins manage cashiers within their own outlets only; nobody changes their own role/status/outlets; at least one active owner. Deactivation also bans sign-in at the auth layer. |
| System settings & payment methods | ✅ | 0030: owner-only `update_app_settings` (allow-list: business name, shift requirement, held-order cap) and `save_payment_method`; checkout refuses payment types with no active method. Receipt name comes from `business.name`. |
| Audit log page | ✅ | Owner-only (RLS tightened in 0030); period, type and user filters, field-level changes. |
| Profile / outlet / settings write lockdown | ✅ | 0030 dropped direct write policies on profiles, user_outlets, outlets, inventory_locations, app_settings, payment_methods; `auth_has_outlet_access` now requires an active account. |

### Phase 2 – Master data & purchasing
| Item | Status | Notes |
| --- | --- | --- |
| Suppliers, categories, units, inventory items | ✅ | |
| Chicken purchase, cutting template, processing | ✅ | 0020 binds `created_by`/`processed_by` to `auth.uid()` and checks location access. |
| Other purchases | ✅ | 0019: server-side unit conversion, header cost allocation, payments recorded. |
| Purchase history | ✅ | |
| Unit conversions | ✅ | 0031: global or item-specific factors (item-specific wins; either direction), `save_unit_conversion` / `delete_unit_conversion` (audited; refused if a recipe line would become unconvertible). Managed on Produk → Satuan. |
| Supplier payments for unpaid purchases | ✅ | 0027 `record_purchase_payment`; Bayar action in Riwayat Pembelian. |

### Phase 3 – Inventory
| Item | Status | Notes |
| --- | --- | --- |
| Stock transfer (create / dispatch / receive / cancel) | ✅ | 0017 + UI. |
| Stok Ayam / Stok Bahan Baku pages | ✅ | Balances at the user's locations with average cost, value, low/out status, search and filters; chicken page adds an item × location grid and a link to cutting. Waste can be recorded from any row. |
| Stock opname | ✅ | 0029: `submit_stock_opname` (DB snapshots system qty and average cost; reason required for differences; one pending opname per item and location; idempotent), `approve_stock_opname` (losses at current average cost, gains at snapshot cost; clear error if stock fell below the counted loss), `reject_stock_opname`. All audited. UI: count sheet with "fill blanks with system stock", approve/reject list with line detail. |
| Opening balances (saldo awal) | ✅ | 0034: `record_opening_balance` books starting stock with its cost per base unit (cost > 0), only for items with no stock history at that location, as 'opening_balance' movements referenced to an `opening_balances` document (SA-…). Idempotent, audited, serialised per location. Not a purchase or expense. UI: "Saldo Awal" on both stock pages, Indonesian number input ("6.500", "13,5"). Needed for go-live: stock entered by opname alone would sell at HPP 0. |
| Waste recording | ✅ | 0029: `record_inventory_waste` deducts stock at average cost via a 'waste' movement and links it to the waste row (idempotent, audited; 'Lainnya' needs a note). Opname page tab lists recent waste. |
| Mutasi Stok | ✅ | Paginated movement ledger filtered by period, location, movement type and item. |
| Inventory write lockdown & outlet scoping | ✅ | 0029: dropped direct insert/update policies on stock_opnames, stock_opname_items, inventory_wastes and purchase_payments; revoked execute on record_inventory_movement / apply_inventory_movement / next_document_number; balances, movements, batches, opname and waste reads now limited to `auth_can_manage_location` (admin: assigned outlets + central). |

### Phase 4 – Products & POS
| Item | Status | Notes |
| --- | --- | --- |
| Products (variants, outlet availability/prices, est. HPP) | ✅ | 0019 `save_product`, `product_cost_estimates`. |
| Recipes per product/variant | ✅ | 0019 `save_product_recipe`. |
| POS: grid, cart (Zustand, persisted per outlet), variants, availability, payment, idempotent checkout | ✅ | 0017 hardened `checkout_sale`, `pos_product_availability`. |
| Thermal receipt 58/80 mm | ✅ | Browser print from the payment dialog. |
| Service charge, tax, discount authorization | ✅ | 0032: `checkout_sale` computes service = round((subtotal − discounts) × s%) and tax = round((subtotal − discounts + service) × t%) from owner settings (default 0 = off) and ignores client amounts; cashier discounts capped by `pos.cashier_max_discount_percent` (default 100 = no cap). The POS shows the same figures with identical rounding. |
| Sales history + reprint | ✅ | 0021: `sales_history_summary`, `log_receipt_reprint` (audited, copies marked “CETAK ULANG #n”), `v_staff_names`. Server-side filters (Jakarta date range, outlet, status, payment, invoice search) and pagination. |
| Cashier shifts (open/close, reconciliation) | ✅ | 0022: `open_cashier_shift`, `close_cashier_shift` (expected cash = opening + cash sales − cash refunds, computed in DB; a difference requires a note; snapshot in `close_summary`), `cashier_shift_summary` (cashiers count blind while open). Direct writes revoked. `checkout_sale` requires an open shift (`app_settings.pos.require_open_shift`, default on). POS shift gate + /sales/shifts. |
| Hold/resume orders | ✅ | Migration 0024: `hold_pos_order` (idempotent on client id, snapshot validated against active products/variants, prices not stored, per-outlet cap `pos.max_held_orders`), `resume_held_order` (row lock, resumable once, by any user of the outlet), `cancel_held_order` (audited). Direct writes revoked. POS: "Tahan" in the cart, "Ditahan" sheet; resumed orders are repriced from the current catalogue and unavailable items are reported. |
| Refund/void approval workflow | ✅ | 0023: `request_sale_refund` (any staff with outlet access; quantities reserved while pending; amounts computed server-side as a share of what was paid, rounding absorbed by the completing approval), `approve_sale_refund` / `reject_sale_refund` (owner/admin with outlet access), `process_sale_refund` = manager request+approve. Refund method must be one of the sale's payment methods; only cash refunds create a cash movement, paid from the requester's (else approver's) open shift. Void = whole sale, no prior refunds → status `void`. UI: refund dialog in the sale detail sheet, approve/reject there and on /sales/refunds. |

### Phase 5 – Finance & reports
| Item | Status | Notes |
| --- | --- | --- |
| Expenses | ✅ | 0025: default categories from the spec; `create_expense` (idempotent, owner/admin, central = no outlet, admin limited to assigned outlets, no future dates), `update_expense_details` (category/description/reference/notes only, audited), `void_expense` (reason required, final). Amount/date/location/method are never edited: void and re-enter. Cash-paid expenses write a `cash_movements` 'out' row; void writes the reversing 'in'. `expense_summary` for the page. Direct writes revoked; categories can't be deleted. UI: /expenses with filters, summary cards, create/edit/void dialogs and category management. Attachments: see below. |
| Report calculations | ✅ | 0026 replaces the 0014 functions. Jakarta days; owner = all outlets, admin = assigned outlets (+ central for "all"); cashiers denied. `financial_report` (P&L per the spec formulas: void excluded, returns by approval date, restocked cost taken out of COGS, unrestocked void cost + waste + opname/adjustment write-downs + abnormal chicken waste as inventory losses), `report_timeseries` (day/week/month/year), `sales_breakdown` (product/category/outlet/cashier/payment method/order type), `cash_flow_report` (sale payments, refunds, purchase payments, expenses, by method), `chicken_usage_report`, `dashboard_summary`, `dashboard_snapshot` (scoped widgets). `v_low_stock` dropped (ignored admin scope). |
| Dashboard | ✅ | Period presets (today/yesterday/week/month/year/custom) + outlet filter; 8 summary cards; sales trend, sales vs HPP vs expenses, profit trend, outlet comparison, best sellers, payment methods, chicken part usage; widgets: recent sales/purchases, low stock, chicken stock per location, pending transfers, open shifts. Every chart has a table view; palette validated for CVD/contrast in both themes. |
| Reports page | ✅ | /reports tabs: Laba Rugi (statement, outlet comparison with central expenses shown separately, expenses by category), Penjualan (breakdown by dimension; daily/weekly/monthly/annual), Arus Kas (by source and method), Ayam (usage). Export to Excel, PDF, CSV and print, from the same table data shown on screen. |
| Attachments (purchase invoices, expense receipts) | ✅ | 0035: private bucket `attachments` (PDF/JPG/PNG/WEBP, no API-role policies). Server action checks the role and that the record is visible (RLS), detects the type from the file's bytes, uploads with the service role to `<entity>/<id>/<uuid>.<ext>`, then `set_document_attachment` re-checks access in the database, accepts only that path shape, and audits; on refusal the upload is removed. Viewing = 2-minute signed URL for a path under the record's folder. Replaced files are kept as evidence. Photos over 1.5 MB are shrunk in the browser (≤2000 px JPEG), max 4 MB (Vercel body limit). Paperclip button on Riwayat Pembelian and Pengeluaran rows. |
| Header notifications | ✅ | 0036: `my_notifications()` computes, on each call, what needs the user's attention; nothing is stored. Owner/admin, scoped to outlets and locations they manage: refund/void and opname approvals, transfers in transit to them, draft transfers, low stock (chicken / other), unpaid purchases with amount owed, shifts open over 18 h. Cashier, own records only and no costs: own pending refund requests, own requests decided in the last 24 h, own shift open over 12 h. The bell polls every 60 s (TanStack Query; also on focus, on navigation and when opened); the badge counts items; each links to its page. Links from the payload are restricted to in-app paths. |
| Purchase read scope | ✅ | 0035: purchases, purchase items/payments, chicken purchase details and processing batches/items are readable by owner (all) and admin (assigned outlets + central), matching inventory and the write checks of 0020. |
| Purchase payments | ✅ | 0027: chicken purchases record an amount paid (method + reference) into `purchase_payments`; status is derived from payments, never typed in. `record_purchase_payment` pays outstanding balances later (locked, no overpayment, no future/pre-purchase dates, audited). Backfills a payment for legacy purchases marked paid. Riwayat Pembelian shows the remaining balance with a Bayar action. |
| Purchasing & inventory reports | ✅ | 0028: `purchase_report` (totals, chicken kg/birds/avg price per kg/avg cost per bird, by supplier/location/payment status, chicken purchase list), `chicken_processing_report` (expected vs actual per part, variance, allocated cost, batches), `inventory_valuation_report` (current, moving-average cost, low/out of stock), `inventory_movement_report` (opening → closing per item/location, usage cost), `stock_transfer_report`, `stock_opname_report`, `waste_report`. Same owner/admin scoping as 0026. /reports tabs Pembelian, Ayam (usage + processing) and Persediaan (Nilai Stok, Stok Menipis, Mutasi, Transfer, Opname, Terbuang), all exportable. |

### Phase 6 – Production readiness
| Item | Status |
| --- | --- |
| DB tests (checkout, transfers, purchases, recipes, products, refunds, RLS/HPP confidentiality, role escalation, cashier shifts, refund/void workflow, held orders, expenses, reports, purchase payments, purchasing/inventory reports, stock opname, waste, inventory scoping, users/outlets/settings, unit conversions, checkout charges, opening balances, attachments, purchase read scope, notifications) | ✅ 156 tests |
| Concurrency test with real parallel connections | ✅ 18 tests on PostgreSQL 17 (`tests/concurrency`): competing opening balances, 20 sales for 5 in stock, two outlets in parallel, mixed baskets without deadlocks, waste racing sales, shift close during sales, duplicate transfer receipt, competing dispatches, double refund approval, over-refund requests, competing chicken batches, and duplicate submissions of checkout, expense, held order, waste, opname and refund request. Found and fixed in 0033: simultaneous duplicates got a unique-violation error instead of the replay (now serialised by an advisory lock on the key), and a close that waited for in-flight sales was stamped before them (now `clock_timestamp()`). |
| App tests (`tests/app`, 58) | ✅ POS cart totals and purchase form totals equal the database on random inputs (incl. service/tax rates and the cashier discount cap boundary); cart store; Jakarta day ranges; rupiah/number formatting and parsing; operator error messages; audit diff; form schemas; P&L layout; safe login redirect; notification payload (in-app links only); sidebar menu roles equal every page's server-side role check. Found: settings form accepted >2 decimals the DB refuses (fixed); login `?redirect=` was an open redirect (fixed with `safeRedirectPath`). |
| End-to-end (`tests/e2e`, 35) | ✅ Against `next start` on the production build, without logging in: every page redirects to login without content, forged cookies refused, login page renders, security headers present (added: no framing, nosniff, referrer policy, permissions policy, HSTS, no X-Powered-By), service-role key absent from every browser file. Logged-in browser flows are not automated: they would need test accounts on a live project. |
| README, Supabase setup, Vercel deployment, go-live checklist | ✅ README; `vercel.json` (region `sin1`) |

## Known data issue in the existing demo database

The two demo transfers created before 0017 arrived with `unit_cost = 0`, because the old
dispatch never snapshotted cost. The affected outlet balances therefore carry `average_unit_cost = 0`
(and the two demo sales HPP 0). Re-seeding a fresh database fixes it. On the current one it
would need a one-off correcting adjustment. The rehearsal on 2026-12-17 still found it: Dada and
Paha Atas at both outlet locations (22 pcs) carry `average_unit_cost = 0`.
