# BUILD A PRODUCTION-READY MULTI-OUTLET RESTAURANT POS & INVENTORY MANAGEMENT SYSTEM

## 1. Role & Project Overview

Act as a Senior Full-Stack Software Engineer, Software Architect, Database Architect, and Senior UI/UX Designer.

Build a production-ready web-based Point of Sale (POS), Inventory Management, and Financial Reporting application for an Indonesian Ayam Penyet restaurant business.

The business currently operates two outlets, but the application must support unlimited outlets in the future without major architectural changes.

The application must have a modern, minimal, professional, responsive, intuitive, and user-friendly interface optimized for daily restaurant operations.

Application requirements:

- Application language: Bahasa Indonesia.
- Currency: Indonesian Rupiah (IDR).
- Locale: id-ID.
- Timezone: Asia/Jakarta.
- Multi-outlet architecture.
- Role-based access control.
- Centralized purchasing management.
- Outlet-based sales and inventory.
- Real-time or near-real-time inventory updates.
- Accurate financial reporting.
- Responsive desktop, tablet, and mobile interface.

## 2. Technology Stack

Use the latest stable and mutually compatible versions of:

- Next.js with App Router.
- TypeScript with strict mode.
- React.
- Tailwind CSS.
- Shadcn UI.
- Lucide React.
- Supabase PostgreSQL.
- Supabase Authentication.
- Supabase Row Level Security.
- TanStack Query.
- TanStack Table.
- Zustand for POS cart state.
- React Hook Form.
- Zod validation.
- Recharts.
- date-fns.
- Sonner Toast.
- Excel and PDF export libraries.
- npm package manager.
- Vercel deployment.

Avoid unnecessary dependencies and overengineering.

Use clean architecture, reusable components, modular features, separation of concerns, and maintainable code.

## 3. UI/UX Design System

Use Shadcn Admin as the main dashboard design reference:

https://github.com/satnaing/shadcn-admin

Additional visual references:

- https://ui.shadcn.com/
- https://tailadmin.com/
- https://tabler.io/

Do not blindly copy templates. Build a consistent custom design system using Shadcn UI components.

### Visual Style

- Modern SaaS dashboard.
- Clean and minimal.
- Professional restaurant management interface.
- Generous but efficient whitespace.
- Neutral backgrounds.
- Subtle borders.
- Minimal shadows.
- Consistent spacing and typography.
- Avoid excessive gradients, animations, and decorative elements.
- Use clear visual hierarchy.

### Color Palette

- Primary: Orange #EA580C.
- Primary hover: #C2410C.
- Background: #F8FAFC.
- Surface: #FFFFFF.
- Text primary: #0F172A.
- Text secondary: #64748B.
- Border: #E2E8F0.
- Success: #16A34A.
- Warning: #D97706.
- Danger: #DC2626.

Support light and dark modes.

Use Inter or Geist as the primary font.

### Main Layout

Create a responsive application shell with:

- Collapsible sidebar.
- Grouped navigation.
- Breadcrumb.
- Global outlet switcher.
- User profile dropdown.
- Notifications.
- Theme switcher.
- Mobile navigation drawer.
- Page title and contextual action buttons.

### UX Requirements

- Skeleton loading.
- Empty states.
- Error states.
- Confirmation dialogs.
- Inline form validation.
- Success and error notifications.
- Searchable select components.
- Pagination.
- Sorting.
- Date range filters.
- Responsive data tables.
- Sticky table headers when appropriate.
- Accessible keyboard navigation.
- Touch-friendly POS interface.
- Consistent form layouts.
- Prevent duplicate submissions.
- Preserve unsaved form data when appropriate.
- Clear Indonesian error messages.

Prioritize operational speed over decorative design.

## 4. Role-Based Access Control

Implement three roles:

### OWNER

- Full access to all outlets.
- View consolidated business performance.
- Manage all transactions.
- Manage users, roles, and permissions.
- Manage outlets.
- Manage products and inventory.
- Manage purchasing.
- Manage expenses.
- View financial reports.
- Manage system settings.
- View audit logs.
- Approve sensitive transaction corrections.

### ADMIN

- Manage sales transactions.
- Manage purchasing.
- Manage chicken cutting and stock conversion.
- Manage inventory.
- Manage stock transfers.
- Manage stock adjustments.
- Manage products.
- Manage suppliers.
- Manage expenses.
- View reports.
- Manage outlets.
- Manage cashier users within allowed permissions.
- Cannot modify owner accounts or owner-level security settings.

### CASHIER

- Access POS cashier page only as the main operational page.
- Create sales transactions for assigned outlet.
- View sales history for assigned outlet.
- Print and reprint authorized receipts.
- Open and close cashier shifts.
- Cannot access purchasing.
- Cannot access expenses.
- Cannot access HPP or profit reports.
- Cannot manage products.
- Cannot manage inventory.
- Cannot switch to unauthorized outlets.
- Cannot independently void or refund completed transactions.

Implement authorization at the UI, server, API, and database levels.

Do not rely on hiding navigation menus for security.

Enforce outlet isolation using Supabase RLS policies and server-side permission validation.

## 5. Navigation Structure

### Utama

- Dashboard
- POS Kasir
- Riwayat Penjualan

### Inventory

- Pembelian
  - Pembelian Ayam
  - Pembelian Lainnya
  - Riwayat Pembelian
  - Supplier
- Stok & Inventory
  - Stok Ayam
  - Stok Bahan Baku
  - Transfer Stok
  - Stok Opname
  - Mutasi Stok
- Produk
  - Daftar Produk
  - Kategori Produk
  - Bahan Baku
  - Resep Produk
  - Satuan

### Keuangan

- Pengeluaran
- Laporan

### Pengaturan

- Outlet
- Pengguna
- Pengaturan Sistem
- Audit Log

Render navigation dynamically based on role permissions.

## 6. Dashboard Module

Create an executive dashboard for owner and admin.

### Dashboard Summary Cards

- Penjualan Hari Ini.
- Penjualan Bulan Ini.
- Total Transaksi.
- Total Pembelian.
- Total Pengeluaran Operasional.
- Laba Kotor.
- Estimasi Laba Bersih.
- Rata-rata Nilai Transaksi.

### Charts

- Sales trends.
- Sales comparison between outlets.
- Revenue versus COGS versus expenses.
- Best-selling products.
- Payment method distribution.
- Chicken stock usage.
- Daily and monthly profit trends.

### Additional Widgets

- Recent sales transactions.
- Recent purchase transactions.
- Low-stock alerts.
- Chicken stock availability per outlet.
- Pending stock transfers.
- Cashier shift status.

### Filters

- Today.
- Yesterday.
- This week.
- This month.
- This year.
- Custom date range.
- All outlets.
- Specific outlet.

All dashboard values must be calculated from actual database transactions, not hardcoded mock data.

## 7. POS Cashier Module

Create a dedicated POS interface optimized for fast transactions and touchscreens.

### Desktop Layout

Left section:

- Product search.
- Product category tabs.
- Product card grid.
- Product image.
- Product name.
- Selling price.
- Available stock.
- Out-of-stock indicator.

Right section:

- Shopping cart.
- Quantity controls.
- Item notes.
- Order notes.
- Subtotal.
- Discount.
- Optional tax and service charge.
- Grand total.
- Payment button.

### Mobile Layout

- Responsive product grid.
- Sticky cart summary.
- Cart drawer or bottom sheet.
- Full-screen payment dialog.

### Order Types

- Makan di Tempat.
- Bungkus.
- Delivery.

Optional table number for dine-in orders.

### Payment Methods

- Tunai.
- QRIS.
- Transfer Bank.
- Debit.
- Other configurable methods.

Initially, QRIS and bank transfers are recorded manually. Do not require payment gateway integration.

### Payment Process

- Calculate subtotal.
- Apply authorized discounts.
- Calculate grand total.
- Input cash received.
- Calculate change automatically.
- Validate payment.
- Validate stock availability.
- Save transaction.
- Deduct inventory based on product recipes.
- Generate receipt.
- Reset cart after successful payment.

Support thermal receipt layouts for 58mm and 80mm printers using browser printing.

Receipt must include:

- Restaurant name.
- Outlet name.
- Outlet address.
- Invoice number.
- Date and time.
- Cashier name.
- Order type.
- Purchased items.
- Quantity and price.
- Discount.
- Grand total.
- Payment method.
- Cash received.
- Change.
- Footer message.

### Additional Features

- Hold and resume orders.
- Transaction history.
- Receipt reprint.
- Cashier shift management.
- Opening cash balance.
- Closing cash balance.
- Cash reconciliation.
- Refund and void approval workflow.

Prevent overselling and duplicate checkout.

Use an atomic database transaction for sales, payment records, inventory deductions, and inventory movement records.

## 8. Chicken Purchasing Module

This is a critical business module.

Only owner and admin can access this module.

The business purchases whole chickens measured in kilograms and number of chickens, then converts them into individual chicken parts.

### Purchase Form

Include:

- Purchase invoice number.
- Purchase date.
- Supplier.
- Receiving location.
- Total chicken weight in kilograms.
- Total number of whole chickens.
- Pricing method: per kilogram, per chicken, or manual total.
- Purchase price.
- Additional purchase costs.
- Purchase discount.
- Total purchase cost.
- Payment method.
- Payment status.
- Notes.
- Optional invoice attachment.

Calculate:

- Average weight per chicken.
- Average purchase cost per chicken.
- Total purchase cost.

### Default Chicken Cutting Configuration

Create a configurable default cutting template.

For one whole chicken:

| Chicken Part | Default Quantity |
| ------------ | ---------------: |
| Dada         |            4 pcs |
| Paha Bawah   |            2 pcs |
| Paha Atas    |            2 pcs |
| Sayap        |            2 pcs |
| Kepala       |            1 pcs |
| Ceker        |            2 pcs |
| Ati Ampela   |            1 pcs |

Default total output: 14 pieces per chicken.

Treat Ati Ampela as one combined inventory unit.

Do not override these business-defined cutting quantities based on conventional chicken cutting standards.

### Cutting Configuration Settings

Owner and admin must be able to:

- Change default cutting quantities.
- Add chicken part types.
- Activate or deactivate chicken part types.
- Configure cost allocation weights.
- Create different cutting templates if necessary.

Changing the default configuration must not modify historical transactions.

### Actual Daily Cutting Result

When purchasing or processing chickens:

1. Enter the number of whole chickens.
2. Load the active cutting template.
3. Calculate expected output automatically.
4. Allow editing the actual output quantity for each chicken part.
5. Display expected versus actual output.
6. Record damaged parts, missing parts, waste, or additional output.
7. Save the actual cutting result.
8. Generate inventory movements.

Formula:

Expected part quantity = Number of chickens processed × Default part quantity.

Actual quantities must be editable independently.

For example, 10 chickens using the default template:

- Dada: 40 pcs.
- Paha Bawah: 20 pcs.
- Paha Atas: 20 pcs.
- Sayap: 20 pcs.
- Kepala: 10 pcs.
- Ceker: 20 pcs.
- Ati Ampela: 10 pcs.

Total expected output: 140 pcs.

### Chicken Processing Workflow

Support two workflows:

1. Purchase whole chickens and process them immediately.
2. Purchase whole chickens into inventory and process them later, including partial batches.

Maintain raw chicken batch information, including original weight and number of chickens.

When processing:

- Deduct whole chicken inventory.
- Deduct the associated raw chicken cost.
- Add actual chicken part inventory.
- Record processing waste.
- Prevent processing more chickens than available.
- Preserve traceability between purchases and cutting batches.
- Prevent double counting whole chickens and processed chicken parts.

### Chicken Cost Allocation

Do not divide the total chicken cost equally across all parts by default.

Implement configurable weighted cost allocation.

Example allocation weights for initial demonstration only:

- Dada: 1.5.
- Paha Bawah: 1.2.
- Paha Atas: 1.3.
- Sayap: 0.8.
- Kepala: 0.3.
- Ceker: 0.3.
- Ati Ampela: 0.7.

Formula:

Total weighted output = SUM(actual quantity × allocation weight).

Allocated unit cost = Allocatable batch cost × part allocation weight / total weighted output.

Allow owner or admin to configure allocation weights.

Ensure the sum of allocated inventory costs plus recognized abnormal waste costs equals the original processed batch cost.

Use appropriate decimal precision and handle rounding differences.

Preserve historical cost allocation records.

## 9. Other Purchasing Module

Create purchasing management for other restaurant ingredients and operational supplies.

Examples:

- Beras.
- Minyak goreng.
- Cabai.
- Bawang.
- Tahu.
- Tempe.
- Kol.
- Timun.
- Tepung.
- Bumbu.
- Minuman.
- Kemasan.
- Gas LPG.

### Features

- Supplier management.
- Purchase invoice.
- Multiple purchase items.
- Purchase quantity.
- Purchase unit.
- Base inventory unit.
- Unit conversion.
- Unit purchase price.
- Discount.
- Additional costs.
- Total cost.
- Receiving location.
- Payment status.
- Purchase notes.
- Purchase attachments.

### Unit Conversion

Support:

- Kilogram to gram.
- Liter to milliliter.
- Pack to pcs.
- Dus to pcs.
- Configurable conversion factors.

Store inventory in a consistent base unit.

Purchasing stock must automatically increase inventory after confirmation.

Distinguish inventory purchases from direct operational expenses to prevent double counting.

## 10. Inventory Management

Maintain independent inventory balances for each outlet and optional central warehouse.

Inventory item types:

- Whole chicken.
- Chicken parts.
- Raw ingredients.
- Beverages.
- Packaging.
- Finished products where applicable.
- Operational supplies.

### Inventory Features

- Current stock.
- Stock by location.
- Available stock.
- Minimum stock threshold.
- Stock valuation.
- Stock movement history.
- Batch tracking.
- Expiration date where applicable.
- Low-stock alerts.
- Out-of-stock alerts.

Use a perpetual moving weighted-average inventory costing method.

Maintain batch traceability for chicken processing and optional expiry management.

Inventory balances must not be directly editable without a corresponding inventory movement.

### Inventory Movement Types

- Purchase.
- Chicken processing input.
- Chicken processing output.
- Sales deduction.
- Sales return.
- Transfer out.
- Transfer in.
- Stock adjustment.
- Stock opname.
- Waste.
- Opening balance.

Each movement must include:

- Inventory item.
- Location.
- Movement type.
- Quantity.
- Unit cost.
- Reference transaction.
- User.
- Timestamp.
- Notes.

## 11. Multi-Outlet Stock Transfer

Create stock transfer management between:

- Central warehouse and outlet.
- Outlet and central warehouse.
- Outlet and another outlet.

### Transfer Form

- Source location.
- Destination location.
- Transfer date.
- Multiple inventory items.
- Quantity.
- Notes.
- Responsible user.

### Transfer Status

- Draft.
- In Transit.
- Received.
- Cancelled.

When dispatched:

- Deduct source available inventory.
- Record in-transit inventory.

When received:

- Add actual received quantity to destination inventory.
- Record discrepancies if applicable.
- Preserve transferred inventory cost.

Prevent duplicate receipt and negative stock.

Stock transfers must not be counted as purchases, sales, or business expenses.

## 12. Stock Opname & Waste Management

Create stock opname functionality per outlet.

Include:

- Stock opname date.
- System quantity.
- Actual physical quantity.
- Difference.
- Difference value.
- Adjustment reason.
- Responsible user.
- Approval status.

Create waste recording for:

- Ayam rusak.
- Ayam basi.
- Ayam tidak terjual.
- Bahan baku rusak.
- Kesalahan produksi.
- Other reasons.

Approved adjustments must generate inventory movements and appropriate financial records.

Do not silently delete inventory.

## 13. Product Management

Separate sellable products from inventory ingredients.

### Product Categories

- Paket Ayam Penyet.
- Ayam Satuan.
- Lauk Tambahan.
- Nasi.
- Sambal.
- Minuman.
- Other configurable categories.

### Product Fields

- Product name.
- SKU.
- Optional barcode.
- Category.
- Product image.
- Description.
- Selling price.
- Optional outlet-specific selling price.
- Active status.
- Outlet availability.
- Recipe.
- Estimated HPP.
- Estimated gross margin.

### Product Recipe / Bill of Materials

Each sellable product can contain multiple inventory ingredients.

Example:

Product: Paket Ayam Penyet Dada.

Recipe:

- Dada ayam: 1 pcs.
- Beras: 100 gram.
- Sambal: 30 gram.
- Kol: 20 gram.
- Timun: 20 gram.
- Minyak goreng: configurable quantity.
- Packaging: conditional for takeaway orders.

All recipe quantities are configurable examples.

When a product is sold, automatically deduct inventory according to its recipe and quantity sold.

Calculate estimated HPP from current ingredient costs.

Store actual HPP snapshots at the time of sale.

Support:

- Single-item products.
- Bundle products.
- Product variants.
- Additional toppings.
- Optional ingredients.
- Conditional ingredients based on order type.

For product variants such as Dada, Paha Atas, and Paha Bawah, use the correct inventory part for each variant.

Prevent stock deductions from incorrect chicken part categories.

## 14. Expense Management

Only owner and admin can manage expenses.

### Expense Categories

- Gaji Karyawan.
- Listrik.
- Air.
- Internet.
- Sewa Tempat.
- Transportasi.
- Kebersihan.
- Perawatan Peralatan.
- Marketing.
- Biaya Administrasi.
- Biaya Operasional Lainnya.

### Expense Fields

- Expense date.
- Outlet or central business location.
- Category.
- Description.
- Amount.
- Payment method.
- Reference number.
- Attachment.
- Notes.
- Created by.

Support centralized and outlet-specific expenses.

Do not classify inventory purchases as operational expenses when they are already included in inventory valuation and COGS.

## 15. Reports Module

Create comprehensive reports with date range and outlet filters.

### Sales Reports

- Daily sales.
- Weekly sales.
- Monthly sales.
- Annual sales.
- Sales by outlet.
- Sales by cashier.
- Sales by product.
- Sales by category.
- Sales by payment method.
- Sales by order type.
- Best-selling products.

### Purchasing Reports

- Chicken purchases.
- Other purchases.
- Purchases by supplier.
- Purchases by location.
- Total chicken weight.
- Total chickens purchased.
- Average purchase price per kilogram.
- Average purchase cost per chicken.
- Purchase payment status.

### Chicken Processing Reports

- Number of chickens processed.
- Expected cutting output.
- Actual cutting output.
- Cutting variance.
- Waste.
- Chicken part production cost.
- Chicken part usage.
- Remaining chicken part stock.

### Inventory Reports

- Current stock.
- Stock valuation.
- Stock movements.
- Stock transfers.
- Stock opname.
- Waste reports.
- Low-stock reports.
- Stock usage by outlet.

### Financial Reports

- Revenue.
- Sales discounts.
- Sales returns.
- Net sales.
- Cost of goods sold.
- Gross profit.
- Operational expenses.
- Recognized inventory losses.
- Estimated operating profit.
- Cash flow summary.
- Profit comparison between outlets.

Use the following formulas:

Net Sales = Gross Sales - Discounts - Sales Returns.

Gross Profit = Net Sales - COGS.

Estimated Operating Profit = Gross Profit - Operating Expenses - Separately Recognized Inventory Losses.

Avoid counting inventory losses twice if they have already been included in COGS.

Cash flow must use actual cash inflows and outflows rather than profit calculations.

Do not treat all purchases as COGS immediately.

COGS must be calculated based on inventory consumed in completed sales.

Support export to:

- Excel.
- PDF.
- CSV.
- Print-friendly reports.

## 16. Outlet Management

Create an outlet management module.

Outlet fields:

- Outlet code.
- Outlet name.
- Address.
- Phone number.
- Operating hours.
- Receipt configuration.
- Active status.

Create two initial demo outlets:

- Outlet 1.
- Outlet 2.

Support adding unlimited outlets.

Support an optional central warehouse or central kitchen location.

Keep all outlet-specific transactions and inventory properly isolated.

## 17. User Management

Create user management using Supabase Authentication.

User fields:

- Full name.
- Username or email.
- Phone number.
- Role.
- Assigned outlet or outlets.
- Active status.
- Last login.

Features:

- Create user.
- Edit user.
- Reset password.
- Activate or deactivate user.
- Assign outlet.
- Assign role.
- View user activity.

Cashiers must only access assigned outlets.

Do not store plain-text passwords.

Do not expose service-role credentials to the client.

## 18. Database Architecture

Design a normalized PostgreSQL database with proper foreign keys, constraints, indexes, timestamps, and transaction integrity.

Suggested tables:

### Master Data

- profiles
- roles
- permissions
- role_permissions
- user_outlets
- outlets
- inventory_locations
- suppliers
- categories
- units
- unit_conversions
- inventory_items
- products
- product_variants
- product_outlet_prices
- product_recipes
- product_recipe_items

### Purchasing

- purchases
- purchase_items
- purchase_payments
- chicken_purchase_details
- chicken_cutting_templates
- chicken_cutting_template_items
- chicken_processing_batches
- chicken_processing_items

### Inventory

- inventory_batches
- inventory_balances
- inventory_movements
- stock_transfers
- stock_transfer_items
- stock_opnames
- stock_opname_items
- inventory_wastes

### Sales

- sales
- sale_items
- sale_item_ingredients
- sale_payments
- sale_refunds
- sale_refund_items
- cashier_shifts
- held_orders

### Finance & Settings

- expense_categories
- expenses
- cash_movements
- payment_methods
- app_settings
- audit_logs

Adjust the schema where necessary to maintain consistency and avoid redundant data.

Use UUID primary keys.

Use numeric or decimal types for money, quantities, and cost calculations. Do not use floating-point types for financial values.

Add indexes for outlet IDs, transaction dates, statuses, inventory references, and commonly filtered columns.

Use database migrations and seed files.

Provide an ERD using Mermaid.

## 19. Transaction Integrity & Business Rules

Implement the following rules:

- No negative inventory.
- No duplicate transaction numbers.
- No duplicate checkout.
- No unauthorized outlet access.
- No direct deletion of finalized transactions.
- No modification of historical HPP snapshots.
- No duplicate stock transfer receipt.
- No double processing of chicken inventory.
- No double counting of expenses and purchases.
- No hardcoded financial dashboard values.
- No client-side-only authorization.

Use atomic PostgreSQL transactions or secured database RPC functions for critical workflows.

Use row-level locking or equivalent concurrency protection to prevent race conditions when multiple cashiers sell the same inventory simultaneously.

Use idempotency keys for critical transaction submissions.

Use reversal transactions for approved cancellations and corrections.

Maintain a complete audit trail for sensitive actions.

## 20. Security Requirements

Implement:

- Supabase Authentication.
- Row Level Security.
- Role-based authorization.
- Outlet-based authorization.
- Server-side input validation.
- Secure server actions or API routes.
- Secure session handling.
- Protected routes.
- Safe error responses.
- Rate limiting for sensitive operations where appropriate.
- Secure environment variables.
- Audit logging.
- Restricted access to financial information.

Cashiers must not be able to retrieve purchase prices, ingredient HPP, or profit information through direct API requests.

## 21. Project Structure

Use a scalable feature-based architecture.

Suggested structure:

```text
src/
  app/
    (auth)/
    (dashboard)/
    (pos)/
    api/
  components/
    ui/
    layout/
    shared/
  features/
    auth/
    dashboard/
    pos/
    sales/
    purchases/
    chicken-processing/
    inventory/
    stock-transfer/
    stock-opname/
    products/
    expenses/
    reports/
    outlets/
    users/
    settings/
  hooks/
  lib/
    supabase/
    auth/
    utils/
    validations/
  services/
  stores/
  types/
supabase/
  migrations/
  seed.sql
public/
docs/
```

Create reusable components for:

- Data tables.
- Currency inputs.
- Quantity inputs.
- Date range filters.
- Outlet selectors.
- Status badges.
- Summary cards.
- Confirmation dialogs.
- Form fields.
- Receipt printing.
- Report filters.
- Export actions.

## 22. Testing Requirements

Implement meaningful tests for:

- Chicken cutting conversion.
- Actual cutting quantity overrides.
- Partial chicken processing.
- Weighted chicken cost allocation.
- Unit conversions.
- Moving weighted-average inventory cost.
- Product recipe stock deduction.
- Sales checkout.
- Concurrent sales.
- Stock transfers.
- Refund and void transactions.
- Expense calculations.
- Financial reports.
- Role permissions.
- Outlet isolation.
- Cashier restrictions.

Test both successful and failed scenarios.

## 23. Implementation Phases

Implement the application incrementally.

### Phase 1: Foundation

- Project initialization.
- Architecture.
- Design system.
- Database schema.
- Supabase setup.
- Authentication.
- Role permissions.
- Application layout.
- Outlet management.

### Phase 2: Master Data & Purchasing

- Suppliers.
- Categories.
- Units.
- Inventory items.
- Chicken purchasing.
- Chicken cutting configuration.
- Chicken processing.
- Other purchasing.

### Phase 3: Inventory

- Inventory balances.
- Inventory movements.
- Stock transfer.
- Stock opname.
- Waste management.
- Inventory costing.

### Phase 4: Products & POS

- Product management.
- Recipes.
- Product variants.
- POS interface.
- Payment process.
- Receipt printing.
- Cashier shifts.
- Sales history.
- Refund and void workflow.

### Phase 5: Finance & Reports

- Expenses.
- Dashboard.
- Sales reports.
- Purchasing reports.
- Inventory reports.
- Financial reports.
- Excel and PDF exports.

### Phase 6: Production Readiness

- Security review.
- RLS testing.
- Transaction integrity testing.
- Performance optimization.
- Responsive testing.
- Accessibility review.
- Error handling.
- Documentation.
- Deployment configuration.

## 24. Required Deliverables

Provide:

- Complete working source code.
- Database schema.
- SQL migrations.
- RLS policies.
- Database seed data.
- ERD.
- Environment variable example file.
- Authentication setup.
- Functional application modules.
- Reusable UI components.
- Responsive interface.
- Automated tests.
- README.md.
- Local development instructions.
- Supabase configuration instructions.
- Vercel deployment instructions.

Create demo data for two outlets, sample products, suppliers, chicken purchases, ingredients, and sales.

Clearly separate demo data from production data.

## 25. Final Instructions

Before implementation:

1. Analyze all business requirements.
2. Inspect the existing repository if available.
3. Identify critical business assumptions.
4. Design the database and inventory transaction model.
5. Create an implementation plan in docs/IMPLEMENTATION_PLAN.md.
6. Create the ERD.
7. Start implementation following the defined phases.

Do not stop after creating a project plan.

Proceed with actual implementation.

Do not create only static UI mockups.

Do not use fake buttons or placeholder functionality for completed modules.

Connect all completed modules to the actual database.

If Supabase credentials are unavailable, prepare migrations, environment configuration, and integration code without claiming the database connection has been tested.

Use reasonable configurable defaults for non-critical requirements.

Ask for clarification only when a missing requirement would materially affect business correctness.

After each implementation phase, run lint, type checking, relevant tests, and production build checks.

Fix discovered errors before proceeding.

Prioritize data integrity, security, maintainability, operational speed, and excellent user experience.

The final result must be a functional, scalable, production-ready multi-outlet restaurant POS and inventory management system.
