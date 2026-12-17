/** Attachment types accepted for invoices and receipts. */
export const ATTACHMENT_TYPES = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
} as const
export type AttachmentExt = keyof typeof ATTACHMENT_TYPES

/** Largest file the server accepts (Vercel limits request bodies to 4.5 MB). */
export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024

/**
 * Detects the type from the file's first bytes, not its name or the type the
 * browser reports, so an HTML or script file renamed to .pdf is refused.
 */
export function detectAttachmentType(bytes: Uint8Array): AttachmentExt | null {
  const at = (i: number, ...sig: number[]) => sig.every((b, k) => bytes[i + k] === b)
  if (at(0, 0x25, 0x50, 0x44, 0x46, 0x2d)) return "pdf" // %PDF-
  if (at(0, 0xff, 0xd8, 0xff)) return "jpg"
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "png"
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "webp" // RIFF....WEBP
  return null
}

/** Storage path for a record's attachment; set_document_attachment accepts only this shape. */
export function attachmentPath(entity: "purchase" | "expense", id: string, ext: AttachmentExt) {
  return `${entity}/${id}/${crypto.randomUUID()}.${ext}`
}
