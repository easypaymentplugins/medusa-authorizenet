// Live sandbox harness: runs the real provider against Authorize.net SANDBOX.
// Usage: npm run build && node --env-file=.env scripts/live-sandbox.mjs   → http://localhost:5179
import { createServer as createHttp } from "node:http"
import { createServer as createHttps } from "node:https"
import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { build } from "esbuild"

const require = createRequire(import.meta.url)
const { AuthorizeNetProviderService } = require("../dist/index.js")

const env = process.env
if (env.AUTHORIZENET_ENVIRONMENT && env.AUTHORIZENET_ENVIRONMENT !== "sandbox") {
  throw new Error("This harness only runs against the sandbox")
}
const SANDBOX = "https://apitest.authorize.net/xml/v1/request.api"
const auth = { name: env.AUTHORIZENET_API_LOGIN_ID, transactionKey: env.AUTHORIZENET_TRANSACTION_KEY }

const logger = { info: console.log, warn: console.warn, error: console.error, debug: () => {} }
const makeProvider = (capture) =>
  new AuthorizeNetProviderService(
    { logger },
    {
      api_login_id: auth.name,
      transaction_key: auth.transactionKey,
      signature_key: env.AUTHORIZENET_SIGNATURE_KEY,
      environment: "sandbox",
      capture,
      payment_methods: { card: true, echeck: true, google_pay: true, apple_pay: true },
    }
  )

/** Public Client Key: from .env, or read from the account (getMerchantDetails). */
const loadConfig = async () => {
  let clientKey = env.AUTHORIZENET_CLIENT_KEY
  if (!clientKey) {
    const r = await fetch(SANDBOX, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ getMerchantDetailsRequest: { merchantAuthentication: auth } }),
    })
    const j = JSON.parse((await r.text()).replace(/^﻿/, ""))
    if (j.messages?.resultCode !== "Ok") return { error: `Authorize.net: ${j.messages?.message?.[0]?.text}` }
    clientKey = j.publicClientKey
    if (!clientKey) return { error: "No Public Client Key on this account. Create one under Account → Security Settings → Manage Public Client Key and set AUTHORIZENET_CLIENT_KEY in .env." }
  }
  return { apiLoginId: auth.name, clientKey, gatewayId: env.AUTHORIZENET_GATEWAY_ID }
}

const bundle = await build({
  entryPoints: ["examples/live/live.tsx"],
  bundle: true,
  write: false,
  format: "iife",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"development"' },
  logLevel: "warning",
})
const files = {
  "/": ["text/html", readFileSync("examples/live/index.html")],
  "/live.js": ["text/javascript", Buffer.from(bundle.outputFiles[0].contents)],
  "/styles.css": ["text/css", readFileSync("src/react/styles.css")],
}

const readJson = (req) =>
  new Promise((resolve, reject) => {
    let s = ""
    req.on("data", (c) => (s += c))
    req.on("end", () => {
      try {
        resolve(s ? JSON.parse(s) : {})
      } catch (e) {
        reject(e)
      }
    })
  })

const send = (res, code, body) => {
  res.writeHead(code, { "Content-Type": "application/json" })
  res.end(JSON.stringify(body))
}

const sessionId = () => `payses_live_${Date.now().toString(36)}`

// Accept.js refuses plain HTTP (E_WC_02), even on localhost. Use a local self-signed cert when present.
const tls = existsSync(".certs/localhost.pem")
  ? { cert: readFileSync(".certs/localhost.pem"), key: readFileSync(".certs/localhost-key.pem") }
  : null
const handler = async (req, res) => {
  try {
    if (req.method === "GET" && files[req.url]) {
      const [type, body] = files[req.url]
      res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" })
      return res.end(body)
    }
    if (req.method === "GET" && req.url === "/config") return send(res, 200, await loadConfig())
    if (req.method !== "POST") return send(res, 404, { message: "not found" })

    const body = await readJson(req)
    const provider = makeProvider(!!body.capture)

    if (req.url === "/api/pay") {
      const init = await provider.initiatePayment({
        amount: body.amount,
        currency_code: "usd",
        data: { session_id: sessionId(), ...body.result, email: "sandbox-shopper@example.com" },
      })
      console.log("initiate →", init.status)
      const auth = await provider.authorizePayment({ data: init.data })
      console.log("authorize →", auth.status, auth.data.transaction_id)
      return send(res, 200, { status: auth.status, data: auth.data })
    }
    if (req.url === "/api/capture") return send(res, 200, await provider.capturePayment({ data: body.data }))
    if (req.url === "/api/void") return send(res, 200, await provider.cancelPayment({ data: body.data }))
    if (req.url === "/api/refund") return send(res, 200, await provider.refundPayment({ data: body.data, amount: body.amount }))
    if (req.url === "/api/status") {
      const st = await provider.getPaymentStatus({ data: body.data })
      const rt = await provider.retrievePayment({ data: body.data })
      return send(res, 200, { status: st.status, transaction: rt.data.transaction, data: body.data })
    }
    send(res, 404, { message: "not found" })
  } catch (e) {
    console.error("✗", e.message)
    send(res, 400, { message: e.message })
  }
}
;(tls ? createHttps(tls, handler) : createHttp(handler)).listen(5179, () =>
  console.log(`Live sandbox harness → ${tls ? "https" : "http"}://localhost:5179`)
)
