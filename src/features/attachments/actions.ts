"use server"

import { revalidatePath } from "next/cache"
import { unstable_rethrow } from "next/navigation"

import { assertRole, getSessionUser } from "@/lib/auth/session"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"
import { toUserMessage, type ActionResult } from "@/lib/utils/errors"
import { ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES, attachmentPath, detectAttachmentType } from "@/lib/utils/file-type"

const BUCKET = "attachments"
const TABLE = { purchase: "purchases", expense: "expenses" } as const
export type AttachmentEntity = keyof typeof TABLE

const PAGES: Record<AttachmentEntity, string> = { purchase: "/purchases/history", expense: "/expenses" }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Owner/admin who can see the record through RLS. Returns the user client
 * and the record's current attachment path.
 */
async function visibleRecord(entity: unknown, id: unknown) {
  if (entity !== "purchase" && entity !== "expense") throw new Error("Jenis dokumen tidak dikenal")
  if (typeof id !== "string" || !UUID.test(id)) throw new Error("Dokumen tidak ditemukan")
  const session = await getSessionUser()
  assertRole(session, ["owner", "admin"])
  const supabase = await createClient()
  const { data, error } = await supabase.from(TABLE[entity]).select("id, attachment_url").eq("id", id).maybeSingle()
  if (error || !data) throw new Error(entity === "purchase" ? "Pembelian tidak ditemukan" : "Pengeluaran tidak ditemukan")
  return { supabase, entity: entity as AttachmentEntity, id, current: (data.attachment_url as string | null) ?? null }
}

// Lets Next's own control flow (redirect to /login) through, turns the rest
// into a message for the operator.
function failure(e: unknown, fallback: string) {
  unstable_rethrow(e)
  return { ok: false as const, error: e instanceof Error && e.message ? e.message : fallback }
}

export async function uploadAttachment(form: FormData): Promise<ActionResult> {
  try {
    const { supabase, entity, id } = await visibleRecord(form.get("entity"), form.get("id"))
    const file = form.get("file")
    if (!(file instanceof File) || file.size === 0) return { ok: false, error: "Pilih berkas terlebih dahulu" }
    if (file.size > MAX_ATTACHMENT_BYTES) return { ok: false, error: "Ukuran berkas maksimal 4 MB" }

    const bytes = new Uint8Array(await file.arrayBuffer())
    const ext = detectAttachmentType(bytes)
    if (!ext) return { ok: false, error: "Berkas harus PDF, JPG, PNG, atau WEBP" }

    const path = attachmentPath(entity, id, ext)
    const admin = createAdminClient()
    const { error: uploadError } = await admin.storage
      .from(BUCKET)
      .upload(path, bytes, { contentType: ATTACHMENT_TYPES[ext], upsert: false })
    if (uploadError) return { ok: false, error: "Gagal mengunggah berkas. Silakan coba lagi." }

    // The database checks access again and audits; undo the upload if it refuses.
    const { error } = await supabase.rpc("set_document_attachment", { p_entity: entity, p_id: id, p_path: path })
    if (error) {
      await admin.storage.from(BUCKET).remove([path])
      return { ok: false, error: toUserMessage(error) }
    }
    revalidatePath(PAGES[entity])
    return { ok: true, data: undefined }
  } catch (e) {
    return failure(e, "Gagal mengunggah lampiran")
  }
}

/** Short-lived link to view the attachment of a record the user can see. */
export async function attachmentLink(entity: AttachmentEntity, id: string): Promise<ActionResult<{ url: string }>> {
  try {
    const record = await visibleRecord(entity, id)
    const path = record.current
    // Only files stored for this record are signed, whatever the column holds.
    if (!path || !path.startsWith(`${record.entity}/${record.id}/`)) return { ok: false, error: "Belum ada lampiran" }
    const { data, error } = await createAdminClient().storage.from(BUCKET).createSignedUrl(path, 120)
    if (error || !data) return { ok: false, error: "Lampiran tidak dapat dibuka" }
    return { ok: true, data: { url: data.signedUrl } }
  } catch (e) {
    return failure(e, "Lampiran tidak dapat dibuka")
  }
}

/** Unlinks the attachment. The file stays in storage and in the audit log. */
export async function removeAttachment(entity: AttachmentEntity, id: string): Promise<ActionResult> {
  try {
    const { supabase } = await visibleRecord(entity, id)
    const { error } = await supabase.rpc("set_document_attachment", { p_entity: entity, p_id: id, p_path: null })
    if (error) return { ok: false, error: toUserMessage(error) }
    revalidatePath(PAGES[entity])
    return { ok: true, data: undefined }
  } catch (e) {
    return failure(e, "Gagal menghapus lampiran")
  }
}
