import type { CartLine } from "@/stores/pos-cart-store"
import { lineKey } from "@/stores/pos-cart-store"
import type { HeldOrderLine, PosProduct } from "./types"

type RawLine = { product_id?: string; variant_id?: string | null; name?: string; quantity?: number; notes?: string }

/** Reads the cart_snapshot written by hold_pos_order. */
export function parseHeldCart(cart: unknown): { lines: HeldOrderLine[]; orderNotes: string; discount: number } {
  const value = (cart ?? {}) as { lines?: RawLine[]; order_notes?: string; discount?: number | string }
  return {
    lines: (value.lines ?? [])
      .filter((l) => l.product_id && Number(l.quantity) > 0)
      .map((l) => ({
        productId: l.product_id as string,
        variantId: l.variant_id ?? null,
        name: l.name ?? "",
        quantity: Number(l.quantity),
        notes: l.notes ?? "",
      })),
    orderNotes: value.order_notes ?? "",
    discount: Number(value.discount ?? 0) || 0,
  }
}

/**
 * Rebuilds cart lines from held lines using the current catalogue, so the
 * resumed order is charged at today's prices. Lines whose product or variant
 * is no longer sold at this outlet are returned in `missing`.
 */
export function repriceHeldLines(lines: HeldOrderLine[], products: PosProduct[]) {
  const cartLines: CartLine[] = []
  const missing: string[] = []
  for (const line of lines) {
    const product = products.find((p) => p.id === line.productId)
    const variant = line.variantId ? product?.variants.find((v) => v.id === line.variantId) : null
    if (!product || (line.variantId && !variant) || (!line.variantId && product.variants.length > 0)) {
      missing.push(line.name || "Produk")
      continue
    }
    const key = lineKey(product.id, variant?.id ?? null)
    const existing = cartLines.find((l) => l.key === key)
    if (existing) {
      existing.quantity = Math.min(999, existing.quantity + line.quantity)
      continue
    }
    cartLines.push({
      key,
      productId: product.id,
      variantId: variant?.id ?? null,
      name: variant ? `${product.name} - ${variant.name}` : product.name,
      unitPrice: variant ? variant.price : product.price,
      quantity: line.quantity,
      notes: line.notes,
    })
  }
  return { cartLines, missing }
}

export function estimateHeldTotal(lines: HeldOrderLine[], products: PosProduct[], discount: number) {
  const { cartLines } = repriceHeldLines(lines, products)
  const subtotal = cartLines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0)
  return Math.max(0, subtotal - Math.min(discount, subtotal))
}
