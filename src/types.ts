export type AuthorizeNetEnvironment = "sandbox" | "production"

export interface AuthorizeNetOptions {
  /** API Login ID from Authorize.net Merchant Interface → Account → Security Settings → API Credentials & Keys */
  api_login_id: string
  /** Transaction Key from the same page */
  transaction_key: string
  /** "sandbox" (default) or "production" */
  environment?: AuthorizeNetEnvironment
  /** true = authorize and capture in one step (authCaptureTransaction). Default false (authOnly). */
  capture?: boolean
  /** Signature Key, used to verify webhook notifications (X-ANET-Signature). Webhooks are ignored without it. */
  signature_key?: string
  /**
   * Currencies your Authorize.net merchant account settles in (lower case ISO codes).
   * Authorize.net accounts are single-currency, so sessions in any other currency are rejected.
   * Default ["usd"].
   */
  currencies?: string[]
  /** Override the Authorize.net partner Solution ID. Defaults to EasyPayment's ID for the environment. */
  solution_id?: string
  /**
   * Payment methods this provider accepts. Card is on by default; the rest are opt-in.
   * eCheck needs eCheck.Net enabled on the merchant account; wallets need them enabled
   * under Account → Digital Payment Solutions.
   */
  payment_methods?: {
    card?: boolean
    echeck?: boolean | EcheckOptions
    google_pay?: boolean
    apple_pay?: boolean
  }
}

export interface EcheckOptions {
  /** Authorize and capture in one step. Default true (ACH is normally sale-only). */
  capture?: boolean
  /** Currencies eCheck is offered for. Default ["usd"] (ACH is a US network). */
  currencies?: string[]
}

export type PaymentMethod = "card" | "echeck" | "google_pay" | "apple_pay"

/** dataDescriptor values Authorize.net expects for each method. */
export const DESCRIPTORS = {
  card: "COMMON.ACCEPT.INAPP.PAYMENT",
  echeck: "COMMON.ACCEPT.INAPP.CHECK",
  google_pay: "COMMON.GOOGLE.INAPP.PAYMENT",
  apple_pay: "COMMON.APPLE.INAPP.PAYMENT",
} as const satisfies Record<PaymentMethod, string>

/** Accept.js / Accept Hosted opaque payment nonce. */
export interface OpaqueData {
  dataDescriptor: string
  dataValue: string
}

/** Medusa-style address the storefront may pass in session data. */
export interface SessionAddress {
  first_name?: string | null
  last_name?: string | null
  company?: string | null
  address_1?: string | null
  address_2?: string | null
  city?: string | null
  province?: string | null
  postal_code?: string | null
  country_code?: string | null
  phone?: string | null
}

/** What this provider keeps in `payment_session.data` / `payment.data`. */
export interface AuthorizeNetSessionData {
  session_id?: string
  payment_method?: PaymentMethod
  amount?: number
  currency_code?: string
  /** One-time nonce from Accept.js; removed after it is used. */
  opaque_data?: OpaqueData
  billing_address?: SessionAddress
  email?: string
  customer_id?: string
  /** Set after authorization */
  transaction_id?: string
  auth_code?: string
  account_number?: string
  account_type?: string
  response_code?: string
  status?: AuthorizeNetLocalStatus
  captured_amount?: number
  refunded_amount?: number
  refund_transaction_ids?: string[]
  [key: string]: unknown
}

export type AuthorizeNetLocalStatus =
  | "pending"
  | "authorized"
  | "captured"
  | "held_for_review"
  | "voided"
  | "refunded"
  | "declined"
  | "error"

export interface AnetMessage {
  code: string
  text: string
}

export interface AnetTransactionResponse {
  responseCode?: string
  authCode?: string
  avsResultCode?: string
  cvvResultCode?: string
  transId?: string
  refTransID?: string
  accountNumber?: string
  accountType?: string
  messages?: { code: string; description: string }[]
  errors?: { errorCode: string; errorText: string }[]
}

export interface AnetResponse {
  refId?: string
  messages: { resultCode: "Ok" | "Error"; message: AnetMessage[] }
  transactionResponse?: AnetTransactionResponse
  transaction?: AnetTransactionDetails
}

export interface AnetTransactionDetails {
  transId: string
  transactionType?: string
  transactionStatus: string
  responseCode?: number
  authAmount?: number
  settleAmount?: number
  payment?: {
    creditCard?: { cardNumber: string; expirationDate: string; cardType?: string }
    bankAccount?: Record<string, unknown>
  }
  order?: { invoiceNumber?: string; description?: string }
  [key: string]: unknown
}

export interface AnetWebhookBody {
  notificationId: string
  eventType: string
  eventDate: string
  webhookId: string
  payload: {
    responseCode?: number
    authCode?: string
    avsResponse?: string
    authAmount?: number
    entityName?: string
    id: string
    merchantReferenceId?: string
  }
}
