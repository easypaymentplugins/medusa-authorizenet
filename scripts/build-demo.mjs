// Builds examples/demo into a static page at examples/demo/dist.
import { build } from "esbuild"
import { copyFileSync, mkdirSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

const out = "examples/demo/dist"
mkdirSync(out, { recursive: true })
await build({
  entryPoints: ["examples/demo/demo.tsx"],
  bundle: true,
  format: "iife",
  jsx: "automatic",
  minify: true,
  outfile: `${out}/demo.js`,
  define: { "process.env.NODE_ENV": '"production"' },
  logLevel: "warning",
})
copyFileSync("examples/demo/index.html", `${out}/index.html`)
copyFileSync("src/react/styles.css", `${out}/styles.css`)
console.log(`demo: ${out}/index.html`)
console.log(`open: ${pathToFileURL(resolve(out, "index.html")).href}`)
