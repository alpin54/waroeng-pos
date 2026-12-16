"use client"

import { zodResolver } from "@hookform/resolvers/zod"
import { Loader2, Plus } from "lucide-react"
import { useState, useTransition } from "react"
import { useForm } from "react-hook-form"
import { toast } from "sonner"

import { CurrencyInput } from "@/components/shared/currency-input"
import { SearchableSelect } from "@/components/shared/searchable-select"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { formatCurrency, todayInJakarta } from "@/lib/utils/format"
import {
  expenseDetailsSchema,
  expenseSchema,
  type ExpenseDetailsInput,
  type ExpenseInput,
} from "@/lib/validations/expense"
import { createExpense, updateExpenseDetails } from "./actions"
import { EXPENSE_PAYMENT_LABELS, type ExpenseCategoryOption, type ExpenseRow } from "./types"

function defaults(location: string): ExpenseInput {
  return {
    idempotency_key: crypto.randomUUID(),
    expense_date: todayInJakarta(),
    location,
    category_id: "",
    description: "",
    amount: 0,
    payment_method: "cash",
    reference_number: "",
    notes: "",
  }
}

function CategoryField({
  value,
  onChange,
  categories,
  invalid,
}: {
  value: string
  onChange: (v: string) => void
  categories: ExpenseCategoryOption[]
  invalid?: boolean
}) {
  return (
    <SearchableSelect
      value={value}
      onChange={onChange}
      options={categories
        .filter((c) => c.isActive || c.id === value)
        .map((c) => ({ value: c.id, label: c.name }))}
      placeholder="Pilih kategori"
      searchPlaceholder="Cari kategori..."
      aria-invalid={invalid}
    />
  )
}

/** Records a new operating expense. */
export function ExpenseFormDialog({
  locations,
  categories,
  defaultLocation,
}: {
  locations: { value: string; label: string }[]
  categories: ExpenseCategoryOption[]
  defaultLocation: string
}) {
  const [open, setOpen] = useState(false)
  const [isPending, startTransition] = useTransition()
  const form = useForm<ExpenseInput>({ resolver: zodResolver(expenseSchema), defaultValues: defaults(defaultLocation) })

  function onSubmit(input: ExpenseInput) {
    startTransition(async () => {
      const result = await createExpense(input)
      if (!result.ok) {
        // Keep the same idempotency key: a retry after a lost response is replayed, not duplicated.
        toast.error("Pengeluaran gagal disimpan", { description: result.error })
        return
      }
      toast.success("Pengeluaran tersimpan", { description: `${input.description} · ${formatCurrency(input.amount)}` })
      setOpen(false)
      form.reset(defaults(input.location))
    })
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !isPending && setOpen(next)}>
      <DialogTrigger asChild>
        <Button>
          <Plus className="size-4" />
          Catat Pengeluaran
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Catat Pengeluaran</DialogTitle>
          <DialogDescription>
            Hanya biaya operasional. Pembelian bahan baku, ayam dan kemasan dicatat di menu Pembelian agar masuk ke nilai
            stok dan HPP, bukan di sini.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="expense_date"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Tanggal</FormLabel>
                    <FormControl>
                      <Input type="date" max={todayInJakarta()} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="location"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Lokasi</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Pilih lokasi" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {locations.map((l) => (
                          <SelectItem key={l.value} value={l.value}>
                            {l.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="category_id"
                render={({ field, fieldState }) => (
                  <FormItem>
                    <FormLabel>Kategori</FormLabel>
                    <FormControl>
                      <CategoryField
                        value={field.value}
                        onChange={field.onChange}
                        categories={categories}
                        invalid={!!fieldState.error}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="amount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Jumlah</FormLabel>
                    <FormControl>
                      <CurrencyInput
                        value={field.value ? String(field.value) : ""}
                        onValueChange={(digits) => field.onChange(digits ? Number(digits) : 0)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Deskripsi</FormLabel>
                  <FormControl>
                    <Input placeholder="Contoh: Token listrik Juni" maxLength={200} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="payment_method"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Metode Pembayaran</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {Object.entries(EXPENSE_PAYMENT_LABELS).map(([value, label]) => (
                          <SelectItem key={value} value={value}>
                            {label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="reference_number"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>No. Referensi (opsional)</FormLabel>
                    <FormControl>
                      <Input placeholder="No. nota / bukti transfer" maxLength={100} {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Catatan (opsional)</FormLabel>
                  <FormControl>
                    <Textarea rows={2} maxLength={500} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="button" variant="outline" disabled={isPending} onClick={() => setOpen(false)}>
                Batal
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
                Simpan
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}

/** Edits the descriptive fields of a posted expense. */
export function EditExpenseDialog({
  expense,
  categories,
  onOpenChange,
}: {
  expense: ExpenseRow | null
  categories: ExpenseCategoryOption[]
  onOpenChange: (open: boolean) => void
}) {
  const [isPending, startTransition] = useTransition()
  const form = useForm<ExpenseDetailsInput>({
    resolver: zodResolver(expenseDetailsSchema),
    values: expense
      ? {
          category_id: expense.categoryId,
          description: expense.description,
          reference_number: expense.referenceNumber ?? "",
          notes: expense.notes ?? "",
        }
      : undefined,
  })

  function onSubmit(input: ExpenseDetailsInput) {
    if (!expense) return
    startTransition(async () => {
      const result = await updateExpenseDetails(expense.id, input)
      if (!result.ok) {
        toast.error("Perubahan gagal disimpan", { description: result.error })
        return
      }
      toast.success("Pengeluaran diperbarui")
      onOpenChange(false)
    })
  }

  return (
    <Dialog open={!!expense} onOpenChange={(next) => !isPending && onOpenChange(next)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Ubah Pengeluaran</DialogTitle>
          <DialogDescription>
            Jumlah, tanggal, lokasi dan metode pembayaran tidak dapat diubah. Jika salah, batalkan pengeluaran ini lalu
            catat ulang.
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <FormField
              control={form.control}
              name="category_id"
              render={({ field, fieldState }) => (
                <FormItem>
                  <FormLabel>Kategori</FormLabel>
                  <FormControl>
                    <CategoryField
                      value={field.value}
                      onChange={field.onChange}
                      categories={categories}
                      invalid={!!fieldState.error}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Deskripsi</FormLabel>
                  <FormControl>
                    <Input maxLength={200} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="reference_number"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>No. Referensi</FormLabel>
                  <FormControl>
                    <Input maxLength={100} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="notes"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Catatan</FormLabel>
                  <FormControl>
                    <Textarea rows={2} maxLength={500} {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button type="button" variant="outline" disabled={isPending} onClick={() => onOpenChange(false)}>
                Batal
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? <Loader2 className="size-4 animate-spin" /> : null}
                Simpan
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  )
}
