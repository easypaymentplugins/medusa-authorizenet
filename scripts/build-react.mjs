// Bundles the storefront UI kit (ESM + CJS) and copies its stylesheet.
import { build } from "esbuild"
import { copyFileSync, mkdirSync } from "node:fs"

const shared = {
  entryPoints: ["src/react/index.ts"],
  bundle: true,
  platform: "browser",
  target: ["es2020", "safari14"],
  jsx: "automatic",
  external: ["react", "react-dom", "react/jsx-runtime"],
  // Next.js App Router: these components hold state, so mark the entry as client-only.
  banner: { js: '"use client";' },
  legalComments: "none",
  sourcemap: true,
  logLevel: "warning",
}

mkdirSync("dist/react", { recursive: true })
await Promise.all([
  build({ ...shared, format: "esm", outfile: "dist/react/index.mjs" }),
  build({ ...shared, format: "cjs", outfile: "dist/react/index.js" }),
])
copyFileSync("src/react/styles.css", "dist/react/styles.css")
console.log("react: dist/react/{index.mjs,index.js,styles.css}")
