"use client"

import { useState, useMemo } from "react"
import { Search, ShoppingCart, Trash2, Plus, Minus } from "lucide-react"
import { createClient } from "@/lib/supabase/client"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "sonner"
import { formatCurrency } from "@/lib/utils/format"
import { PaymentDialog } from "./payment-dialog"

interface CartItem {
  product_id: string
  product_name: string
  base_selling_price: number
  quantity: number
  notes?: string
}

interface POSPageProps {
  products: Array<{
    id: string
    name: string
    base_selling_price: number
    category?: { name: string }
  }>
  categories: Array<{ id: string; name: string }>
  outletId: string
  userId: string
  locations: Array<{ id: string; name: string }>
}

const ORDER_TYPES = [
  { value: "dine_in", label: "Makan di Tempat" },
  { value: "takeaway", label: "Bungkus" },
  { value: "delivery", label: "Delivery" },
]

export function POSPage({
  products,
  categories,
  outletId,
  userId,
  locations,
}: POSPageProps) {
  const [cart, setCart] = useState<CartItem[]>([])
  const [searchQuery, setSearchQuery] = useState("")
  const [selectedCategory, setSelectedCategory] = useState<string>("")
  const [orderType, setOrderType] = useState<string>("dine_in")
  const [discount, setDiscount] = useState<number>(0)
  const [showPayment, setShowPayment] = useState(false)
  const supabase = createClient()

  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      const matchesSearch =
        searchQuery === "" ||
        p.name.toLowerCase().includes(searchQuery.toLowerCase())
      const matchesCategory =
        selectedCategory === "" || p.category?.name === selectedCategory
      return matchesSearch && matchesCategory
    })
  }, [products, searchQuery, selectedCategory])

  const addToCart = (product: (typeof products)[0]) => {
    setCart(prevCart => {
      const existing = prevCart.find(item => item.product_id === product.id)
      if (existing) {
        return prevCart.map(item =>
          item.product_id === product.id
            ? { ...item, quantity: item.quantity + 1 }
            : item
        )
      }
      return [
        ...prevCart,
        {
          product_id: product.id,
          product_name: product.name,
          base_selling_price: product.base_selling_price,
          quantity: 1,
        },
      ]
    })
    toast.success(`${product.name} ditambahkan ke keranjang`)
  }

  const removeFromCart = (productId: string) => {
    setCart(cart.filter(item => item.product_id !== productId))
  }

  const updateQuantity = (productId: string, quantity: number) => {
    if (quantity <= 0) {
      removeFromCart(productId)
      return
    }
    setCart(cart.map(item =>
      item.product_id === productId ? { ...item, quantity } : item
    ))
  }

  const subtotal = cart.reduce((sum, item) => sum + item.quantity * item.base_selling_price, 0)
  const grandTotal = subtotal - discount

  return (
    <div className="flex gap-6 h-full">
      {/* Product Section */}
      <div className="flex-1 flex flex-col gap-4 overflow-hidden">
        <div className="space-y-2">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Cari produk..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="pl-10"
            />
          </div>

          <Select value={selectedCategory} onValueChange={setSelectedCategory}>
            <SelectTrigger>
              <SelectValue placeholder="Semua Kategori" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">Semua Kategori</SelectItem>
              {categories.map(cat => (
                <SelectItem key={cat.id} value={cat.name}>
                  {cat.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Products Grid */}
        <div className="flex-1 overflow-y-auto grid grid-cols-2 md:grid-cols-3 gap-2">
          {filteredProducts.map(product => (
            <button
              key={product.id}
              onClick={() => addToCart(product)}
              className="p-3 border rounded-lg hover:bg-muted transition-colors text-left"
            >
              <div className="font-medium text-sm">{product.name}</div>
              <div className="text-xs text-muted-foreground">{product.category?.name}</div>
              <div className="font-bold text-primary mt-1">{formatCurrency(product.base_selling_price)}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Cart Section */}
      <div className="w-80 flex flex-col border-l gap-4 p-4 overflow-hidden">
        <div className="flex items-center gap-2">
          <ShoppingCart className="h-5 w-5" />
          <h2 className="font-semibold">Pesanan</h2>
          <span className="ml-auto text-sm text-muted-foreground">{cart.length} item</span>
        </div>

        <Select value={orderType} onValueChange={setOrderType}>
          <SelectTrigger className="h-8 text-sm">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ORDER_TYPES.map(ot => (
              <SelectItem key={ot.value} value={ot.value}>
                {ot.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Cart Items */}
        <div className="flex-1 overflow-y-auto space-y-2 border rounded-lg p-2">
          {cart.length > 0 ? (
            cart.map(item => (
              <div key={item.product_id} className="border rounded p-2 text-sm">
                <div className="flex justify-between items-start mb-1">
                  <span className="font-medium">{item.product_name}</span>
                  <button
                    onClick={() => removeFromCart(item.product_id)}
                    className="text-destructive hover:bg-destructive/10 rounded p-0.5"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-muted-foreground">
                    {formatCurrency(item.base_selling_price)} × {item.quantity}
                  </span>
                  <span className="font-semibold">
                    {formatCurrency(item.base_selling_price * item.quantity)}
                  </span>
                </div>
                <div className="flex items-center gap-1 mt-1">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-6 w-6 p-0"
                    onClick={() => updateQuantity(item.product_id, item.quantity - 1)}
                  >
                    <Minus className="h-3 w-3" />
                  </Button>
                  <span className="flex-1 text-center text-xs">{item.quantity}</span>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-6 w-6 p-0"
                    onClick={() => updateQuantity(item.product_id, item.quantity + 1)}
                  >
                    <Plus className="h-3 w-3" />
                  </Button>
                </div>
              </div>
            ))
          ) : (
            <div className="h-full flex items-center justify-center text-muted-foreground text-sm">
              Keranjang kosong
            </div>
          )}
        </div>

        {/* Summary */}
        {cart.length > 0 && (
          <div className="space-y-2 border-t pt-2">
            <div className="flex justify-between text-sm">
              <span>Subtotal</span>
              <span>{formatCurrency(subtotal)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span>Diskon</span>
              <Input
                type="number"
                value={discount}
                onChange={e => setDiscount(Number(e.target.value))}
                className="w-24 h-6 text-sm text-right"
                min="0"
              />
            </div>
            <div className="flex justify-between font-bold text-lg border-t pt-2">
              <span>Total</span>
              <span>{formatCurrency(Math.max(0, grandTotal))}</span>
            </div>
            <Button
              className="w-full mt-2"
              onClick={() => setShowPayment(true)}
              disabled={cart.length === 0 || grandTotal <= 0}
            >
              Proses Pembayaran
            </Button>
          </div>
        )}
      </div>

      {/* Payment Dialog */}
      {showPayment && (
        <PaymentDialog
          open={showPayment}
          onOpenChange={setShowPayment}
          cartItems={cart}
          subtotal={subtotal}
          discount={discount}
          grandTotal={grandTotal}
          orderType={orderType}
          outletId={outletId}
          userId={userId}
          locations={locations}
          onSuccess={() => {
            setCart([])
            setDiscount(0)
            setShowPayment(false)
          }}
        />
      )}
    </div>
  )
}
