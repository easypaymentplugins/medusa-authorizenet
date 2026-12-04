import {
  AnetResponse,
  AnetTransactionDetails,
  AuthorizeNetEnvironment,
  OpaqueData,
  SessionAddress,
} from "./types"

export const ENDPOINTS: Record<AuthorizeNetEnvironment, string> = {
  sandbox: "https://apitest.authorize.net/xml/v1/request.api",
  production: "https://api.authorize.net/xml/v1/request.api",
}

/** EasyPayment's registered Authorize.net partner Solution IDs, sent with every transaction. */
export const SOLUTION_IDS: Record<AuthorizeNetEnvironment, string> = {
  sandbox: "AAA100302",
  production: "AAA201062",
}

export type FetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string }
) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>

export interface ClientConfig {
  apiLoginId: string
  transactionKey: string
  environment: AuthorizeNetEnvironment
  solutionId?: string
  fetch?: FetchLike
}

/** Error raised when Authorize.net rejects a request or a transaction. */
export class AuthorizeNetError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly response?: AnetResponse
  ) {
    super(message)
    this.name = "AuthorizeNetError"
  }
}

export interface ChargeParams {
  amount: number
  currencyCode?: string
  opaqueData: OpaqueData
  capture: boolean
  sessionId?: string
  invoiceNumber?: string
  description?: string
  customerId?: string
  email?: string
  billTo?: SessionAddress
}

const cut = (v: unknown, max: number): string | undefined => {
  if (v === undefined || v === null || v === "") return undefined
  return String(v).slice(0, max)
}

/** Authorize.net wants a decimal string with at most 2 places. */
export const formatAmount = (amount: number): string => {
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new AuthorizeNetError(`Invalid amount: ${amount}`, "invalid_amount")
  }
  return (Math.round(amount * 100) / 100).toFixed(2)
}

/** Drops undefined keys but keeps insertion order (the API validates element order). */
const compact = <T extends Record<string, unknown>>(obj: T): T => {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v
  }
  return out as T
}

/**
 * Minimal Authorize.net JSON API client. Uses global fetch (Node 20+), no SDK.
 * Note: the JSON API is a translation of the XML schema, so key ORDER matters.
 */
export class AuthorizeNetClient {
  private readonly endpoint: string
  private readonly solutionId: string
  private readonly fetchImpl: FetchLike

  constructor(private readonly config: ClientConfig) {
    this.endpoint = ENDPOINTS[config.environment]
    this.solutionId = config.solutionId || SOLUTION_IDS[config.environment]
    this.fetchImpl = config.fetch ?? (globalThis.fetch as unknown as FetchLike)
  }

  /** XSD order inside transactionRequest: ... payment, profile, solution, ..., refTransId */
  private get solution() {
    return { id: this.solutionId }
  }

  private get auth() {
    return {
      name: this.config.apiLoginId,
      transactionKey: this.config.transactionKey,
    }
  }

  async request(rootName: string, body: Record<string, unknown>): Promise<AnetResponse> {
    const payload = { [rootName]: { merchantAuthentication: this.auth, ...body } }
    const res = await this.fetchImpl(this.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
    // Authorize.net prefixes JSON responses with a UTF-8 BOM.
    const text = (await res.text()).replace(/^﻿/, "")
    if (!res.ok) {
      throw new AuthorizeNetError(`Authorize.net HTTP ${res.status}`, `http_${res.status}`)
    }
    let json: AnetResponse
    try {
      json = JSON.parse(text)
    } catch {
      throw new AuthorizeNetError("Authorize.net returned an unreadable response", "bad_response")
    }
    return json
  }

  /**
   * Runs a createTransactionRequest. Throws AuthorizeNetError on API errors and declines;
   * returns the response for approved (1) and held-for-review (4) transactions.
   */
  async createTransaction(transactionRequest: Record<string, unknown>): Promise<AnetResponse> {
    const res = await this.request("createTransactionRequest", {
      transactionRequest: compact(transactionRequest),
    })
    const tr = res.transactionResponse
    const code = tr?.responseCode
    if (code === "1" || code === "4") return res

    const txErr = tr?.errors?.[0]
    const apiMsg = res.messages?.message?.[0]
    const message = txErr?.errorText ?? apiMsg?.text ?? "Transaction failed"
    const errCode = txErr?.errorCode ?? apiMsg?.code ?? "unknown"
    throw new AuthorizeNetError(
      code === "2" ? `Payment declined: ${message}` : message,
      code === "2" ? `declined_${errCode}` : errCode,
      res
    )
  }

  charge(p: ChargeParams): Promise<AnetResponse> {
    const billTo = p.billTo
      ? compact({
          firstName: cut(p.billTo.first_name, 50),
          lastName: cut(p.billTo.last_name, 50),
          company: cut(p.billTo.company, 50),
          address: cut(
            [p.billTo.address_1, p.billTo.address_2].filter(Boolean).join(" "),
            60
          ),
          city: cut(p.billTo.city, 40),
          state: cut(p.billTo.province, 40),
          zip: cut(p.billTo.postal_code, 20),
          country: cut(p.billTo.country_code?.toUpperCase(), 60),
          phoneNumber: cut(p.billTo.phone, 25),
        })
      : undefined

    const customer =
      p.customerId || p.email
        ? compact({ id: cut(p.customerId, 20), email: cut(p.email, 255) })
        : undefined

    return this.createTransaction({
      transactionType: p.capture ? "authCaptureTransaction" : "authOnlyTransaction",
      amount: formatAmount(p.amount),
      currencyCode: p.currencyCode?.toUpperCase(),
      payment: { opaqueData: p.opaqueData },
      solution: this.solution,
      // The session id rides in order.description: it is the only free-text field
      // that getTransactionDetails returns, which webhooks need to find the session.
      order:
        p.invoiceNumber || p.description || p.sessionId
          ? compact({
              invoiceNumber: cut(p.invoiceNumber, 20),
              description: cut(
                [p.description, p.sessionId && `${SESSION_TAG}${p.sessionId}`].filter(Boolean).join(" · "),
                255
              ),
            })
          : undefined,
      customer,
      billTo: billTo && Object.keys(billTo).length ? billTo : undefined,
    })
  }

  capture(transId: string, amount?: number): Promise<AnetResponse> {
    return this.createTransaction({
      transactionType: "priorAuthCaptureTransaction",
      amount: amount !== undefined ? formatAmount(amount) : undefined,
      solution: this.solution,
      refTransId: transId,
    })
  }

  void(transId: string): Promise<AnetResponse> {
    return this.createTransaction({
      transactionType: "voidTransaction",
      solution: this.solution,
      refTransId: transId,
    })
  }

  refund(transId: string, amount: number, last4: string): Promise<AnetResponse> {
    return this.createTransaction({
      transactionType: "refundTransaction",
      amount: formatAmount(amount),
      payment: { creditCard: { cardNumber: last4, expirationDate: "XXXX" } },
      solution: this.solution,
      refTransId: transId,
    })
  }

  async getTransactionDetails(transId: string): Promise<AnetTransactionDetails> {
    const res = await this.request("getTransactionDetailsRequest", { transId })
    if (res.messages?.resultCode !== "Ok" || !res.transaction) {
      const m = res.messages?.message?.[0]
      throw new AuthorizeNetError(m?.text ?? "Transaction not found", m?.code ?? "not_found", res)
    }
    return res.transaction
  }
}

export const SESSION_TAG = "EasyPayment session "

/** Recovers the Medusa payment session id stored on a transaction at charge time. */
export const getSessionId = (tx: AnetTransactionDetails): string | undefined => {
  const description = (tx.order as { description?: string } | undefined)?.description ?? ""
  const i = description.indexOf(SESSION_TAG)
  if (i < 0) return undefined
  return description.slice(i + SESSION_TAG.length).split(/\s/)[0] || undefined
}
