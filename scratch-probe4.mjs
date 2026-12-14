import { createClient } from "@supabase/supabase-js";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

const tables = [
  "product_outlets","product_outlet_prices","product_variants","product_recipes","product_recipe_items",
  "chicken_cutting_templates","chicken_cutting_template_items",
  "purchases","purchase_items","purchase_payments","chicken_purchase_details","chicken_processing_batches","chicken_processing_items",
  "inventory_balances","inventory_batches","inventory_movements","stock_transfers","stock_transfer_items","stock_opnames","stock_opname_items","inventory_wastes",
  "payment_methods","cashier_shifts","held_orders","sales","sale_items","sale_item_ingredients","sale_payments","sale_refunds","sale_refund_items",
  "expense_categories","expenses","cash_movements","app_settings","audit_logs","document_sequences"
];
for (const t of tables) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const { error } = await admin.from(t).select("id", { count: "exact", head: true }).abortSignal(controller.signal);
    clearTimeout(timer);
    process.stdout.write(`${t} ${error ? "MISSING: " + error.message : "OK"}\n`);
  } catch (e) {
    process.stdout.write(`${t} TIMEOUT/ERR: ${e.message}\n`);
  }
}
process.stdout.write("DONE\n");
