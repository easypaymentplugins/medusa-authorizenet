export type EasyPaymentEnvironment = "sandbox" | "production"

export interface OpaqueData {
  dataDescriptor: string
  dataValue: string
}

export interface AcceptResponse {
  opaqueData?: OpaqueData
  messages: { resultCode: "Ok" | "Error"; message: { code: string; text: string }[] }
}

export interface AcceptCardData {
  cardNumber: string
  month: string
  year: string
  cardCode?: string
  zip?: string
  fullName?: string
}

export interface AcceptBankData {
  accountNumber: string
  routingNumber: string
  nameOnAccount: string
  accountType: "checking" | "savings" | "businessChecking"
  echeckType?: "WEB"
}

declare global {
  interface Window {
    Accept?: {
      dispatchData: (
        secureData: {
          authData: { clientKey: string; apiLoginID: string }
          cardData?: AcceptCardData
          bankData?: AcceptBankData
        },
        handler: (response: AcceptResponse) => void
      ) => void
    }
  }
}

export const ACCEPT_URLS: Record<EasyPaymentEnvironment, string> = {
  sandbox: "https://jstest.authorize.net/v1/Accept.js",
  production: "https://js.authorize.net/v1/Accept.js",
}

/** Thrown for anything that stops a card from being tokenized. `field` points at the input to fix. */
export class EasyPaymentError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly field?: string
  ) {
    super(message)
    this.name = "EasyPaymentError"
  }
}

const loaders = new Map<string, Promise<void>>()

/** Loads Accept.js once per page. Resolves immediately if it is already present. */
export const loadAccept = (environment: EasyPaymentEnvironment): Promise<void> => {
  if (typeof window === "undefined") return Promise.reject(new Error("Accept.js needs a browser"))
  if (window.Accept) return Promise.resolve()
  const src = ACCEPT_URLS[environment]
  const cached = loaders.get(src)
  if (cached) return cached

  const p = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`)
    const script = existing ?? document.createElement("script")
    const done = () => (window.Accept ? resolve() : reject(new Error("Accept.js did not initialize")))
    script.addEventListener("load", done, { once: true })
    script.addEventListener("error", () => {
      loaders.delete(src)
      reject(new EasyPaymentError("Could not load the secure payment library. Check your connection and try again.", "script_load_failed"))
    }, { once: true })
    if (!existing) {
      script.src = src
      script.charset = "utf-8"
      script.async = true
      document.head.appendChild(script)
    }
  })
  loaders.set(src, p)
  return p
}

/** Friendly copy for the Accept.js codes shoppers can actually hit. */
const FRIENDLY: Record<string, { text: string; field?: string }> = {
  // Developer misconfiguration, worded so whoever is testing knows what to fix.
  E_WC_02: { text: "Payments need a secure (HTTPS) page. Open this checkout over https:// to continue." },
  E_WC_05: { text: "Your card number is invalid.", field: "number" },
  E_WC_06: { text: "Your card's expiration month is invalid.", field: "expiry" },
  E_WC_07: { text: "Your card's expiration year is invalid.", field: "expiry" },
  E_WC_08: { text: "Your card has expired.", field: "expiry" },
  E_WC_15: { text: "Your card's security code is invalid.", field: "cvc" },
  E_WC_16: { text: "Your postal code is invalid.", field: "postal" },
  E_WC_17: { text: "The cardholder name is invalid.", field: "name" },
  E_WC_11: { text: "The routing number is invalid.", field: "routing" },
  E_WC_12: { text: "The account number is invalid.", field: "account" },
  E_WC_13: { text: "The account holder name is invalid.", field: "holder" },
  E_WC_14: { text: "Choose an account type.", field: "type" },
}

export const tokenize = async (
  environment: EasyPaymentEnvironment,
  auth: { clientKey: string; apiLoginId: string },
  payload: { cardData: AcceptCardData } | { bankData: AcceptBankData }
): Promise<OpaqueData> => {
  await loadAccept(environment)
  return new Promise<OpaqueData>((resolve, reject) => {
    window.Accept!.dispatchData(
      { authData: { clientKey: auth.clientKey, apiLoginID: auth.apiLoginId }, ...payload },
      (res) => {
        if (res.messages?.resultCode === "Ok" && res.opaqueData) return resolve(res.opaqueData)
        const m = res.messages?.message?.[0]
        const friendly = m && FRIENDLY[m.code]
        if (m && !friendly && typeof console !== "undefined") {
          // Configuration problems (keys, HTTPS) are for the developer, not the shopper.
          console.error(`[EasyPayment] Accept.js ${m.code}: ${m.text}`)
        }
        reject(
          new EasyPaymentError(
            friendly?.text ?? "We couldn't verify these payment details. Please check them and try again.",
            m?.code ?? "unknown",
            friendly?.field
          )
        )
      }
    )
  })
}
