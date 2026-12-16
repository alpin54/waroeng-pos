// Demo data seed for Ayam Penyet POS.
//
// Run with: node --env-file=.env.local supabase/seed/run-seed.mjs
//
// Uses the service-role client for master data (bypasses RLS by design,
// since this is trusted server-side tooling, never exposed to the app) and
// signs in as the seeded users to exercise the real RPC functions
// (record_chicken_purchase, process_chicken_batch, checkout_sale) exactly
// the way the application does, so the seed also acts as a smoke test.
//
// Safe to re-run: it is idempotent for master data (upserts by natural
// key) and skips transactional demo data if any sales already exist.

import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !anonKey || !serviceKey) {
  console.error("Missing Supabase env vars. Run with --env-file=.env.local");
  process.exit(1);
}

const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

function must(label, { data, error }) {
  if (error) {
    console.error(`FAILED: ${label}`, error);
    process.exit(1);
  }
  console.log(`OK: ${label}`);
  return data;
}

async function upsertUser(email, password, fullName, role) {
  const { data: existing } = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
  const found = existing?.users.find((u) => u.email === email);
  if (found) {
    console.log(`OK: auth user already exists (${email})`);
    return found.id;
  }
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
    app_metadata: { role },
  });
  if (error) {
    console.error(`FAILED: create user ${email}`, error);
    process.exit(1);
  }
  console.log(`OK: created auth user (${email})`);
  return data.user.id;
}

async function main() {
  console.log("=== Seeding demo data ===");

  // --- Outlets -----------------------------------------------------
  const outlet1 = must(
    "upsert outlet 1",
    await admin
      .from("outlets")
      .upsert(
        { code: "OUT1", name: "Outlet 1 - Pusat", address: "Jl. Merdeka No. 1, Jakarta", phone: "021-1234567", is_active: true },
        { onConflict: "code" }
      )
      .select()
      .single()
  );
  const outlet2 = must(
    "upsert outlet 2",
    await admin
      .from("outlets")
      .upsert(
        { code: "OUT2", name: "Outlet 2 - Cabang", address: "Jl. Sudirman No. 2, Jakarta", phone: "021-7654321", is_active: true },
        { onConflict: "code" }
      )
      .select()
      .single()
  );
  const warehouse = must(
    "upsert central warehouse outlet row",
    await admin
      .from("outlets")
      .upsert(
        { code: "WH1", name: "Gudang Pusat", is_central_warehouse: true, is_active: true },
        { onConflict: "code" }
      )
      .select()
      .single()
  );

  async function ensureLocation(outletId, type, name) {
    const { data: existing } = await admin.from("inventory_locations").select("id").eq("outlet_id", outletId).maybeSingle();
    if (existing) return existing.id;
    const { data, error } = await admin
      .from("inventory_locations")
      .insert({ outlet_id: outletId, type, name })
      .select()
      .single();
    if (error) {
      console.error("FAILED: create location", error);
      process.exit(1);
    }
    return data.id;
  }

  const loc1 = await ensureLocation(outlet1.id, "outlet", "Lokasi Outlet 1");
  const loc2 = await ensureLocation(outlet2.id, "outlet", "Lokasi Outlet 2");
  const locWarehouse = await ensureLocation(warehouse.id, "warehouse", "Lokasi Gudang Pusat");
  console.log("OK: inventory locations ready", { loc1, loc2, locWarehouse });

  // --- Units ---------------------------------------------------------
  const unitDefs = [
    { code: "kg", name: "Kilogram", is_base_unit: true },
    { code: "g", name: "Gram", is_base_unit: true },
    { code: "l", name: "Liter", is_base_unit: true },
    { code: "ml", name: "Mililiter", is_base_unit: true },
    { code: "pcs", name: "Pieces", is_base_unit: true },
    { code: "pack", name: "Pack", is_base_unit: false },
    { code: "dus", name: "Dus", is_base_unit: false },
  ];
  const units = {};
  for (const u of unitDefs) {
    const row = must(
      `upsert unit ${u.code}`,
      await admin.from("units").upsert(u, { onConflict: "code" }).select().single()
    );
    units[u.code] = row.id;
  }

  await admin.from("unit_conversions").upsert(
    [
      { from_unit_id: units.kg, to_unit_id: units.g, factor: 1000 },
      { from_unit_id: units.l, to_unit_id: units.ml, factor: 1000 },
    ],
    { onConflict: "from_unit_id,to_unit_id" }
  );
  console.log("OK: unit conversions");

  // --- Categories ------------------------------------------------------
  const categoryDefs = ["Paket Ayam Penyet", "Ayam Satuan", "Lauk Tambahan", "Nasi", "Sambal", "Minuman"];
  const categories = {};
  for (const name of categoryDefs) {
    const { data: existing } = await admin.from("categories").select("id").eq("name", name).maybeSingle();
    if (existing) {
      categories[name] = existing.id;
      continue;
    }
    const { data, error } = await admin.from("categories").insert({ name }).select().single();
    if (error) {
      console.error("FAILED: create category", name, error);
      process.exit(1);
    }
    categories[name] = data.id;
  }
  console.log("OK: categories", categories);

  // --- Suppliers ---------------------------------------------------
  const supplier = must(
    "upsert supplier",
    await (async () => {
      const { data: existing } = await admin.from("suppliers").select("*").eq("name", "Supplier Ayam Segar Jaya").maybeSingle();
      if (existing) return { data: existing, error: null };
      return admin.from("suppliers").insert({ name: "Supplier Ayam Segar Jaya", phone: "0812-0000-0001" }).select().single();
    })()
  );
  const supplierGroceries = must(
    "upsert grocery supplier",
    await (async () => {
      const { data: existing } = await admin.from("suppliers").select("*").eq("name", "Toko Sembako Makmur").maybeSingle();
      if (existing) return { data: existing, error: null };
      return admin.from("suppliers").insert({ name: "Toko Sembako Makmur", phone: "0812-0000-0002" }).select().single();
    })()
  );

  // --- Inventory items -------------------------------------------------
  async function ensureItem(sku, name, type, baseUnitId, minStock = 0) {
    const { data: existing } = await admin.from("inventory_items").select("*").eq("sku", sku).maybeSingle();
    if (existing) return existing;
    const { data, error } = await admin
      .from("inventory_items")
      .insert({ sku, name, type, base_unit_id: baseUnitId, min_stock_threshold: minStock })
      .select()
      .single();
    if (error) {
      console.error("FAILED: create inventory item", sku, error);
      process.exit(1);
    }
    return data;
  }

  const wholeChicken = await ensureItem("AYM-UTUH", "Ayam Utuh", "whole_chicken", units.pcs, 5);
  const partDefs = [
    ["AYM-DADA", "Dada", 4, 1.5],
    ["AYM-PAHA-BAWAH", "Paha Bawah", 2, 1.2],
    ["AYM-PAHA-ATAS", "Paha Atas", 2, 1.3],
    ["AYM-SAYAP", "Sayap", 2, 0.8],
    ["AYM-KEPALA", "Kepala", 1, 0.3],
    ["AYM-CEKER", "Ceker", 2, 0.3],
    ["AYM-ATI-AMPELA", "Ati Ampela", 1, 0.7],
  ];
  const parts = {};
  for (const [sku, name, qty, weight] of partDefs) {
    parts[sku] = { item: await ensureItem(sku, name, "chicken_part", units.pcs, 10), qty, weight };
  }

  const beras = await ensureItem("BHN-BERAS", "Beras", "raw_ingredient", units.g, 5000);
  const minyak = await ensureItem("BHN-MINYAK", "Minyak Goreng", "raw_ingredient", units.ml, 2000);
  const sambal = await ensureItem("BHN-SAMBAL", "Sambal", "raw_ingredient", units.g, 1000);
  const kol = await ensureItem("BHN-KOL", "Kol", "raw_ingredient", units.g, 1000);
  const timun = await ensureItem("BHN-TIMUN", "Timun", "raw_ingredient", units.g, 1000);
  const kemasan = await ensureItem("PKG-BOX", "Kemasan Box", "packaging", units.pcs, 50);
  const tehBotol = await ensureItem("MINUM-TEH", "Teh Botol", "beverage", units.pcs, 24);

  console.log("OK: inventory items ready");

  // --- Chicken cutting template ----------------------------------------
  let { data: template } = await admin.from("chicken_cutting_templates").select("*").eq("is_default", true).maybeSingle();
  if (!template) {
    const res = await admin
      .from("chicken_cutting_templates")
      .insert({ name: "Template Standar", is_active: true, is_default: true })
      .select()
      .single();
    if (res.error) {
      console.error("FAILED: create cutting template", res.error);
      process.exit(1);
    }
    template = res.data;
  }
  console.log("OK: chicken cutting template", template.id);

  for (const { item, qty, weight } of Object.values(parts)) {
    await admin
      .from("chicken_cutting_template_items")
      .upsert(
        { template_id: template.id, inventory_item_id: item.id, default_quantity_per_chicken: qty, cost_allocation_weight: weight },
        { onConflict: "template_id,inventory_item_id" }
      );
  }
  console.log("OK: chicken cutting template items");

  // --- Products + recipes -----------------------------------------------
  async function ensureProduct(sku, name, categoryName, price) {
    const { data: existing } = await admin.from("products").select("*").eq("sku", sku).maybeSingle();
    if (existing) return existing;
    const { data, error } = await admin
      .from("products")
      .insert({ sku, name, category_id: categories[categoryName], selling_price: price })
      .select()
      .single();
    if (error) {
      console.error("FAILED: create product", sku, error);
      process.exit(1);
    }
    return data;
  }

  const productDada = await ensureProduct("PRD-PAKET-DADA", "Paket Ayam Penyet Dada", "Paket Ayam Penyet", 22000);
  const productPahaAtas = await ensureProduct("PRD-PAKET-PAHA-ATAS", "Paket Ayam Penyet Paha Atas", "Paket Ayam Penyet", 23000);
  const productTehBotol = await ensureProduct("PRD-TEH-BOTOL", "Teh Botol", "Minuman", 6000);

  for (const outletId of [outlet1.id, outlet2.id]) {
    await admin
      .from("product_outlets")
      .upsert({ product_id: productDada.id, outlet_id: outletId, is_available: true }, { onConflict: "product_id,outlet_id" });
    await admin
      .from("product_outlets")
      .upsert({ product_id: productPahaAtas.id, outlet_id: outletId, is_available: true }, { onConflict: "product_id,outlet_id" });
    await admin
      .from("product_outlets")
      .upsert({ product_id: productTehBotol.id, outlet_id: outletId, is_available: true }, { onConflict: "product_id,outlet_id" });
  }

  async function ensureRecipe(productId, items) {
    const { data: existing } = await admin.from("product_recipes").select("*").eq("product_id", productId).is("variant_id", null).maybeSingle();
    let recipe = existing;
    if (!recipe) {
      const res = await admin.from("product_recipes").insert({ product_id: productId, name: "Default" }).select().single();
      if (res.error) {
        console.error("FAILED: create recipe", res.error);
        process.exit(1);
      }
      recipe = res.data;
    }
    const { data: existingItems } = await admin.from("product_recipe_items").select("id").eq("recipe_id", recipe.id);
    if (existingItems && existingItems.length > 0) return recipe;
    for (const item of items) {
      await admin.from("product_recipe_items").insert({ recipe_id: recipe.id, ...item });
    }
    return recipe;
  }

  await ensureRecipe(productDada.id, [
    { inventory_item_id: parts["AYM-DADA"].item.id, quantity: 1, unit_id: units.pcs },
    { inventory_item_id: beras.id, quantity: 100, unit_id: units.g },
    { inventory_item_id: sambal.id, quantity: 30, unit_id: units.g },
    { inventory_item_id: kol.id, quantity: 20, unit_id: units.g },
    { inventory_item_id: timun.id, quantity: 20, unit_id: units.g },
    { inventory_item_id: minyak.id, quantity: 15, unit_id: units.ml },
  ]);

  await ensureRecipe(productPahaAtas.id, [
    { inventory_item_id: parts["AYM-PAHA-ATAS"].item.id, quantity: 1, unit_id: units.pcs },
    { inventory_item_id: beras.id, quantity: 100, unit_id: units.g },
    { inventory_item_id: sambal.id, quantity: 30, unit_id: units.g },
    { inventory_item_id: kol.id, quantity: 20, unit_id: units.g },
    { inventory_item_id: timun.id, quantity: 20, unit_id: units.g },
    { inventory_item_id: minyak.id, quantity: 15, unit_id: units.ml },
  ]);

  await ensureRecipe(productTehBotol.id, [{ inventory_item_id: tehBotol.id, quantity: 1, unit_id: units.pcs }]);

  console.log("OK: products + recipes");

  // --- Demo users --------------------------------------------------
  await upsertUser("owner@ayampenyet.demo", "DemoOwner123!", "Budi Santoso", "owner");
  const adminId = await upsertUser("admin@ayampenyet.demo", "DemoAdmin123!", "Siti Aminah", "admin");
  const cashier1Id = await upsertUser("kasir1@ayampenyet.demo", "DemoKasir123!", "Dewi Lestari", "cashier");
  const cashier2Id = await upsertUser("kasir2@ayampenyet.demo", "DemoKasir123!", "Agus Wijaya", "cashier");

  await admin.from("user_outlets").upsert({ user_id: cashier1Id, outlet_id: outlet1.id }, { onConflict: "user_id,outlet_id" });
  await admin.from("user_outlets").upsert({ user_id: cashier2Id, outlet_id: outlet2.id }, { onConflict: "user_id,outlet_id" });
  await admin.from("user_outlets").upsert({ user_id: adminId, outlet_id: outlet1.id }, { onConflict: "user_id,outlet_id" });
  await admin.from("user_outlets").upsert({ user_id: adminId, outlet_id: outlet2.id }, { onConflict: "user_id,outlet_id" });
  console.log("OK: demo users + outlet assignments");

  // --- Transactional demo data (chicken purchase -> processing -> sale) ---
  const { count: existingSales } = await admin.from("sales").select("*", { count: "exact", head: true });
  if (existingSales && existingSales > 0) {
    console.log("SKIP: transactional demo data already present (sales exist)");
    console.log("=== Seed complete ===");
    return;
  }

  const adminClient = createClient(url, anonKey);
  const { error: signInErr } = await adminClient.auth.signInWithPassword({
    email: "admin@ayampenyet.demo",
    password: "DemoAdmin123!",
  });
  if (signInErr) {
    console.error("FAILED: sign in as demo admin", signInErr);
    process.exit(1);
  }

  const { data: purchaseResult, error: purchaseErr } = await adminClient.rpc("record_chicken_purchase", {
    p_payload: {
      purchase_date: new Date().toISOString().slice(0, 10),
      supplier_id: supplier.id,
      receiving_location_id: locWarehouse,
      whole_chicken_item_id: wholeChicken.id,
      total_weight_kg: 50,
      total_chickens: 40,
      pricing_method: "per_kg",
      purchase_price: 19000,
      additional_costs: 20000,
      discount: 0,
      payment_status: "paid",
      notes: "Pembelian ayam demo",
      created_by: adminId,
    },
  });
  if (purchaseErr) {
    console.error("FAILED: record_chicken_purchase", purchaseErr);
    process.exit(1);
  }
  console.log("OK: demo chicken purchase", purchaseResult);

  const { data: batchResult, error: batchErr } = await adminClient.rpc("process_chicken_batch", {
    p_payload: {
      purchase_id: purchaseResult.purchase_id,
      template_id: template.id,
      processing_location_id: locWarehouse,
      whole_chicken_item_id: wholeChicken.id,
      chickens_processed: 20,
      abnormal_waste_cost: 0,
      notes: "Pemotongan ayam demo",
      processed_by: adminId,
      items: Object.entries(parts).map(([, { item, qty, weight }]) => ({
        inventory_item_id: item.id,
        actual_quantity: qty * 20,
        cost_allocation_weight: weight,
      })),
    },
  });
  if (batchErr) {
    console.error("FAILED: process_chicken_batch", batchErr);
    process.exit(1);
  }
  console.log("OK: demo chicken processing batch", batchResult);

  // Stock in for other ingredients at both outlet locations (so sales can
  // actually deduct against them) via record_other_purchase.
  for (const locId of [loc1, loc2, locWarehouse]) {
    const items = [
      { inventory_item_id: beras.id, quantity: 10, unit_id: units.kg, unit_price: 12000 },
      { inventory_item_id: minyak.id, quantity: 5, unit_id: units.l, unit_price: 16000 },
      { inventory_item_id: sambal.id, quantity: 2000, unit_id: units.g, unit_price: 50 },
      { inventory_item_id: kol.id, quantity: 2000, unit_id: units.g, unit_price: 15 },
      { inventory_item_id: timun.id, quantity: 2000, unit_id: units.g, unit_price: 10 },
      { inventory_item_id: kemasan.id, quantity: 100, unit_id: units.pcs, unit_price: 500 },
      { inventory_item_id: tehBotol.id, quantity: 48, unit_id: units.pcs, unit_price: 3500 },
    ];
    const total = items.reduce((sum, i) => sum + i.quantity * i.unit_price, 0);
    const { error: otherErr } = await adminClient.rpc("record_other_purchase", {
      p_payload: {
        purchase_date: new Date().toISOString().slice(0, 10),
        supplier_id: supplierGroceries.id,
        receiving_location_id: locId,
        payment_method: "cash",
        paid_amount: total,
        notes: "Pembelian bahan baku demo",
        items,
      },
    });
    if (otherErr) {
      console.error("FAILED: record_other_purchase for location", locId, otherErr);
      process.exit(1);
    }
  }
  console.log("OK: demo ingredient stock at all locations");

  // Transfer some processed chicken parts from warehouse to each outlet so
  // POS sales have stock to deduct from.
  for (const [destLoc, destLabel] of [[loc1, "Outlet 1"], [loc2, "Outlet 2"]]) {
    const { data: transferRes, error: transferErr } = await adminClient.rpc("create_stock_transfer", {
      p_payload: {
        source_location_id: locWarehouse,
        destination_location_id: destLoc,
        notes: `Transfer demo ke ${destLabel}`,
        dispatch: true,
        items: [
          { inventory_item_id: parts["AYM-DADA"].item.id, quantity: 10 },
          { inventory_item_id: parts["AYM-PAHA-ATAS"].item.id, quantity: 5 },
        ],
      },
    });
    if (transferErr) {
      console.error("FAILED: create/dispatch transfer", transferErr);
      process.exit(1);
    }

    const { data: lines } = await adminClient
      .from("stock_transfer_items")
      .select("id, quantity_sent")
      .eq("transfer_id", transferRes.transfer_id);
    const { error: receiveErr } = await adminClient.rpc("receive_stock_transfer", {
      p_payload: {
        transfer_id: transferRes.transfer_id,
        items: lines.map((l) => ({ transfer_item_id: l.id, quantity_received: l.quantity_sent })),
      },
    });
    if (receiveErr) {
      console.error("FAILED: receive transfer", receiveErr);
      process.exit(1);
    }
    console.log(`OK: demo stock transfer to ${destLabel}`);
  }

  // A few sample sales as each cashier at their own outlet.
  const cashierClient1 = createClient(url, anonKey);
  await cashierClient1.auth.signInWithPassword({ email: "kasir1@ayampenyet.demo", password: "DemoKasir123!" });
  {
    const { error } = await cashierClient1.rpc("open_cashier_shift", { p_outlet_id: outlet1.id, p_opening_cash: 200000 });
    if (error && !/belum ditutup/.test(error.message)) {
      console.error("FAILED: open shift (kasir 1)", error);
      process.exit(1);
    }
  }

  const { data: sale1, error: sale1Err } = await cashierClient1.rpc("checkout_sale", {
    p_payload: {
      outlet_id: outlet1.id,
      order_type: "dine_in",
      table_number: "5",
      idempotency_key: `seed-sale-1-${Date.now()}`,
      discount: 0,
      tax: 0,
      service_charge: 0,
      cash_received: 50000,
      payments: [{ payment_method: "cash", amount: 28000 }],
      items: [{ product_id: productDada.id, quantity: 1 }, { product_id: productTehBotol.id, quantity: 1 }],
    },
  });
  if (sale1Err) {
    console.error("FAILED: demo sale 1", sale1Err);
    process.exit(1);
  }
  console.log("OK: demo sale at Outlet 1", sale1);

  const cashierClient2 = createClient(url, anonKey);
  await cashierClient2.auth.signInWithPassword({ email: "kasir2@ayampenyet.demo", password: "DemoKasir123!" });
  {
    const { error } = await cashierClient2.rpc("open_cashier_shift", { p_outlet_id: outlet2.id, p_opening_cash: 200000 });
    if (error && !/belum ditutup/.test(error.message)) {
      console.error("FAILED: open shift (kasir 2)", error);
      process.exit(1);
    }
  }

  const { data: sale2, error: sale2Err } = await cashierClient2.rpc("checkout_sale", {
    p_payload: {
      outlet_id: outlet2.id,
      order_type: "takeaway",
      idempotency_key: `seed-sale-2-${Date.now()}`,
      discount: 0,
      tax: 0,
      service_charge: 0,
      cash_received: 25000,
      payments: [{ payment_method: "cash", amount: 23000 }],
      items: [{ product_id: productPahaAtas.id, quantity: 1 }],
    },
  });
  if (sale2Err) {
    console.error("FAILED: demo sale 2", sale2Err);
    process.exit(1);
  }
  console.log("OK: demo sale at Outlet 2", sale2);

  console.log("=== Seed complete ===");
}

main();
