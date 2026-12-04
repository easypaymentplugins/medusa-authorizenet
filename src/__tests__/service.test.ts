import { test } from "node:test"
import assert from "node:assert/strict"
import { createHmac } from "crypto"
import { AuthorizeNetProviderService } from "../service"
import type { FetchLike } from "../client"

type Call = { root: string; body: any }

/** Fake Authorize.net endpoint. `handler` returns the JSON body per request root name. */
const fakeFetch = (handler: (root: string, body: any) => any) => {
  const calls: Call[] = []
  const fetch: FetchLike = async (_url, init) => {
    const parsed = JSON.parse(init.body)
    const root = Object.keys(parsed)[0]
    calls.push({ root, body: parsed[root] })
    const res = handler(root, parsed[root])
    return { ok: true, status: 200, text: async () => "﻿" + JSON.stringify(res) }
  }
  return { fetch, calls }
}

const ok = (transactionResponse: any) => ({
  messages: { resultCode: "Ok", message: [{ code: "I00001", text: "Successful." }] },
  transactionResponse,
})

const make = (fetch: FetchLike, opts: Record<string, unknown> = {}) =>
  new AuthorizeNetProviderService(
    { authorizeNetFetch: fetch } as any,
    { api_login_id: "login", transaction_key: "key", ...opts } as any
  )

const OPAQUE = { dataDescriptor: "COMMON.ACCEPT.INAPP.PAYMENT", dataValue: "nonce123" }

test("validateOptions requires credentials", () => {
  assert.throws(() => AuthorizeNetProviderService.validateOptions({}), /api_login_id/)
  assert.throws(() => AuthorizeNetProviderService.validateOptions({ api_login_id: "x" }), /transaction_key/)
  assert.throws(
    () => AuthorizeNetProviderService.validateOptions({ api_login_id: "x", transaction_key: "y", environment: "prod" }),
    /environment/
  )
})

test("initiatePayment rejects unsupported currency and stores nonce", async () => {
  const { fetch } = fakeFetch(() => ({}))
  const svc = make(fetch)
  await assert.rejects(svc.initiatePayment({ amount: 10, currency_code: "eur", data: {} }), /USD only/)

  const out = await svc.initiatePayment({
    amount: 10.5,
    currency_code: "usd",
    data: { session_id: "payses_1", opaque_data: OPAQUE, card_number: "4111111111111111" },
  })
  assert.equal(out.id, "payses_1")
  assert.equal(out.status, "pending")
  assert.deepEqual(out.data!.opaque_data, OPAQUE)
  assert.equal(out.data!.amount, 10.5)
  assert.equal((out.data as any).card_number, undefined, "unknown fields are not stored")
})

test("authorizePayment sends authOnly in schema order and strips nonce", async () => {
  const { fetch, calls } = fakeFetch(() =>
    ok({ responseCode: "1", transId: "6001", authCode: "ABC", accountNumber: "XXXX1111", accountType: "Visa" })
  )
  const svc = make(fetch)
  const res = await svc.authorizePayment({
    data: {
      session_id: "payses_01ABCDEFGHIJKLMNOPQRSTUV",
      amount: 25,
      opaque_data: OPAQUE,
      email: "a@b.co",
      billing_address: { first_name: "Ann", address_1: "1 Main", postal_code: "10001", country_code: "us" },
    },
  })
  assert.equal(res.status, "authorized")
  assert.equal(res.data!.transaction_id, "6001")
  assert.equal(res.data!.opaque_data, undefined)

  const tr = calls[0].body.transactionRequest
  assert.equal(calls[0].root, "createTransactionRequest")
  assert.deepEqual(Object.keys(calls[0].body), ["merchantAuthentication", "transactionRequest"])
  assert.equal(tr.transactionType, "authOnlyTransaction")
  assert.equal(tr.amount, "25.00")
  assert.deepEqual(Object.keys(tr), ["transactionType", "amount", "payment", "solution", "order", "customer", "billTo"])
  assert.deepEqual(tr.solution, { id: "AAA100302" }, "sandbox Solution ID")
  assert.equal(tr.order.invoiceNumber.length, 20)
  assert.equal(tr.billTo.country, "US")
  assert.equal(tr.order.description, "EasyPayment session payses_01ABCDEFGHIJKLMNOPQRSTUV")

  // idempotent: second call does not hit the API
  const again = await svc.authorizePayment({ data: res.data })
  assert.equal(again.status, "authorized")
  assert.equal(calls.length, 1)
})

test("capture: true uses authCaptureTransaction", async () => {
  const { fetch, calls } = fakeFetch(() => ok({ responseCode: "1", transId: "7" }))
  const res = await make(fetch, { capture: true }).authorizePayment({ data: { amount: 5, opaque_data: OPAQUE } })
  assert.equal(res.status, "captured")
  assert.equal(calls[0].body.transactionRequest.transactionType, "authCaptureTransaction")
})

test("declines surface the gateway message", async () => {
  const { fetch } = fakeFetch(() => ({
    messages: { resultCode: "Error", message: [{ code: "E00027", text: "The transaction was unsuccessful." }] },
    transactionResponse: { responseCode: "2", errors: [{ errorCode: "2", errorText: "This transaction has been declined." }] },
  }))
  await assert.rejects(
    make(fetch).authorizePayment({ data: { amount: 5, opaque_data: OPAQUE } }),
    /Payment declined: This transaction has been declined/
  )
})

test("authorize without nonce is rejected", async () => {
  const { fetch } = fakeFetch(() => ({}))
  await assert.rejects(make(fetch).authorizePayment({ data: { amount: 5 } }), /No payment token/)
})

test("capturePayment uses priorAuthCapture with refTransId", async () => {
  const { fetch, calls } = fakeFetch(() => ok({ responseCode: "1", transId: "6001" }))
  const out = await make(fetch).capturePayment({ data: { transaction_id: "6001", amount: 12.3, status: "authorized" } })
  assert.equal(out.data!.status, "captured")
  const tr = calls[0].body.transactionRequest
  assert.deepEqual(tr, {
    transactionType: "priorAuthCaptureTransaction",
    amount: "12.30",
    solution: { id: "AAA100302" },
    refTransId: "6001",
  })
  assert.deepEqual(Object.keys(tr), ["transactionType", "amount", "solution", "refTransId"], "XSD order")
})

test("refund of settled tx sends last4 + XXXX", async () => {
  const { fetch, calls } = fakeFetch((root) =>
    root === "getTransactionDetailsRequest"
      ? {
          messages: { resultCode: "Ok", message: [] },
          transaction: {
            transId: "6001",
            transactionStatus: "settledSuccessfully",
            settleAmount: 20,
            payment: { creditCard: { cardNumber: "XXXX4242", expirationDate: "XXXX" } },
          },
        }
      : ok({ responseCode: "1", transId: "9001" })
  )
  const out = await make(fetch).refundPayment({ amount: 5, data: { transaction_id: "6001", status: "captured" } })
  const tr = calls[1].body.transactionRequest
  assert.equal(tr.transactionType, "refundTransaction")
  assert.equal(tr.payment.creditCard.cardNumber, "4242")
  assert.equal(tr.amount, "5.00")
  assert.equal(out.data!.refunded_amount, 5)
  assert.equal(out.data!.status, "captured")
  assert.deepEqual(out.data!.refund_transaction_ids, ["9001"])
})

test("refund of unsettled tx: full → void, partial → error", async () => {
  const details = {
    messages: { resultCode: "Ok", message: [] },
    transaction: { transId: "6001", transactionStatus: "capturedPendingSettlement", authAmount: 20 },
  }
  const full = fakeFetch((root) => (root === "getTransactionDetailsRequest" ? details : ok({ responseCode: "1" })))
  const out = await make(full.fetch).refundPayment({ amount: 20, data: { transaction_id: "6001" } })
  assert.equal(full.calls[1].body.transactionRequest.transactionType, "voidTransaction")
  assert.equal(out.data!.status, "voided")

  const part = fakeFetch(() => details)
  await assert.rejects(
    make(part.fetch).refundPayment({ amount: 5, data: { transaction_id: "6001" } }),
    /not settled yet/
  )
})

test("deletePayment voids only open authorizations", async () => {
  const { fetch, calls } = fakeFetch(() => ok({ responseCode: "1" }))
  const svc = make(fetch)
  await svc.deletePayment({ data: { amount: 5 } })
  assert.equal(calls.length, 0)
  await svc.deletePayment({ data: { transaction_id: "1", status: "authorized" } })
  assert.equal(calls[0].body.transactionRequest.transactionType, "voidTransaction")
})

test("webhook: verifies signature and resolves session from order description", async () => {
  const { fetch } = fakeFetch(() => ({
    messages: { resultCode: "Ok", message: [] },
    transaction: {
      transId: "6001",
      transactionStatus: "capturedPendingSettlement",
      authAmount: 20,
      order: { invoiceNumber: "payses_1", description: "EasyPayment session payses_1" },
    },
  }))
  const svc = make(fetch, { signature_key: "SIGKEY" })
  const body = {
    notificationId: "n1",
    eventType: "net.authorize.payment.authcapture.created",
    eventDate: "2026-01-01T00:00:00Z",
    webhookId: "w1",
    payload: { id: "6001", authAmount: 20, entityName: "transaction" },
  }
  const raw = JSON.stringify(body)
  const sig = "sha512=" + createHmac("sha512", "SIGKEY").update(raw).digest("hex").toUpperCase()

  const res = await svc.getWebhookActionAndData({ data: body, rawData: raw, headers: { "X-ANET-Signature": sig } })
  assert.equal(res.action, "captured")
  assert.equal(res.data!.session_id, "payses_1")
  assert.equal(Number(res.data!.amount.toString()), 20)

  const bad = await svc.getWebhookActionAndData({ data: body, rawData: raw, headers: { "x-anet-signature": "sha512=00" } })
  assert.equal(bad.action, "not_supported")
})

// ------------------------------------------------------------ payment methods

const settledDetails = (extra: Record<string, unknown>) => ({
  messages: { resultCode: "Ok", message: [] },
  transaction: { transId: "6001", authAmount: 20, settleAmount: 20, ...extra },
})

test("disabled methods are rejected before reaching Authorize.net", async () => {
  const { fetch, calls } = fakeFetch(() => ok({ responseCode: "1" }))
  const svc = make(fetch)
  for (const m of ["echeck", "google_pay", "apple_pay"]) {
    await assert.rejects(
      svc.initiatePayment({ amount: 5, currency_code: "usd", data: { payment_method: m } }),
      /not enabled/
    )
  }
  assert.equal(calls.length, 0)
})

test("eCheck: USD only, sends CHECK descriptor, auth+capture by default", async () => {
  const { fetch, calls } = fakeFetch(() => ok({ responseCode: "1", transId: "8001", accountNumber: "XXXX6789", accountType: "eCheck" }))
  const svc = make(fetch, { currencies: ["usd", "cad"], payment_methods: { echeck: true } })

  await assert.rejects(
    svc.initiatePayment({ amount: 5, currency_code: "cad", data: { payment_method: "echeck" } }),
    /USD only/
  )

  const res = await svc.authorizePayment({
    data: { amount: 40, currency_code: "usd", payment_method: "echeck", opaque_data: { dataDescriptor: "COMMON.ACCEPT.INAPP.CHECK", dataValue: "bank" } },
  })
  assert.equal(res.status, "captured")
  const tr = calls[0].body.transactionRequest
  assert.equal(tr.transactionType, "authCaptureTransaction")
  assert.equal(tr.payment.opaqueData.dataDescriptor, "COMMON.ACCEPT.INAPP.CHECK")
  assert.equal(tr.currencyCode, "USD")
})

test("eCheck: accepts the PAYMENT descriptor some accounts return (error 153 guard)", async () => {
  const { fetch, calls } = fakeFetch(() => ok({ responseCode: "1", transId: "1" }))
  await make(fetch, { payment_methods: { echeck: true } }).authorizePayment({
    data: { amount: 5, currency_code: "usd", payment_method: "echeck", opaque_data: { dataDescriptor: "COMMON.ACCEPT.INAPP.PAYMENT", dataValue: "x" } },
  })
  assert.equal(calls[0].body.transactionRequest.payment.opaqueData.dataDescriptor, "COMMON.ACCEPT.INAPP.PAYMENT")
})

test("wallets: server decides the descriptor, not the browser", async () => {
  const { fetch, calls } = fakeFetch(() => ok({ responseCode: "1", transId: "1" }))
  const svc = make(fetch, { payment_methods: { google_pay: true, apple_pay: true } })
  await svc.authorizePayment({
    data: { amount: 5, currency_code: "usd", payment_method: "google_pay", opaque_data: { dataDescriptor: "SOMETHING.ELSE", dataValue: "g" } },
  })
  await svc.authorizePayment({
    data: { amount: 5, currency_code: "usd", payment_method: "apple_pay", opaque_data: { dataDescriptor: "COMMON.APPLE.INAPP.PAYMENT", dataValue: "a" } },
  })
  assert.equal(calls[0].body.transactionRequest.payment.opaqueData.dataDescriptor, "COMMON.GOOGLE.INAPP.PAYMENT")
  assert.equal(calls[1].body.transactionRequest.payment.opaqueData.dataDescriptor, "COMMON.APPLE.INAPP.PAYMENT")
})

test("method is inferred from the descriptor when not given", async () => {
  const { fetch } = fakeFetch(() => ok({ responseCode: "1", transId: "1" }))
  const out = await make(fetch, { payment_methods: { google_pay: true } }).initiatePayment({
    amount: 5,
    currency_code: "usd",
    data: { opaque_data: { dataDescriptor: "COMMON.GOOGLE.INAPP.PAYMENT", dataValue: "g" } },
  })
  assert.equal(out.data!.payment_method, "google_pay")
})

test("eCheck refund: settled → points to Merchant Interface; unsettled full → void", async () => {
  const settled = fakeFetch(() => settledDetails({ transactionStatus: "settledSuccessfully", payment: { bankAccount: {} } }))
  await assert.rejects(
    make(settled.fetch, { payment_methods: { echeck: true } }).refundPayment({
      amount: 20,
      data: { transaction_id: "6001", payment_method: "echeck" },
    }),
    /Merchant Interface/
  )
  assert.equal(settled.calls.length, 1, "no refund transaction attempted")

  const pending = fakeFetch((root) =>
    root === "getTransactionDetailsRequest" ? settledDetails({ transactionStatus: "capturedPendingSettlement" }) : ok({ responseCode: "1" })
  )
  const out = await make(pending.fetch, { payment_methods: { echeck: true } }).refundPayment({
    amount: 20,
    data: { transaction_id: "6001", payment_method: "echeck" },
  })
  assert.equal(pending.calls[1].body.transactionRequest.transactionType, "voidTransaction")
  assert.equal(out.data!.status, "voided")
})

test("Apple Pay validation URL must be an apple.com https host", async () => {
  const { isAppleValidationUrl } = require("../apple-pay") as typeof import("../apple-pay")
  assert.equal(isAppleValidationUrl("https://apple-pay-gateway.apple.com/paymentservices/startSession"), true)
  assert.equal(isAppleValidationUrl("https://evil.com/apple.com"), false)
  assert.equal(isAppleValidationUrl("https://apple.com.evil.com/"), false)
  assert.equal(isAppleValidationUrl("http://apple-pay-gateway.apple.com/"), false)
})

test("Solution ID: production default, sent on charge/capture/void/refund, overridable", async () => {
  const handler = (root: string) =>
    root === "getTransactionDetailsRequest"
      ? settledDetails({ transactionStatus: "settledSuccessfully", payment: { creditCard: { cardNumber: "XXXX1111", expirationDate: "XXXX" } } })
      : ok({ responseCode: "1", transId: "1" })

  const prod = fakeFetch(handler)
  const svc = make(prod.fetch, { environment: "production" })
  await svc.authorizePayment({ data: { amount: 5, opaque_data: OPAQUE } })
  await svc.capturePayment({ data: { transaction_id: "1", amount: 5, status: "authorized" } })
  await svc.cancelPayment({ data: { transaction_id: "1", status: "authorized" } })
  await svc.refundPayment({ amount: 5, data: { transaction_id: "6001", status: "captured" } })
  const txs = prod.calls.filter((c) => c.root === "createTransactionRequest").map((c) => c.body.transactionRequest)
  assert.deepEqual(txs.map((t) => t.transactionType), ["authOnlyTransaction", "priorAuthCaptureTransaction", "voidTransaction", "refundTransaction"])
  for (const t of txs) assert.deepEqual(t.solution, { id: "AAA201062" }, t.transactionType)

  const custom = fakeFetch(handler)
  await make(custom.fetch, { solution_id: "ZZZ999" }).authorizePayment({ data: { amount: 5, opaque_data: OPAQUE } })
  assert.deepEqual(custom.calls[0].body.transactionRequest.solution, { id: "ZZZ999" })
})
