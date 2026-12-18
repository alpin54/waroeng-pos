# Production Deployment Guide - Ayam Penyet POS

**Last Updated:** 2026-12-18  
**Status:** Ready for Production  
**Target:** Vercel + Supabase (same project, upgrade from demo)

---

## 📋 Pre-Deployment Checklist

- [ ] Zero-cost inventory cleanup completed (22 pcs deleted)
- [ ] All migrations applied to live Supabase (0001–0036)
- [ ] Environment variables configured
- [ ] Vercel project connected to GitHub
- [ ] Domain configured (optional but recommended)
- [ ] Database backup created
- [ ] Team trained on POS workflows

---

## 🚀 Step 1: Environment Variables Setup

### 1.1 Get Supabase Credentials

1. Go to https://supabase.com → Your Project
2. Navigate to **Settings → API**
3. Copy:
   - `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon public key` → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
4. Go to **Settings → Database → Connection String** (URI format)
5. Copy the connection string (we'll use the anon key instead, as the app uses client-side auth)

### 1.2 Create `.env.production.local` Locally

```bash
# Supabase (get from above)
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key-here

# App Config
NEXT_PUBLIC_APP_NAME=Ayam Penyet
NEXT_PUBLIC_APP_VERSION=1.0.0
NODE_ENV=production
```

**Security Notes:**
- Never commit `.env.production.local` to git
- The anon key is public (for client-side auth)
- Server-side operations use RLS (Row-Level Security)
- Service role key stays only in Supabase dashboard (never in code)

---

## 🌐 Step 2: Vercel Deployment

### 2.1 Connect GitHub Repository

1. Go to https://vercel.com
2. Click **Add New → Project**
3. Select your GitHub repository (ayam-penyet)
4. Vercel auto-detects Next.js

### 2.2 Configure Environment Variables in Vercel

1. In Vercel Project Settings → **Environment Variables**
2. Add:
   ```
   NEXT_PUBLIC_SUPABASE_URL = https://your-project.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY = your-anon-key
   ```
3. **Important:** Select scope: **Production, Preview, Development**

### 2.3 Deploy

1. Click **Deploy**
2. Wait for build to complete (~2–3 min)
3. Vercel provides a production URL: `https://ayam-penyet.vercel.app` (or your domain)

### 2.4 Configure Custom Domain (Optional)

1. In Vercel → **Settings → Domains**
2. Add your domain (e.g., `pos.ayampenyet.com`)
3. Update DNS records as instructed

---

## 🔒 Step 3: Security Verification

Run these checks to ensure production is secure:

### 3.1 Check Security Headers

```bash
curl -I https://your-vercel-url.vercel.app

# Should show:
# X-Frame-Options: DENY
# X-Content-Type-Options: nosniff
# Strict-Transport-Security: max-age=63072000
# Content-Security-Policy: frame-ancestors 'none'
```

### 3.2 Verify Service Role Key is NOT in Browser

1. Open DevTools (F12) → **Sources** or **Network**
2. Check all JS files: service role key should NOT appear
3. `anon key` is OK (it's public for client-side auth)

### 3.3 Test RLS Policies

1. Login as **Cashier** at `/login`
2. Try to access `/dashboard` or admin pages → should redirect to `/pos` or deny access
3. Try to access another outlet's data via browser console → should fail with 403

### 3.4 Test Database Connection

Go to `/dashboard` → check if data loads (this validates Supabase connection)

---

## 📊 Step 4: Database Verification

### 4.1 Verify Migrations

In Supabase SQL Editor, run:

```sql
-- Check all migrations are applied
SELECT migration, executed_at FROM _prisma_migrations ORDER BY executed_at DESC LIMIT 10;

-- Should show 0036_notifications at the top (or closest to current date)
```

### 4.2 Verify Demo Data is Cleaned

```sql
-- Should return 0
SELECT COUNT(*) as zero_cost_items
FROM inventory_balances
WHERE quantity_on_hand > 0 AND average_unit_cost = 0;

-- Should return > 0 (you have real data now)
SELECT COUNT(*) as total_outlets FROM outlets;
SELECT COUNT(*) as total_products FROM products;
```

### 4.3 Enable Backups

In Supabase → **Settings → Backups**

1. Enable **Daily Backups**
2. Set retention to **30 days**
3. Test restore: download a backup to verify it works

---

## ✅ Step 5: Go-Live Pre-Launch Checklist

### 5.1 Authentication & Access Control

- [ ] Login page loads at `/login`
- [ ] Login with valid credentials works
- [ ] Invalid credentials rejected
- [ ] Session persists across page refresh
- [ ] Logout clears session
- [ ] Unauthenticated users redirected to login
- [ ] Cashier cannot access admin pages
- [ ] Admin can access all assigned outlets
- [ ] Owner can access all outlets

### 5.2 POS Cashier Workflow

- [ ] Open cashier shift (`/sales/shifts`)
- [ ] Add product to cart
- [ ] Modify quantity and discount
- [ ] View subtotal, grand total, change
- [ ] Process payment (cash, QRIS manual, transfer)
- [ ] Verify stock was deducted
- [ ] Print receipt (58mm & 80mm formats)
- [ ] Receipt shows all details (items, qty, price, total, change, payment method)
- [ ] Refund request works (cashier request → admin approve)
- [ ] Close shift: verify opening cash, closing cash, cash difference

### 5.3 Purchasing

- [ ] Create chicken purchase
- [ ] Enter pricing method (per kg / per chicken / manual)
- [ ] Calculate total correctly
- [ ] Chicken inventory updated
- [ ] Create other purchase (ingredients)
- [ ] Unit conversion works (kg → grams, etc.)
- [ ] Ingredient inventory updated
- [ ] Payment partial/paid status updates correctly

### 5.4 Inventory Management

- [ ] View stock levels by outlet
- [ ] Stock transfer between outlets works
- [ ] Transfer status progresses: Draft → In Transit → Received
- [ ] Stock opname: draft → submit → approve updates inventory
- [ ] Waste recording deducts stock
- [ ] Opening balance: creates movements, calculates cost

### 5.5 Reports & Financial

- [ ] Dashboard loads, shows KPIs
- [ ] Sales report: filters by date, outlet, product
- [ ] Financial report: shows revenue, COGS, profit
- [ ] Purchasing report: shows totals by supplier
- [ ] Inventory report: shows current stock, valuation
- [ ] Export to Excel works
- [ ] Export to PDF works

### 5.6 Multi-Outlet Operations

- [ ] Admin assigned to 2 outlets sees both in switcher
- [ ] Cashier sees only assigned outlet
- [ ] Stock transfer between outlets works
- [ ] Reports filter correctly per outlet
- [ ] Outlet-specific prices work

### 5.7 Data Integrity

- [ ] No negative stock anywhere
- [ ] No duplicate transactions (checkout idempotency)
- [ ] HPP calculation correct (weighted average)
- [ ] Profit calculation correct (Net Sales - COGS)
- [ ] Stock movements audited (view history)
- [ ] Attachments (receipts) can be uploaded and viewed

---

## 📱 Step 6: Team Training & Rollout

### 6.1 Train Admin/Manager

**Duration:** 1–2 hours

Topics:
- Dashboard overview & KPIs
- Purchasing workflows (chicken & ingredients)
- Inventory management (transfers, opname, adjustments)
- Reports & financial analysis
- User & outlet management
- Settings configuration

### 6.2 Train Cashiers

**Duration:** 30–60 minutes

Topics:
- Login & session management
- POS workflow: add products, qty, discount
- Payment methods (cash, QRIS, transfer)
- Receipt printing
- Refund requests
- Shift open/close & cash reconciliation
- Error handling (insufficient stock, etc.)

### 6.3 Dry Run (1–2 days before go-live)

- [ ] Run actual POS transactions with real users
- [ ] Process refunds & voids
- [ ] Close shifts
- [ ] Print receipts on actual printers
- [ ] Generate reports
- [ ] Collect feedback & fix issues

### 6.4 Go-Live Day

- [ ] All staff present & trained
- [ ] Database backup created
- [ ] Monitoring alerts configured
- [ ] Support contact available (you!)
- [ ] Gradual rollout: test with low traffic first
- [ ] Monitor for errors (Supabase logs, Vercel errors)

---

## 🛡️ Step 7: Post-Launch Monitoring

### 7.1 Daily Checks (First Week)

```sql
-- Check for errors
SELECT COUNT(*) FROM audit_logs WHERE action LIKE 'error%' AND created_at > now() - interval '24 hours';

-- Check for failed transactions
SELECT COUNT(*) FROM sales WHERE status = 'failed';

-- Check inventory integrity
SELECT COUNT(*) FROM inventory_balances WHERE quantity_on_hand < 0;

-- Check for duplicate submissions (should be 0 if idempotency works)
SELECT COUNT(*) FROM sales WHERE id IN (
  SELECT id FROM sales GROUP BY idempotency_key HAVING COUNT(*) > 1
);
```

### 7.2 Set Up Alerts

**In Supabase:**

1. Go to **Database → Functions → Webhooks**
2. Create webhook for critical events:
   - Database connection errors
   - RLS policy violations (403s)
   - Negative inventory (auto-trigger)

**In Vercel:**

1. Go to **Settings → Integrations**
2. Add monitoring tool (optional: Sentry, LogRocket, etc.)
3. Configure alerts for 5xx errors

### 7.3 Weekly Tasks (After First Week)

- [ ] Review transaction volume (sales, purchases)
- [ ] Check inventory accuracy (physical count vs. system)
- [ ] Review financial reports (sales, costs, profit margins)
- [ ] Verify backups are running
- [ ] Monitor database performance (Supabase dashboard)
- [ ] Address user feedback & issues

### 7.4 Troubleshooting Quick Ref

| Issue | Cause | Fix |
|-------|-------|-----|
| "Sesi tidak valid" | Session expired | User logs in again |
| Checkout fails | Insufficient stock | Check real-time stock |
| Receipt doesn't print | Printer offline/misconfigured | Test print settings |
| Slow dashboard | Too many transactions | Archive old data or optimize queries |
| Duplicate transactions | Idempotency key collision | Very rare; contact support |
| Negative stock | Race condition in concurrent sales | Should NOT happen (0033 fix) |

---

## 📞 Support & Escalation

If issues occur:

1. **Check Supabase Logs:** Dashboard → Logs → Recent errors
2. **Check Vercel Logs:** Project → Deployments → View build/runtime logs
3. **Database Health:** Supabase → Health dashboard
4. **Roll Back (if critical):** Vercel → Deployments → Redeploy previous version

---

## 🎉 You're Live!

Congratulations! Ayam Penyet POS is now in production.

**Key Contacts:**
- Supabase Support: https://supabase.com/support
- Vercel Support: https://vercel.com/support
- Your App: `https://your-vercel-url.vercel.app`

**Next Steps:**
- Monitor transactions daily (first week)
- Collect user feedback
- Plan Phase 2 features (if any)
- Scale infrastructure as needed

---

**Questions?** Reach out to the development team or refer to the README.md for technical details.
