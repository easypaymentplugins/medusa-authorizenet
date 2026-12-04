import {
  AbstractPaymentProvider,
  BigNumber,
  MedusaError,
  PaymentActions,
  PaymentSessionStatus,
} from "@medusajs/framework/utils"
import type {
  AuthorizePaymentInput,
  AuthorizePaymentOutput,
  CancelPaymentInput,
  CancelPaymentOutput,
  CapturePaymentInput,
  CapturePaymentOutput,
  DeletePaymentInput,
  DeletePaymentOutput,
  GetPaymentStatusInput,
  GetPaymentStatusOutput,
  InitiatePaymentInput,
  InitiatePaymentOutput,
  Logger,
  ProviderWebhookPayload,
  RefundPaymentInput,
  RefundPaymentOutput,
  RetrievePaymentInput,
  RetrievePaymentOutput,
  UpdatePaymentInput,
  UpdatePaymentOutput,
  WebhookActionResult,
} from "@medusajs/framework/types"
import { AuthorizeNetClient, AuthorizeNetError, FetchLike, getSessionId } from "./client"
import {
  DESCRIPTORS,
  type AnetResponse,
  type AuthorizeNetLocalStatus,
  type AuthorizeNetOptions,
  type AuthorizeNetSessionData,
  type OpaqueData,
  type PaymentMethod,
} from "./types"
import { getHeader, verifyWebhookSignature } from "./webhook"

type InjectedDependencies = {
  logger?: Logger
  /** Test hook: replaces global fetch */
  authorizeNetFetch?: FetchLike
}

type ResolvedMethods = {
  card: boolean
  echeck: false | { capture: boolean; currencies: string[] }
  google_pay: boolean
  apple_pay: boolean
}

const METHOD_LABEL: Record<PaymentMethod, string> = {
  card: "Card",
  echeck: "eCheck (ACH)",
  google_pay: "Google Pay",
  apple_pay: "Apple Pay",
}

const toNumber = (v: unknown): number => new BigNumber(v as any).numeric

const round2 = (n: number) => Math.round(n * 100) / 100

const STATUS_MAP: Record<AuthorizeNetLocalStatus, PaymentSessionStatus> = {
  pending: PaymentSessionStatus.PENDING,
  authorized: PaymentSessionStatus.AUTHORIZED,
  captured: PaymentSessionStatus.CAPTURED,
  held_for_review: PaymentSessionStatus.PENDING,
  voided: PaymentSessionStatus.CANCELED,
  refunded: PaymentSessionStatus.CAPTURED,
  declined: PaymentSessionStatus.ERROR,
  error: PaymentSessionStatus.ERROR,
}

/** Authorize.net transactionStatus → Medusa session status */
const mapRemoteStatus = (s: string): PaymentSessionStatus => {
  switch (s) {
    case "authorizedPendingCapture":
      return PaymentSessionStatus.AUTHORIZED
    case "capturedPendingSettlement":
    case "settledSuccessfully":
    case "refundSettledSuccessfully":
    case "refundPendingSettlement":
      return PaymentSessionStatus.CAPTURED
    case "voided":
    case "expired":
    case "couldNotVoid":
      return PaymentSessionStatus.CANCELED
    case "declined":
    case "generalError":
    case "settlementError":
    case "failedReview":
    case "returnedItem":
      return PaymentSessionStatus.ERROR
    default:
      return PaymentSessionStatus.PENDING
  }
}

const UNSETTLED = new Set(["capturedPendingSettlement", "FDSAuthorizedPendingReview", "FDSPendingReview"])

const isOpaqueData = (v: unknown): v is OpaqueData =>
  !!v &&
  typeof v === "object" &&
  typeof (v as OpaqueData).dataDescriptor === "string" &&
  typeof (v as OpaqueData).dataValue === "string" &&
  (v as OpaqueData).dataValue.length > 0

const isPaymentMethod = (v: unknown): v is PaymentMethod =>
  v === "card" || v === "echeck" || v === "google_pay" || v === "apple_pay"

/** Infers the method from a descriptor when the storefront did not say. */
const methodFromDescriptor = (d?: string): PaymentMethod | undefined =>
  (Object.keys(DESCRIPTORS) as PaymentMethod[]).find((m) => DESCRIPTORS[m] === d)

/**
 * The descriptor is decided server-side from the payment method, never taken
 * blindly from the browser. eCheck is the one exception: some merchant accounts
 * get COMMON.ACCEPT.INAPP.PAYMENT back from Accept.js for bank data, and sending
 * the wrong one fails with error 153 (unable to decrypt), so both are allowed.
 */
const descriptorFor = (method: PaymentMethod, clientDescriptor?: string): string => {
  if (method === "echeck" && clientDescriptor === DESCRIPTORS.card) return DESCRIPTORS.card
  return DESCRIPTORS[method]
}

const extractOpaqueData = (data: Record<string, unknown> | undefined): OpaqueData | undefined => {
  if (!data) return undefined
  for (const candidate of [data.opaque_data, data.opaqueData]) {
    if (isOpaqueData(candidate)) {
      return { dataDescriptor: candidate.dataDescriptor, dataValue: candidate.dataValue }
    }
  }
  return undefined
}

/** Keeps only fields we understand. Raw card or bank numbers are never stored. */
const pickSessionInput = (data: Record<string, unknown> = {}): Partial<AuthorizeNetSessionData> => {
  const out: Partial<AuthorizeNetSessionData> = {}
  const opaque = extractOpaqueData(data)
  if (opaque) out.opaque_data = opaque
  const method = isPaymentMethod(data.payment_method)
    ? data.payment_method
    : methodFromDescriptor(opaque?.dataDescriptor)
  if (method) out.payment_method = method
  if (data.billing_address && typeof data.billing_address === "object") {
    out.billing_address = data.billing_address as AuthorizeNetSessionData["billing_address"]
  }
  if (typeof data.email === "string") out.email = data.email
  if (typeof data.session_id === "string") out.session_id = data.session_id
  return out
}

export class AuthorizeNetProviderService extends AbstractPaymentProvider<AuthorizeNetOptions> {
  static identifier = "easypayment"

  protected readonly options_: AuthorizeNetOptions & {
    environment: "sandbox" | "production"
    capture: boolean
    currencies: string[]
  }
  protected readonly methods_: ResolvedMethods
  protected readonly client_: AuthorizeNetClient
  protected readonly logger_?: Logger

  static validateOptions(options: Record<string, unknown>): void {
    const fail = (msg: string) => {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, `[EasyPayment] ${msg}`)
    }
    if (!options?.api_login_id) fail("Required option `api_login_id` is missing")
    if (!options?.transaction_key) fail("Required option `transaction_key` is missing")
    const env = options.environment
    if (env !== undefined && env !== "sandbox" && env !== "production") {
      fail('Option `environment` must be "sandbox" or "production"')
    }
    const pm = options.payment_methods as Record<string, unknown> | undefined
    if (pm && !Object.values(pm).some(Boolean)) fail("`payment_methods` enables no payment method")
  }

  constructor(container: InjectedDependencies, options: AuthorizeNetOptions) {
    super(container as Record<string, unknown>, options)
    this.logger_ = container.logger
    this.options_ = {
      ...options,
      environment: options.environment ?? "sandbox",
      capture: options.capture ?? false,
      currencies: (options.currencies ?? ["usd"]).map((c) => c.toLowerCase()),
    }

    const pm = options.payment_methods ?? {}
    const echeck = pm.echeck
    this.methods_ = {
      card: pm.card ?? true,
      echeck: echeck
        ? {
            capture: (typeof echeck === "object" ? echeck.capture : undefined) ?? true,
            currencies: ((typeof echeck === "object" ? echeck.currencies : undefined) ?? ["usd"]).map((c) =>
              c.toLowerCase()
            ),
          }
        : false,
      google_pay: !!pm.google_pay,
      apple_pay: !!pm.apple_pay,
    }

    this.client_ = new AuthorizeNetClient({
      apiLoginId: options.api_login_id,
      transactionKey: options.transaction_key,
      environment: this.options_.environment,
      solutionId: options.solution_id,
      fetch: container.authorizeNetFetch,
    })
  }

  /** Throws unless `method` is enabled and allowed for `currency`. */
  private assertMethod(method: PaymentMethod, currency: string) {
    if (!this.methods_[method]) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, `${METHOD_LABEL[method]} is not enabled for this store`)
    }
    const allowed =
      method === "echeck" && this.methods_.echeck ? this.methods_.echeck.currencies : this.options_.currencies
    if (!allowed.includes(currency.toLowerCase())) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `${METHOD_LABEL[method]} is available for ${allowed.join(", ").toUpperCase()} only; this cart is in ${currency.toUpperCase()}`
      )
    }
  }

  private assertCurrency(currency: string) {
    const any = [
      ...this.options_.currencies,
      ...(this.methods_.echeck ? this.methods_.echeck.currencies : []),
    ]
    if (!any.includes(currency.toLowerCase())) {
      throw new MedusaError(
        MedusaError.Types.NOT_ALLOWED,
        `Authorize.net is configured for ${[...new Set(any)].join(", ").toUpperCase()} only; received ${currency.toUpperCase()}`
      )
    }
  }

  private toMedusaError(e: unknown, fallback: string): MedusaError {
    if (e instanceof MedusaError) return e
    if (e instanceof AuthorizeNetError) {
      const type = e.code.startsWith("declined_") ? MedusaError.Types.NOT_ALLOWED : MedusaError.Types.UNEXPECTED_STATE
      return new MedusaError(type, e.message)
    }
    return new MedusaError(
      MedusaError.Types.UNEXPECTED_STATE,
      `${fallback}: ${e instanceof Error ? e.message : String(e)}`
    )
  }

  private sessionStatusFor(data: Partial<AuthorizeNetSessionData>) {
    return data.opaque_data ? PaymentSessionStatus.PENDING : PaymentSessionStatus.REQUIRES_MORE
  }

  // ---------------------------------------------------------------- sessions

  async initiatePayment(input: InitiatePaymentInput): Promise<InitiatePaymentOutput> {
    this.assertCurrency(input.currency_code)
    const picked = pickSessionInput(input.data)
    if (picked.payment_method) this.assertMethod(picked.payment_method, input.currency_code)
    const customer = input.context?.customer

    const data: AuthorizeNetSessionData = {
      ...picked,
      amount: round2(toNumber(input.amount)),
      currency_code: input.currency_code.toLowerCase(),
      email: picked.email ?? customer?.email,
      customer_id: customer?.id,
      billing_address:
        picked.billing_address ?? (customer?.billing_address as AuthorizeNetSessionData["billing_address"]) ?? undefined,
      status: "pending",
    }

    return {
      // Authorize.net has no "intent" object; the Medusa session id is our reference.
      id: picked.session_id ?? `ep_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
      data: data as Record<string, unknown>,
      status: this.sessionStatusFor(data),
    }
  }

  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    this.assertCurrency(input.currency_code)
    const current = (input.data ?? {}) as AuthorizeNetSessionData
    if (current.transaction_id) {
      throw new MedusaError(MedusaError.Types.NOT_ALLOWED, "Cannot update a payment that is already authorized")
    }
    const data: AuthorizeNetSessionData = {
      ...current,
      ...pickSessionInput(input.data),
      amount: round2(toNumber(input.amount)),
      currency_code: input.currency_code.toLowerCase(),
    }
    if (data.payment_method) this.assertMethod(data.payment_method, input.currency_code)
    return { data: data as Record<string, unknown>, status: this.sessionStatusFor(data) }
  }

  async authorizePayment(input: AuthorizePaymentInput): Promise<AuthorizePaymentOutput> {
    const data = { ...(input.data ?? {}) } as AuthorizeNetSessionData

    // Idempotency: never charge twice for the same session.
    if (data.transaction_id && data.status) {
      return { status: STATUS_MAP[data.status], data }
    }

    const opaque = extractOpaqueData(data)
    if (!opaque) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "No payment token on this session. Tokenize the card, bank account or wallet payment in the " +
          "storefront and send `opaque_data: { dataDescriptor, dataValue }` in the payment session data."
      )
    }
    if (!data.amount) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "Payment session has no amount")
    }

    const method: PaymentMethod = data.payment_method ?? methodFromDescriptor(opaque.dataDescriptor) ?? "card"
    this.assertMethod(method, data.currency_code ?? "usd")
    const capture = method === "echeck" && this.methods_.echeck ? this.methods_.echeck.capture : this.options_.capture

    let res: AnetResponse
    try {
      res = await this.client_.charge({
        amount: data.amount,
        currencyCode: data.currency_code,
        opaqueData: { dataDescriptor: descriptorFor(method, opaque.dataDescriptor), dataValue: opaque.dataValue },
        capture,
        sessionId: data.session_id,
        invoiceNumber: data.session_id?.slice(-20),
        customerId: data.customer_id,
        email: data.email,
        billTo: data.billing_address,
      })
    } catch (e) {
      this.logger_?.warn(`[EasyPayment] ${METHOD_LABEL[method]} authorization failed: ${(e as Error).message}`)
      throw this.toMedusaError(e, "Authorization failed")
    }

    const tr = res.transactionResponse!
    // Tokens are single-use; never keep them.
    delete data.opaque_data
    delete (data as Record<string, unknown>).opaqueData

    const held = tr.responseCode === "4"
    const status: AuthorizeNetLocalStatus = held ? "held_for_review" : capture ? "captured" : "authorized"

    const out: AuthorizeNetSessionData = {
      ...data,
      payment_method: method,
      transaction_id: tr.transId,
      auth_code: tr.authCode,
      account_number: tr.accountNumber,
      account_type: tr.accountType,
      response_code: tr.responseCode,
      status,
      captured_amount: status === "captured" ? data.amount : 0,
      refunded_amount: 0,
    }

    return { status: STATUS_MAP[status], data: out as Record<string, unknown> }
  }

  async capturePayment(input: CapturePaymentInput): Promise<CapturePaymentOutput> {
    const data = { ...(input.data ?? {}) } as AuthorizeNetSessionData
    if (!data.transaction_id) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "No Authorize.net transaction to capture")
    }
    if (data.status === "captured") return { data: data as Record<string, unknown> }
    try {
      await this.client_.capture(data.transaction_id, data.amount)
    } catch (e) {
      throw this.toMedusaError(e, "Capture failed")
    }
    return { data: { ...data, status: "captured", captured_amount: data.amount } as Record<string, unknown> }
  }

  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentOutput> {
    const data = { ...(input.data ?? {}) } as AuthorizeNetSessionData
    const amount = round2(toNumber(input.amount))
    if (!data.transaction_id) {
      throw new MedusaError(MedusaError.Types.INVALID_DATA, "No Authorize.net transaction to refund")
    }

    try {
      const tx = await this.client_.getTransactionDetails(data.transaction_id)
      const refundedSoFar = data.refunded_amount ?? 0
      const charged = tx.settleAmount ?? tx.authAmount ?? data.amount ?? 0
      const isEcheck = data.payment_method === "echeck" || !!tx.payment?.bankAccount

      // Not settled yet: Authorize.net can only void, and only the full amount.
      if (UNSETTLED.has(tx.transactionStatus)) {
        if (round2(amount + refundedSoFar) < round2(charged)) {
          throw new MedusaError(
            MedusaError.Types.NOT_ALLOWED,
            "This payment has not settled yet, so only a full refund (void) is possible right now. " +
              (isEcheck ? "eCheck payments usually settle within 3–5 business days." : "Cards usually settle within 24 hours.")
          )
        }
        await this.client_.void(data.transaction_id)
        return {
          data: { ...data, status: "voided", refunded_amount: round2(refundedSoFar + amount) } as Record<string, unknown>,
        }
      }

      if (tx.transactionStatus !== "settledSuccessfully") {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          `This payment is "${tx.transactionStatus}" at Authorize.net and cannot be refunded`
        )
      }

      if (isEcheck) {
        // Bank account details are never stored, and Authorize.net needs them to send ACH credits.
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "This eCheck payment has settled. Issue the refund from the Authorize.net Merchant Interface " +
            "(Transaction Search → Refund), then record it in Medusa."
        )
      }

      const cardNumber = tx.payment?.creditCard?.cardNumber ?? data.account_number ?? ""
      const last4 = cardNumber.replace(/\D/g, "").slice(-4)
      if (last4.length !== 4) {
        throw new MedusaError(MedusaError.Types.UNEXPECTED_STATE, "Could not determine the card's last 4 digits for the refund")
      }

      const res = await this.client_.refund(data.transaction_id, amount, last4)
      const refunded = round2(refundedSoFar + amount)
      return {
        data: {
          ...data,
          status: refunded >= round2(charged) ? "refunded" : data.status,
          refunded_amount: refunded,
          refund_transaction_ids: [...(data.refund_transaction_ids ?? []), res.transactionResponse?.transId].filter(
            Boolean
          ) as string[],
        } as Record<string, unknown>,
      }
    } catch (e) {
      throw this.toMedusaError(e, "Refund failed")
    }
  }

  async cancelPayment(input: CancelPaymentInput): Promise<CancelPaymentOutput> {
    const data = { ...(input.data ?? {}) } as AuthorizeNetSessionData
    if (!data.transaction_id || data.status === "voided") {
      return { data: { ...data, status: data.transaction_id ? "voided" : data.status } as Record<string, unknown> }
    }
    try {
      await this.client_.void(data.transaction_id)
    } catch (e) {
      throw this.toMedusaError(e, "Void failed")
    }
    return { data: { ...data, status: "voided" } as Record<string, unknown> }
  }

  async deletePayment(input: DeletePaymentInput): Promise<DeletePaymentOutput> {
    const data = (input.data ?? {}) as AuthorizeNetSessionData
    // Only void an open authorization; an unused session needs nothing.
    if (data.transaction_id && (data.status === "authorized" || data.status === "held_for_review")) {
      return this.cancelPayment(input)
    }
    return { data: input.data }
  }

  async getPaymentStatus(input: GetPaymentStatusInput): Promise<GetPaymentStatusOutput> {
    const data = (input.data ?? {}) as AuthorizeNetSessionData
    if (!data.transaction_id) {
      return { status: this.sessionStatusFor({ opaque_data: extractOpaqueData(data) }), data: input.data }
    }
    try {
      const tx = await this.client_.getTransactionDetails(data.transaction_id)
      return { status: mapRemoteStatus(tx.transactionStatus), data: input.data }
    } catch (e) {
      this.logger_?.warn(`[EasyPayment] status lookup failed: ${(e as Error).message}`)
      return { status: data.status ? STATUS_MAP[data.status] : PaymentSessionStatus.PENDING, data: input.data }
    }
  }

  async retrievePayment(input: RetrievePaymentInput): Promise<RetrievePaymentOutput> {
    const data = (input.data ?? {}) as AuthorizeNetSessionData
    if (!data.transaction_id) return { data: input.data }
    try {
      const tx = await this.client_.getTransactionDetails(data.transaction_id)
      return { data: { ...data, transaction: tx } as Record<string, unknown> }
    } catch (e) {
      throw this.toMedusaError(e, "Retrieve failed")
    }
  }

  // ---------------------------------------------------------------- webhooks

  async getWebhookActionAndData(webhook: ProviderWebhookPayload["payload"]): Promise<WebhookActionResult> {
    const notSupported = { action: PaymentActions.NOT_SUPPORTED } as WebhookActionResult

    if (!this.options_.signature_key) {
      this.logger_?.warn("[EasyPayment] webhook received but `signature_key` is not configured; ignoring")
      return notSupported
    }
    const signature = getHeader(webhook.headers, "x-anet-signature")
    if (!verifyWebhookSignature(webhook.rawData, signature, this.options_.signature_key)) {
      this.logger_?.warn("[EasyPayment] webhook signature mismatch; ignoring")
      return notSupported
    }

    const body = webhook.data as { eventType?: string; payload?: { id?: string; authAmount?: number } }
    const eventType = body?.eventType ?? ""
    const transId = body?.payload?.id

    const actionByEvent: Record<string, PaymentActions> = {
      "net.authorize.payment.authorization.created": PaymentActions.AUTHORIZED,
      "net.authorize.payment.authcapture.created": PaymentActions.SUCCESSFUL,
      "net.authorize.payment.capture.created": PaymentActions.SUCCESSFUL,
      "net.authorize.payment.priorAuthCapture.created": PaymentActions.SUCCESSFUL,
      "net.authorize.payment.fraud.held": PaymentActions.PENDING,
      "net.authorize.payment.fraud.approved": PaymentActions.AUTHORIZED,
      "net.authorize.payment.fraud.declined": PaymentActions.FAILED,
      "net.authorize.payment.void.created": PaymentActions.CANCELED,
    }
    const action = actionByEvent[eventType]
    if (!action || !transId) return notSupported

    // Re-read the transaction from the API to find our session id (stored in order.description).
    try {
      const tx = await this.client_.getTransactionDetails(transId)
      const sessionId = getSessionId(tx)
      if (!sessionId) return notSupported
      return {
        action,
        data: { session_id: sessionId, amount: new BigNumber(body.payload?.authAmount ?? tx.authAmount ?? 0) },
      }
    } catch (e) {
      this.logger_?.error(`[EasyPayment] webhook lookup failed: ${(e as Error).message}`)
      return notSupported
    }
  }
}

export default AuthorizeNetProviderService
