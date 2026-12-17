import { StockView } from "@/features/inventory/stock-view"
import { assertRole, getSessionUser } from "@/lib/auth/session"

export default async function IngredientStockPage() {
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])
  return (
    <StockView
      session={session}
      types={["raw_ingredient", "beverage", "packaging", "finished_product", "operational_supply"]}
      title="Stok Bahan Baku"
      description="Bahan baku, minuman, kemasan, dan perlengkapan per lokasi, dalam satuan dasar."
    />
  )
}
