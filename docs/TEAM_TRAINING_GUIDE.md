# Team Training Guide - Ayam Penyet POS

**Duration:** Admin 2h + Cashier 1h  
**Prerequisites:** Basic computer skills  
**Last Updated:** 2026-12-18

---

## 👥 Admin Training (Manager/Owner)

### Part 1: Dashboard & Overview (20 min)

**Goal:** Understand business KPIs at a glance

**Screen:** Home → Dashboard

**Key Metrics:**
- **Penjualan Hari Ini** (Today's Sales): Total revenue today
- **Penjualan Bulan Ini** (This Month's Sales): Monthly revenue
- **Total Transaksi** (Total Transactions): # of orders
- **Laba Kotor** (Gross Profit): Net Sales - COGS
- **Estimasi Laba Bersih** (Estimated Net Profit): After operating expenses

**Actions:**
1. Filter by date range (top right: Hari Ini / Bulan Ini / Custom)
2. Filter by outlet (all outlets vs. specific one)
3. Click charts to drill down into details
4. Scroll to see recent transactions & low-stock alerts

**Exercise:**
- [ ] View today's sales
- [ ] Switch to "Bulan Ini" (this month)
- [ ] Switch outlet to Outlet 2
- [ ] Check if gross profit calculation makes sense

---

### Part 2: Purchasing Workflows (45 min)

#### A. Chicken Purchasing

**Screen:** Inventory → Pembelian → Pembelian Ayam

**Step-by-Step:**

1. **Click "Pembelian Baru" button**
2. **Fill in:**
   - Tanggal (Date)
   - Supplier (dropdown)
   - Lokasi Penerimaan (Outlet 1, Outlet 2, or Gudang Pusat)
   - Total Berat (kg) or Jumlah Ayam (ekor)
   - Harga (per kg, per chicken, or manual total)
   - Biaya Tambahan (optional: delivery, labor)
   - Diskon (if any)
3. **System calculates:** Total Harga Beli
4. **Choose payment method:** Tunai, Transfer, QRIS
5. **Click "Simpan"**
6. **Verify:** Chicken inventory increased at that location

**Chicken Cutting (if immediate processing):**
- After purchase, system shows "Proses Ayam" button
- Cuts whole chicken into parts (Dada, Paha, Sayap, etc.)
- Shows expected vs actual quantities
- Allocates cost to each part using weighted allocation

**Exercise:**
- [ ] Create chicken purchase for Outlet 1 (10 kg, IDR 250.000)
- [ ] Verify stock updated
- [ ] Process chicken parts immediately
- [ ] Check inventory_items now shows Dada, Paha, etc.

#### B. Other Ingredient Purchasing

**Screen:** Inventory → Pembelian → Pembelian Lainnya

**Step-by-Step:**

1. **Click "Pembelian Baru"**
2. **Fill in:**
   - Tanggal, Supplier, Lokasi Penerimaan
   - Add items (line by line):
     - Barang (dropdown: Beras, Minyak, Cabai, etc.)
     - Quantity
     - Satuan (kg, liter, pcs, dll)
     - Harga per Satuan
     - Diskon per item (optional)
   - Total Diskon Faktur (invoice-level discount)
   - Jumlah Dibayar (payment amount)
3. **Click "Simpan"**
4. **Verify:** Each ingredient stock increased

**Unit Conversion:**
- If you buy "5 bags of 25kg rice" → system converts to base unit (kg)
- Shows conversion in parentheses

**Exercise:**
- [ ] Create purchase: Beras (100kg @ IDR 12.000/kg), Minyak (10L @ IDR 15.000/L)
- [ ] Apply 5% invoice discount
- [ ] Verify stock updated in correct units

#### C. Tracking Payments

**Screen:** Purchases → Riwayat Pembelian

**View:**
- Invoice #, Date, Supplier, Total, Paid Amount, Status
- Statuses: Unpaid (Belum Lunas) / Partial (Sebagian) / Paid (Lunas)
- Filter by payment status
- Click row to view details & upload receipt/invoice

**Actions:**
- [ ] Click "Bayar" to record partial payment
- [ ] Upload invoice attachment (PDF/JPG)
- [ ] Mark as fully paid when done

---

### Part 3: Inventory Management (45 min)

#### A. Stock Transfers

**Screen:** Inventory → Stok & Inventory → Transfer Stok

**Use Case:** Move stock between outlets (e.g., Outlet 1 → Outlet 2)

**Step-by-Step:**

1. **Click "Transfer Baru"**
2. **Fill in:**
   - Tanggal Transfer
   - Lokasi Asal (from: e.g., Outlet 1)
   - Lokasi Tujuan (to: e.g., Outlet 2)
   - Add items: Barang, Jumlah
3. **Click "Simpan"** → Status = "Draft"
4. **Click "Kirim"** → Status = "In Transit"
5. **At destination:** Click "Terima" → Status = "Received"
   - Can confirm received qty (verify no damage)

**Exercise:**
- [ ] Transfer 50kg Beras from Outlet 1 to Outlet 2
- [ ] Verify "In Transit" status
- [ ] Receive at Outlet 2
- [ ] Check stock decreased at Outlet 1, increased at Outlet 2

#### B. Stock Opname (Physical Inventory Count)

**Screen:** Inventory → Stok & Inventory → Stok Opname

**Use Case:** Verify system stock matches physical count (e.g., monthly reconciliation)

**Step-by-Step:**

1. **Click "Opname Baru"**
2. **Select Lokasi** (which outlet/location)
3. **System shows all items** with:
   - Stok Sistem (system quantity)
   - Stok Fisik (you enter actual count)
4. **Enter actual quantities** as you count
5. **System calculates difference** (variance)
6. **Click "Ajukan"** (submit) → Status = "Submitted"
7. **Admin approves** → Status = "Approved"
   - Adjustments are recorded in inventory movements

**Exercise:**
- [ ] Create opname for Outlet 1
- [ ] Enter random quantities to test
- [ ] Submit & approve
- [ ] Check audit log for the adjustment

#### C. Waste Recording

**Screen:** Inventory → Stok & Inventory → Mutasi Stok → Record Waste

**Use Case:** Chicken spoiled, expired ingredients, production mistakes

**Step-by-Step:**

1. **Click "Catat Terbuang"**
2. **Select Lokasi** (which outlet)
3. **Add items:**
   - Barang (what spoiled)
   - Jumlah
   - Alasan (Rusak / Basi / Kesalahan Produksi / Lain-lain)
4. **Click "Simpan"**
5. **System deducts from stock** & records as waste movement

**Exercise:**
- [ ] Record 5kg rice as "Rusak"
- [ ] Verify stock decreased
- [ ] Check waste report shows the entry

---

### Part 4: Reports & Financial Analysis (20 min)

**Screen:** Keuangan → Laporan

#### A. Sales Report

**Use Case:** Analyze sales by time period, product, outlet

**Filters:**
- Date range (Hari Ini / Bulan Ini / Custom)
- Outlet (All / specific outlet)
- Product category
- Payment method
- Order type (Dine-in / Takeaway / Delivery)

**Metrics:**
- Total transactions
- Total revenue (gross)
- Discounts applied
- Net sales
- Avg transaction value

**Example:** "Show me sales for Outlet 1 in December, broken down by product"

#### B. Purchasing Report

**Metrics:**
- Total purchase spend (by supplier, by location)
- Chicken: total kg, total birds, avg price/kg, avg cost/bird
- Ingredient purchases
- Payment status (paid vs unpaid)

**Use:** Identify suppliers, track price trends, spot buying patterns

#### C. Financial Report

**Key Calculations:**
```
Net Sales = Gross Sales - Discounts - Returns
COGS = Cost of inventory consumed in sales (not all purchases!)
Gross Profit = Net Sales - COGS
Operating Expenses = Salaries, rent, utilities, etc.
Net Profit = Gross Profit - Operating Expenses
Gross Margin % = (Gross Profit / Net Sales) × 100
```

**Use:** Understand overall profitability

#### D. Inventory Valuation Report

**Shows:** Current stock value at each location
- Item name
- Quantity on hand
- Unit cost (weighted average)
- Total value = Qty × Unit Cost

**Use:** Understand total inventory investment

**Exercise:**
- [ ] Generate sales report for this month
- [ ] Generate financial report (compare to previous month if available)
- [ ] Export to Excel
- [ ] Export to PDF
- [ ] Notice: Total COGS ≠ Total Purchases (because only sold items count)

---

### Part 5: User & Outlet Management (15 min)

**Screen:** Pengaturan → Pengguna & Outlet

#### A. Create New User

1. **Click "Tambah Pengguna"**
2. **Fill in:**
   - Nama Lengkap (full name)
   - Email / Username
   - Password (must be strong)
   - Role: Admin / Cashier
   - Assigned Outlets (which outlets can they access)
3. **Click "Simpan"**
4. **User receives login credentials**

#### B. Assign Roles

**Owner:**
- Access all outlets
- Manage all data
- Manage users & roles
- View audit logs

**Admin:**
- Manage purchasing, inventory, products
- Manage assigned outlets only
- Cannot manage owner accounts

**Cashier:**
- POS access only
- Assigned outlet only
- Cannot see costs or profit data

**Exercise:**
- [ ] Create a test admin user (yourself or assistant)
- [ ] Create a test cashier user
- [ ] Login as cashier → verify limited access
- [ ] Login as admin → verify expanded access

#### C. Outlet Management

1. **View all outlets**
2. **Click outlet to edit:**
   - Nama (name)
   - Alamat (address)
   - Phone
   - Operating hours
   - Receipt config (58mm / 80mm printer)
3. **Enable/disable outlet** (soft delete, no data loss)

---

### Part 6: Notifications & Alerts (5 min)

**Screen:** Top right → Bell icon (Notifikasi)

**What you'll see:**
- Refund/void requests pending approval
- Stock opnames waiting approval
- Low stock alerts (chicken & ingredients)
- Unpaid purchases (with amount owed)
- Cashier shifts open > 18 hours

**Actions:**
- Click notification → goes to relevant page
- Badge shows count
- Auto-refreshes every 60 seconds

**Exercise:**
- [ ] Click the bell to open notifications
- [ ] Verify you see any active items

---

## 💰 Cashier Training (POS Operator)

### Part 1: Login & Session Management (5 min)

**Screen:** Login page

**Step-by-Step:**

1. **Go to:** https://your-app-url.vercel.app
2. **Enter credentials:**
   - Email / Username
   - Password (never share!)
3. **Click "Masuk"**
4. **Choose your outlet** (if assigned to multiple)
5. **Dashboard loads** → You're logged in

**Security:**
- Never share password
- Logout when leaving (top right → Logout)
- Session expires after 7 days inactivity

**Exercise:**
- [ ] Login with your cashier account
- [ ] Verify you can only access your assigned outlet
- [ ] Logout

---

### Part 2: POS Checkout Workflow (40 min)

**Screen:** Utama → POS Kasir

**Desktop Layout:**
- **Left:** Product search & categories → Click to add to cart
- **Right:** Shopping cart → Edit qty, discounts, payments

#### Step-by-Step Checkout:

**1. Open Cashier Shift**

Before selling, open your shift:
- **Screen:** Utama → Riwayat Penjualan → "Buka Shift"
- **Enter:** Opening cash amount (physical money in register)
- **Click "Buka Shift"**
- Status changes to "Open" → You can now sell

**2. Add Products to Cart**

- **Search:** Type product name in search box (e.g., "Paket Dada")
- **Or browse:** Click category tabs (Paket / Ayam Satuan / Lauk, etc.)
- **Click product** → Added to cart
- **Change quantity:** Use +/- buttons or type directly
- **Add notes** (optional): "Extra sambal" or "No cucumber"

**3. Apply Discounts (if authorized)**

- **Line discount:** Click item, enter discount (e.g., "5000" for IDR 5k off)
- **Invoice discount:** Bottom of cart, enter total discount for entire order
- **Cashier discount cap:** Admin can set max discount per transaction

**4. Order Type & Payment**

- **Choose order type:**
  - Makan di Tempat (Dine-in) → Optional table number
  - Bungkus (Takeaway)
  - Delivery
- **Payment method:**
  - **Tunai (Cash):** Enter cash received → System shows change
  - **QRIS / Transfer / Debit:** System will record (payment method noted, actual payment verified manually later)

**5. Review & Checkout**

- **Cart shows:**
  - Subtotal (before discount)
  - Discount (if any)
  - Grand Total
  - Change (for cash)
- **Verify** nothing is missing
- **Click "Bayar"** → Transaction completes

**6. Receipt**

- System generates receipt showing:
  - Restaurant name & outlet
  - Date & time
  - Cashier name
  - Items (qty, price each, total)
  - Discount
  - Grand total
  - Payment method & change
- **Print receipt:**
  - Automatic print dialog opens
  - Select printer (58mm or 80mm thermal)
  - Click "Print"
- **If not auto-printed:** Nanti click "Cetak" to print

**7. Transaction Complete**

- Cart clears → Ready for next customer
- Inventory automatically updated (stock deducted based on recipe)
- Transaction recorded in Riwayat Penjualan

**Exercise:** Complete 3 transactions:
- [ ] Dine-in with cash payment
- [ ] Takeaway with discount
- [ ] Delivery (or another order type)
- [ ] Print receipt for each

---

### Part 3: Error Handling & Common Issues (10 min)

| Situation | What to Do |
|-----------|-----------|
| **"Stok tidak cukup" (Insufficient stock)** | Click product, reduce qty. Or ask customer to wait for new delivery. |
| **"Diskon melebihi batas" (Discount exceeds limit)** | Discount capped by admin. Try smaller discount or ask manager approval. |
| **Receipt doesn't print** | Check printer is on, connected, has paper. Try "Cetak" button again. |
| **Wrong item added** | Click item in cart, click trash icon to remove. Or reduce qty to 0. |
| **Need to restart** | Click "Hapus Semua" to clear cart. Or cancel by not clicking "Bayar". |
| **Can't login** | Check password. If forgot, ask manager to reset. |
| **Screen freezes** | Refresh page (F5). If still stuck, logout & login again. |

---

### Part 4: Refund Requests (10 min)

**Use Case:** Customer returns item or complains

**Screen:** Utama → Riwayat Penjualan

**Step-by-Step:**

1. **Find the transaction** in history
2. **Click transaction** → View details
3. **Click "Minta Refund"** button
4. **Fill in:**
   - Reason: "Komplain rasa" / "Barang rusak" / "Salah pesanan" / etc.
   - Which items to refund (qty)
   - Expected refund amount (system calculates)
5. **Click "Ajukan"**
6. **Status:** "Pending" (waiting for manager approval)
7. **Manager approves or rejects:**
   - Approved → Cash refunded from your shift
   - Rejected → You'll see reason

**Exercise:**
- [ ] Find a completed transaction
- [ ] Request refund for 1 item
- [ ] Ask your manager to approve it

---

### Part 5: Close Cashier Shift (5 min)

**At end of day, close your shift:**

**Screen:** Utama → Riwayat Penjualan → "Tutup Shift"

**Step-by-Step:**

1. **Count physical cash** in register
2. **Enter Closing Cash amount**
3. **System calculates:**
   - Expected Cash = Opening Cash + All sales - All refunds
   - Difference = Closing Cash - Expected Cash
4. **If difference = 0:** Perfect! Click "Tutup Shift"
5. **If difference ≠ 0:**
   - Small difference (< IDR 10k): Normal (rounding, etc.). Click "Tutup Shift" with note.
   - Large difference: Investigation needed. Ask manager.

**Enter notes** (optional):
- "Customer gave extra tip"
- "Gave change manually for XYZ"
- "Some transactions failed but not refunded"

**Click "Tutup Shift"** → Shift closes, you can't add more transactions

**Exercise:**
- [ ] Try closing your shift (or just preview)
- [ ] Notice the difference (should be ~0 if no errors)

---

### Part 6: Notifications & Help (5 min)

**Notifications:**
- Top right bell icon shows alerts
- E.g., "Stock of Dada menipis" (low stock warning)
- Click to go to relevant page

**If you're stuck:**
- Ask your manager (admin user)
- Check the Riwayat Penjualan page for transaction history
- Refresh page if something looks wrong
- Logout & login if needed

---

## 📚 Quick Reference Cards

### Admin Quick Ref

```
Dashboard:    Home → View KPIs
Purchasing:   Inventory → Pembelian (Chicken / Ingredients)
Transfers:    Inventory → Transfer Stok
Opname:       Inventory → Stok Opname
Reports:      Keuangan → Laporan
Users:        Pengaturan → Pengguna
Notifications: Top right bell icon
```

### Cashier Quick Ref

```
Login:        Go to app URL → Enter credentials
POS:          Utama → POS Kasir
Add Product:  Search or click category → Click product
Checkout:     Review cart → Choose payment → Click "Bayar"
Print:        Auto or click "Cetak"
Refund:       Utama → Riwayat → Find transaction → "Minta Refund"
Close Shift:  End of day → "Tutup Shift"
Help:         Ask your manager
```

---

## ❓ FAQ

**Q: I forgot my password**  
A: Ask your manager (admin) to reset it. You'll get a new temporary password.

**Q: Can I see profit margins?**  
A: Only admins & owners can see profit data. Cashiers cannot.

**Q: What if I make a mistake in checkout?**  
A: Don't click "Bayar" yet. Clear the cart or redo it. Once paid, you need a refund request.

**Q: Why does stock sometimes show 0 even though we just received it?**  
A: Stock takes a few seconds to sync. Refresh the page (F5).

**Q: Can I refund partially?**  
A: Yes! In the refund request, select which items (qty) to refund.

**Q: What's HPP?**  
A: Harga Pokok Penjualan (Cost of Goods Sold). How much the item cost us to make. Only admins see this.

---

## 🎯 Training Completion Checklist

### Admin Completion:
- [ ] Understand dashboard KPIs
- [ ] Can create chicken & ingredient purchases
- [ ] Can record payments & track unpaid invoices
- [ ] Can manage stock transfers & opname
- [ ] Can record waste
- [ ] Can view & interpret reports
- [ ] Can create & manage users
- [ ] Can manage outlets
- [ ] Knows how to handle notifications

### Cashier Completion:
- [ ] Can login securely
- [ ] Can open shift with opening cash
- [ ] Can search & add products
- [ ] Can apply discounts (within limits)
- [ ] Can process cash, QRIS, transfer payments
- [ ] Can handle refund requests
- [ ] Can print receipts
- [ ] Can close shift with cash reconciliation
- [ ] Knows error handling basics

---

**Training Complete! You're ready for go-live.** 🚀

For more detailed info, see the README.md or ask your manager.
