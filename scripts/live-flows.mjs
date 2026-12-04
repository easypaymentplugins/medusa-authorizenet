// End-to-end provider flows against the Authorize.net SANDBOX (real API calls).
// Usage: npm run build:server && node --env-file=.env scripts/live-flows.mjs
import { createRequire } from "node:module"
import { createHmac, randomUUID } from "node:crypto"

const require = createRequire(import.meta.url)
const { AuthorizeNetProviderService } = require("../dist/index.js")

const env = process.env
if ((env.AUTHORIZENET_ENVIRONMENT ?? "sandbox") !== "sandbox") throw new Error("sandbox only")
const API = "https://apitest.authorize.net/xml/v1/request.api"
const call = async (payload) => {
  const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })
  return JSON.parse((await r.text()).replace(/^﻿/, ""))
}
const auth = { name: env.AUTHORIZENET_API_LOGIN_ID, transactionKey: env.AUTHORIZENET_TRANSACTION_KEY }

const details = await call({ getMerchantDetailsRequest: { merchantAuthentication: auth } })
const clientKey = env.AUTHORIZENET_CLIENT_KEY ?? details.publicClientKey

/** Same call Accept.js makes in the browser: card → one-time opaque token. */
const tokenizeCard = async ({ number = "4111111111111111", exp = "122029", cvc = "123" } = {}) => {
  const r = await call({
    securePaymentContainerRequest: {
      merchantAuthentication: { name: auth.name, clientKey },
      data: { type: "TOKEN", id: randomUUID(), token: { cardNumber: number, expirationDate: exp, cardCode: cvc } },
    },
  })
  if (r.messages?.resultCode !== "Ok") throw new Error("tokenize: " + r.messages?.message?.[0]?.text)
  return r.opaqueData
}

const logger = { info() {}, warn() {}, error: console.error, debug() {} }
const provider = (capture = false) =>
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

const results = []
const step = async (name, fn, expectError) => {
  try {
    const out = await fn()
    const ok = !expectError
    results.push({ ok, name, note: ok ? out ?? "" : "expected an error but it succeeded" })
    return out
  } catch (e) {
    const ok = expectError ? expectError.test(e.message) : false
    results.push({ ok, name, note: e.message })
  }
}
const session = (tag) => `payses_live_${tag}_${Date.now().toString(36)}`

const newSession = async (p, amount, extra = {}) => {
  const opaque = await tokenizeCard(extra.card)
  const init = await p.initiatePayment({
    amount,
    currency_code: "usd",
    data: {
      session_id: session(extra.tag ?? "x"),
      payment_method: "card",
      opaque_data: opaque,
      email: "sandbox-shopper@example.com",
      billing_address: {
        first_name: "Test",
        last_name: "Shopper",
        address_1: "1 Main St",
        city: "Bellevue",
        province: "WA",
        postal_code: extra.zip ?? "98004",
        country_code: "us",
      },
    },
  })
  return init.data
}

// ---------------------------------------------------------------- flow A: auth → capture → refund paths
let A
await step("A1 card authorize-only", async () => {
  const p = provider(false)
  const data = await newSession(p, 12.5, { tag: "A" })
  const r = await p.authorizePayment({ data })
  if (r.status !== "authorized") throw new Error("status " + r.status)
  A = r.data
  return `transId ${A.transaction_id}, ${A.account_type} ${A.account_number}, auth ${A.auth_code}`
})
await step("A2 idempotent re-authorize (no new charge)", async () => {
  const r = await provider().authorizePayment({ data: A })
  if (r.data.transaction_id !== A.transaction_id) throw new Error("new transaction created!")
  return `same transId ${r.data.transaction_id}`
})
await step("A3 status = authorized (live lookup)", async () => {
  const r = await provider().getPaymentStatus({ data: A })
  if (r.status !== "authorized") throw new Error("status " + r.status)
  return r.status
})
await step("A4 capture", async () => {
  const r = await provider().capturePayment({ data: A })
  A = r.data
  return `status ${A.status}, captured ${A.captured_amount}`
})
await step("A5 status = captured (live lookup)", async () => {
  const r = await provider().getPaymentStatus({ data: A })
  if (r.status !== "captured") throw new Error("status " + r.status)
  return r.status
})
await step("A6 partial refund before settlement is blocked", () => provider().refundPayment({ data: A, amount: 1 }), /not settled yet/)
await step("A7 full refund before settlement → void", async () => {
  const r = await provider().refundPayment({ data: A, amount: 12.5 })
  A = r.data
  if (A.status !== "voided") throw new Error("status " + A.status)
  return "voided"
})
await step("A8 status = canceled (live lookup)", async () => {
  const r = await provider().getPaymentStatus({ data: A })
  if (r.status !== "canceled") throw new Error("status " + r.status)
  return r.status
})

// ---------------------------------------------------------------- flow B: auth → cancel
await step("B1 authorize then cancel (void)", async () => {
  const p = provider(false)
  const r = await p.authorizePayment({ data: await newSession(p, 7.25, { tag: "B" }) })
  const c = await p.cancelPayment({ data: r.data })
  const s = await p.getPaymentStatus({ data: c.data })
  if (s.status !== "canceled") throw new Error("status " + s.status)
  return `transId ${r.data.transaction_id} → ${s.status}`
})

// ---------------------------------------------------------------- flow C: auth+capture in one step
let C
await step("C1 authorize+capture (capture: true)", async () => {
  const p = provider(true)
  const r = await p.authorizePayment({ data: await newSession(p, 21.99, { tag: "C", card: { number: "5424000000000015" } }) })
  if (r.status !== "captured") throw new Error("status " + r.status)
  C = r.data
  const s = await p.getPaymentStatus({ data: C })
  return `transId ${C.transaction_id} ${C.account_type} → remote ${s.status}`
})

// ---------------------------------------------------------------- flow D: decline + token reuse
await step("D1 decline (ZIP 46282) surfaces gateway reason", async () => {
  const p = provider(false)
  return p.authorizePayment({ data: await newSession(p, 3.0, { tag: "D", zip: "46282" }) })
}, /declined/i)
await step("D2 reused token is rejected", async () => {
  const p = provider(false)
  const data = await newSession(p, 4.0, { tag: "D2", card: { number: "370000000000002", cvc: "1234" } })
  await p.authorizePayment({ data }) // uses the token
  return p.authorizePayment({ data: { ...data, session_id: session("D2b") } }) // same opaque_data again
}, /./)

// ---------------------------------------------------------------- flow E: webhook resolution
await step("E1 signed webhook resolves session via live lookup", async () => {
  if (!C) throw new Error("needs C1")
  const body = {
    notificationId: randomUUID(),
    eventType: "net.authorize.payment.authcapture.created",
    eventDate: new Date().toISOString(),
    webhookId: randomUUID(),
    payload: { responseCode: 1, authAmount: 21.99, entityName: "transaction", id: C.transaction_id },
  }
  const raw = JSON.stringify(body)
  const sig = "sha512=" + createHmac("sha512", env.AUTHORIZENET_SIGNATURE_KEY).update(raw).digest("hex").toUpperCase()
  const r = await provider().getWebhookActionAndData({ data: body, rawData: raw, headers: { "x-anet-signature": sig } })
  if (r.action !== "captured" || r.data?.session_id !== C.session_id) throw new Error(JSON.stringify(r))
  return `action ${r.action}, session ${r.data.session_id}`
})
await step("E2 webhook with wrong signature is ignored", async () => {
  const r = await provider().getWebhookActionAndData({ data: {}, rawData: "{}", headers: { "x-anet-signature": "sha512=00" } })
  if (r.action !== "not_supported") throw new Error(r.action)
  return "not_supported"
})

// ---------------------------------------------------------------- report
const pad = (s, n) => (s + " ".repeat(n)).slice(0, n)
console.log("\nLive sandbox results\n")
for (const r of results) console.log(`${r.ok ? "✔" : "✘"} ${pad(r.name, 52)} ${typeof r.note === "string" ? r.note : JSON.stringify(r.note)}`)
const failed = results.filter((r) => !r.ok).length
console.log(`\n${results.length - failed}/${results.length} passed`)
process.exit(failed ? 1 : 0)
