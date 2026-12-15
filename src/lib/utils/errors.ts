type DbError = { message?: string; code?: string } | null | undefined

/**
 * Turns a Supabase/PostgREST error into a message that is safe and useful
 * to show an operator. Business-rule errors raised by our RPCs are already
 * written in Indonesian (errcode P0001 / 42501 or plain RAISE) and are
 * passed through; low-level errors are replaced with a generic message so
 * table names and SQL details are never leaked to the UI.
 */
export function toUserMessage(error: DbError, fallback = "Terjadi kesalahan. Silakan coba lagi.") {
  if (!error?.message) return fallback

  const code = error.code ?? ""
  if (code === "P0001" || code === "42501" || code === "") {
    return error.message
  }
  if (code === "23505") return "Data yang sama sudah ada."
  if (code === "23503") return "Data terkait tidak ditemukan atau masih digunakan."
  if (code === "23514") return "Data tidak memenuhi aturan validasi."
  if (code === "PGRST202") return "Fungsi database belum tersedia. Pastikan migrasi terbaru sudah dijalankan."

  return fallback
}

export type ActionResult<T = undefined> = { ok: true; data: T } | { ok: false; error: string }
