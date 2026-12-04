import { EasyPaymentError, type EasyPaymentEnvironment, type OpaqueData } from "./accept"

/** Authorize.net expects wallet tokens base64-encoded (UTF-8 safe). */
export const base64Utf8 = (str: string): string => {
  const bytes = new TextEncoder().encode(str)
  let bin = ""
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin)
}

export const formatTotal = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0).toFixed(2)

// ------------------------------------------------------------------ Google Pay

export interface GooglePayConfig {
  /** Your Authorize.net Payment Gateway ID (Account → Settings → Merchant Profile). */
  gatewayMerchantId: string
  /** Google merchant ID from the Google Pay & Wallet Console. Required in production. */
  merchantId?: string
  merchantName?: string
  /** Default ["AMEX","DISCOVER","JCB","MASTERCARD","VISA"] */
  allowedCardNetworks?: string[]
}

const GOOGLE_PAY_SRC = "https://pay.google.com/gp/p/js/pay.js"
const NETWORKS = ["AMEX", "DISCOVER", "JCB", "MASTERCARD", "VISA"]

let googleScript: Promise<void> | undefined
const loadGooglePay = (): Promise<void> => {
  const w = window as any
  if (w.google?.payments?.api?.PaymentsClient) return Promise.resolve()
  if (googleScript) return googleScript
  googleScript = new Promise<void>((resolve, reject) => {
    const s = document.createElement("script")
    s.src = GOOGLE_PAY_SRC
    s.async = true
    s.onload = () => resolve()
    s.onerror = () => {
      googleScript = undefined
      reject(new EasyPaymentError("Google Pay could not be loaded.", "gpay_script"))
    }
    document.head.appendChild(s)
  })
  return googleScript
}

const cardMethod = (cfg: GooglePayConfig) => ({
  type: "CARD",
  parameters: {
    allowedAuthMethods: ["PAN_ONLY", "CRYPTOGRAM_3DS"],
    allowedCardNetworks: cfg.allowedCardNetworks ?? NETWORKS,
    billingAddressRequired: false,
  },
})

export const createGooglePayClient = async (environment: EasyPaymentEnvironment) => {
  await loadGooglePay()
  const g = (window as any).google
  return new g.payments.api.PaymentsClient({ environment: environment === "production" ? "PRODUCTION" : "TEST" })
}

export const isGooglePayReady = async (environment: EasyPaymentEnvironment, cfg: GooglePayConfig): Promise<boolean> => {
  try {
    const client = await createGooglePayClient(environment)
    const res = await client.isReadyToPay({ apiVersion: 2, apiVersionMinor: 0, allowedPaymentMethods: [cardMethod(cfg)] })
    return !!res?.result
  } catch {
    return false
  }
}

export const requestGooglePay = async (
  environment: EasyPaymentEnvironment,
  cfg: GooglePayConfig,
  tx: { amount: number; currencyCode: string; countryCode: string }
): Promise<OpaqueData> => {
  const client = await createGooglePayClient(environment)
  const request: Record<string, any> = {
    apiVersion: 2,
    apiVersionMinor: 0,
    allowedPaymentMethods: [
      {
        ...cardMethod(cfg),
        tokenizationSpecification: {
          type: "PAYMENT_GATEWAY",
          parameters: { gateway: "authorizenet", gatewayMerchantId: cfg.gatewayMerchantId },
        },
      },
    ],
    merchantInfo: { merchantName: cfg.merchantName ?? "" },
    transactionInfo: {
      totalPriceStatus: "FINAL",
      totalPrice: formatTotal(tx.amount),
      currencyCode: tx.currencyCode.toUpperCase(),
      countryCode: tx.countryCode.toUpperCase(),
    },
  }
  if (cfg.merchantId) request.merchantInfo.merchantId = cfg.merchantId

  let data: any
  try {
    data = await client.loadPaymentData(request)
  } catch (e: any) {
    if (e?.statusCode === "CANCELED") throw new EasyPaymentError("Payment cancelled.", "canceled")
    throw new EasyPaymentError("Google Pay could not be started. Please try again.", e?.statusCode ?? "gpay_failed")
  }
  const token = data?.paymentMethodData?.tokenizationData?.token
  if (!token) throw new EasyPaymentError("Google Pay did not return a payment token.", "gpay_no_token")
  return { dataDescriptor: "COMMON.GOOGLE.INAPP.PAYMENT", dataValue: base64Utf8(token) }
}

// ------------------------------------------------------------------- Apple Pay

export interface ApplePayConfig {
  /** Your backend route that performs merchant validation (see createApplePayValidationRoute). */
  validateMerchantUrl: string
  merchantName: string
  /** Default ["visa","masterCard","amex","discover"] */
  supportedNetworks?: string[]
  /** Extra headers for the validation call, e.g. the Medusa publishable API key. */
  headers?: Record<string, string>
}

type ApplePaySessionCtor = {
  new (version: number, request: Record<string, unknown>): any
  canMakePayments(): boolean
  supportsVersion(v: number): boolean
  STATUS_SUCCESS: number
  STATUS_FAILURE: number
}

const getApplePay = (): ApplePaySessionCtor | undefined =>
  typeof window !== "undefined" ? ((window as any).ApplePaySession as ApplePaySessionCtor | undefined) : undefined

export const isApplePayReady = (): boolean => {
  try {
    const AP = getApplePay()
    return !!AP && AP.canMakePayments()
  } catch {
    return false
  }
}

const applePayVersion = (AP: ApplePaySessionCtor) => {
  let v = 3
  while (v < 14 && AP.supportsVersion(v + 1)) v++
  return v
}

/**
 * Starts Apple Pay. MUST be called synchronously inside the click handler:
 * Safari refuses to open the sheet from an async callback.
 *
 * `charge` runs while the sheet shows "Processing"; the sheet reports success or failure from its result.
 */
export const startApplePay = (
  cfg: ApplePayConfig,
  tx: { amount: number; currencyCode: string; countryCode: string },
  charge: (data: OpaqueData) => Promise<void>
): Promise<void> => {
  const AP = getApplePay()
  if (!AP) return Promise.reject(new EasyPaymentError("Apple Pay is not available on this device.", "applepay_unavailable"))

  return new Promise<void>((resolve, reject) => {
    let session: any
    try {
      session = new AP(applePayVersion(AP), {
        countryCode: tx.countryCode.toUpperCase(),
        currencyCode: tx.currencyCode.toUpperCase(),
        supportedNetworks: cfg.supportedNetworks ?? ["visa", "masterCard", "amex", "discover"],
        merchantCapabilities: ["supports3DS"],
        total: { label: cfg.merchantName, amount: formatTotal(tx.amount) },
      })
    } catch {
      return reject(new EasyPaymentError("Apple Pay could not be started.", "applepay_start"))
    }

    session.onvalidatemerchant = async (event: { validationURL: string }) => {
      try {
        const res = await fetch(cfg.validateMerchantUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(cfg.headers ?? {}) },
          credentials: "include",
          body: JSON.stringify({ validation_url: event.validationURL }),
        })
        const json = await res.json().catch(() => ({}))
        if (!res.ok || !json.merchant_session) throw new Error(json.message ?? "validation failed")
        session.completeMerchantValidation(json.merchant_session)
      } catch {
        try {
          session.abort()
        } catch {
          /* already closed */
        }
        reject(new EasyPaymentError("Apple Pay is temporarily unavailable. Please use another payment method.", "applepay_validation"))
      }
    }

    session.onpaymentauthorized = async (event: any) => {
      const paymentData = event?.payment?.token?.paymentData
      if (!paymentData) {
        session.completePayment(AP.STATUS_FAILURE)
        return reject(new EasyPaymentError("Apple Pay did not return a payment token.", "applepay_no_token"))
      }
      try {
        await charge({ dataDescriptor: "COMMON.APPLE.INAPP.PAYMENT", dataValue: base64Utf8(JSON.stringify(paymentData)) })
        session.completePayment(AP.STATUS_SUCCESS)
        resolve()
      } catch (e) {
        session.completePayment(AP.STATUS_FAILURE)
        reject(e)
      }
    }

    session.oncancel = () => reject(new EasyPaymentError("Payment cancelled.", "canceled"))
    session.begin()
  })
}
