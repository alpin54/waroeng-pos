"use client"

import { FileUp, Loader2, Paperclip, Trash2 } from "lucide-react"
import { useRef, useState, useTransition } from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { MAX_ATTACHMENT_BYTES } from "@/lib/utils/file-type"
import {
  attachmentLink,
  removeAttachment,
  uploadAttachment,
  type AttachmentEntity,
} from "./actions"

const COMPRESS_ABOVE = 1.5 * 1024 * 1024

/** Phone photos of receipts are often 5–10 MB: shrink to ≤2000 px JPEG first. */
async function shrinkImage(file: File): Promise<File> {
  if (!file.type.startsWith("image/") || file.size <= COMPRESS_ABOVE)
    return file
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement("canvas")
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas
      .getContext("2d")
      ?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.82),
    )
    return blob
      ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", {
          type: "image/jpeg",
        })
      : file
  } catch {
    return file
  }
}

export function AttachmentButton({
  entity,
  id,
  hasAttachment,
  label,
}: {
  entity: AttachmentEntity
  id: string
  hasAttachment: boolean
  /** Document name for screen readers, e.g. the invoice number. */
  label: string
}) {
  const input = useRef<HTMLInputElement>(null)
  const [isPending, startTransition] = useTransition()
  const [busy, setBusy] = useState(false)

  function pick() {
    input.current?.click()
  }

  async function onFile(file: File | undefined) {
    if (!file) return
    setBusy(true)
    const prepared = await shrinkImage(file)
    setBusy(false)
    if (prepared.size > MAX_ATTACHMENT_BYTES) {
      toast.error("Ukuran berkas maksimal 4 MB")
      return
    }
    const form = new FormData()
    form.set("entity", entity)
    form.set("id", id)
    form.set("file", prepared)
    startTransition(async () => {
      const result = await uploadAttachment(form)
      if (result.ok)
        toast.success(hasAttachment ? "Lampiran diganti" : "Lampiran diunggah")
      else toast.error(result.error)
    })
  }

  function view() {
    // Open the tab now (inside the click) so pop-up blockers allow it.
    const tab = window.open("", "_blank")
    startTransition(async () => {
      const result = await attachmentLink(entity, id)
      if (result.ok && tab) {
        tab.opener = null
        tab.location.href = result.data.url
      } else {
        tab?.close()
        toast.error(result.ok ? "Pop-up diblokir browser" : result.error)
      }
    })
  }

  function remove() {
    startTransition(async () => {
      const result = await removeAttachment(entity, id)
      if (result.ok) toast.success("Lampiran dilepas")
      else toast.error(result.error)
    })
  }

  const working = isPending || busy
  const picker = (
    <input
      ref={input}
      type="file"
      accept="application/pdf,image/jpeg,image/png,image/webp"
      className="hidden"
      onChange={(e) => {
        void onFile(e.target.files?.[0])
        e.target.value = ""
      }}
    />
  )

  if (!hasAttachment) {
    return (
      <>
        {picker}
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          disabled={working}
          onClick={pick}
          aria-label={`Unggah lampiran ${label}`}
          title="Unggah lampiran"
        >
          {working ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <FileUp className="size-4 text-muted-foreground" />
          )}
        </Button>
      </>
    )
  }

  return (
    <>
      {picker}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-8"
            disabled={working}
            aria-label={`Lampiran ${label}`}
            title="Lampiran"
          >
            {working ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Paperclip className="size-4 text-primary" />
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={view}>
            <Paperclip className="size-4" />
            Lihat lampiran
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={pick}>
            <FileUp className="size-4" />
            Ganti lampiran
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={remove}>
            <Trash2 className="size-4" />
            Lepas lampiran
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}
