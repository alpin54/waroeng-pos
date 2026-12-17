// Lets node:test import the app's TypeScript modules directly (Node strips
// types natively): resolves the "@/..." alias and extensionless imports to
// files under src/, and stubs Next's "server-only" marker. Only modules
// without JSX can be imported this way.
import fs from "node:fs"
import path from "node:path"
import { registerHooks } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../src")
const EXTENSIONS = [".ts", ".tsx", "/index.ts"]

function existing(base) {
  if (path.extname(base) && fs.existsSync(base)) return base
  for (const ext of EXTENSIONS) if (fs.existsSync(base + ext)) return base + ext
  return null
}

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "server-only") return { url: "data:text/javascript,export {}", shortCircuit: true }
    let target = null
    if (specifier.startsWith("@/")) target = existing(path.join(src, specifier.slice(2)))
    else if (specifier.startsWith(".") && context.parentURL?.startsWith("file:")) {
      const parent = fileURLToPath(context.parentURL)
      if (parent.startsWith(src)) target = existing(path.resolve(path.dirname(parent), specifier))
    }
    if (!target) return next(specifier, context)
    // App sources are ES modules; say so instead of letting Node guess.
    return { url: pathToFileURL(target).href, format: target.endsWith(".ts") ? "module-typescript" : undefined, shortCircuit: true }
  },
})
