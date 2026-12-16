"use client"

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"

import { formatDateTime, formatNumber } from "@/lib/utils/format"
import { ORDER_TYPE_LABELS, type ReceiptData } from "./types"

export type PaperWidth = "58" | "80"

const rp = (value: number) => formatNumber(Math.round(value))

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={strong ? "flex justify-between font-bold" : "flex justify-between"}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  )
}

/** Thermal receipt body. Sized in mm so it prints 1:1 on 58/80mm paper. */
export function Receipt({ data, width }: { data: ReceiptData; width: PaperWidth }) {
  return (
    <div
      className="receipt bg-white font-mono text-black"
      style={{
        width: width === "58" ? "48mm" : "72mm",
        fontSize: width === "58" ? "10px" : "11.5px",
        lineHeight: 1.35,
      }}
    >
      <div className="text-center">
        {data.copyLabel ? <p className="mb-1 font-bold">*** {data.copyLabel} ***</p> : null}
        <p className="text-[1.25em] font-bold">{data.restaurantName}</p>
        <p className="font-bold">{data.outletName}</p>
        {data.outletAddress ? <p>{data.outletAddress}</p> : null}
        {data.outletPhone ? <p>Telp. {data.outletPhone}</p> : null}
      </div>
      <hr className="my-1.5 border-dashed border-black" />
      <Row label="No" value={data.invoiceNumber} />
      <Row label="Waktu" value={formatDateTime(data.soldAt)} />
      <Row label="Kasir" value={data.cashierName} />
      <Row
        label="Tipe"
        value={`${ORDER_TYPE_LABELS[data.orderType]}${data.tableNumber ? ` · Meja ${data.tableNumber}` : ""}`}
      />
      <hr className="my-1.5 border-dashed border-black" />
      {data.items.map((item, index) => (
        <div key={index} className="mb-1">
          <p>{item.name}</p>
          <Row label={`  ${formatNumber(item.quantity)} x ${rp(item.unitPrice)}`} value={rp(item.quantity * item.unitPrice)} />
          {item.discount > 0 ? <Row label="  Diskon item" value={`-${rp(item.discount)}`} /> : null}
          {item.notes ? <p className="pl-2 italic">* {item.notes}</p> : null}
        </div>
      ))}
      <hr className="my-1.5 border-dashed border-black" />
      <Row label="Subtotal" value={rp(data.subtotal)} />
      {data.discount > 0 ? <Row label="Diskon" value={`-${rp(data.discount)}`} /> : null}
      {data.tax > 0 ? <Row label="Pajak" value={rp(data.tax)} /> : null}
      {data.serviceCharge > 0 ? <Row label="Service" value={rp(data.serviceCharge)} /> : null}
      <Row label="TOTAL" value={`Rp ${rp(data.grandTotal)}`} strong />
      <hr className="my-1.5 border-dashed border-black" />
      {data.payments.map((p, index) => (
        <Row key={index} label={p.method} value={rp(p.amount)} />
      ))}
      {data.cashReceived !== null ? <Row label="Tunai Diterima" value={rp(data.cashReceived)} /> : null}
      {data.change !== null ? <Row label="Kembalian" value={rp(data.change)} strong /> : null}
      {data.statusLabel ? <p className="mt-1.5 text-center font-bold">*** {data.statusLabel} ***</p> : null}
      <hr className="my-1.5 border-dashed border-black" />
      <p className="text-center whitespace-pre-line">{data.footer || "Terima kasih atas kunjungan Anda!"}</p>
    </div>
  )
}

/**
 * Renders the receipt into a body-level node that is the only thing visible
 * when printing (see `.print-root` rules in globals.css), then opens the
 * browser print dialog.
 */
export function usePrintReceipt() {
  const [job, setJob] = useState<{ data: ReceiptData; width: PaperWidth; id: number } | null>(null)

  useEffect(() => {
    if (!job) return
    const style = document.createElement("style")
    style.textContent = `@page { size: ${job.width}mm auto; margin: 2mm; }`
    document.head.appendChild(style)
    const frame = requestAnimationFrame(() => window.print())
    const cleanup = () => {
      style.remove()
      setJob(null)
    }
    window.addEventListener("afterprint", cleanup, { once: true })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("afterprint", cleanup)
      style.remove()
    }
  }, [job])

  const portal =
    job && typeof document !== "undefined"
      ? createPortal(
          <div className="print-root">
            <Receipt data={job.data} width={job.width} />
          </div>,
          document.body
        )
      : null

  return {
    print: (data: ReceiptData, width: PaperWidth) => setJob({ data, width, id: Date.now() }),
    portal,
  }
}
