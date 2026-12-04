import { request } from "https"

export interface ApplePayMerchantConfig {
  /** Apple Merchant ID, e.g. "merchant.com.yourstore" */
  merchantId: string
  /** PEM Merchant Identity Certificate (not the Payment Processing certificate, which lives in Authorize.net) */
  merchantIdentityCert: string
  /** PEM private key for the Merchant Identity Certificate */
  merchantIdentityKey: string
  /** Name shown on the Apple Pay sheet */
  displayName: string
  /** Storefront domain verified with Apple, e.g. "shop.example.com" (no scheme) */
  domain: string
}

export class ApplePayValidationError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message)
    this.name = "ApplePayValidationError"
  }
}

const normalizePem = (v: string) => v.replace(/\\n/g, "\n").trim() + "\n"

/** Only ever open a client-certificate session against Apple. */
export const isAppleValidationUrl = (value: string): boolean => {
  try {
    const u = new URL(value)
    const host = u.hostname.toLowerCase()
    return u.protocol === "https:" && (host === "apple.com" || host.endsWith(".apple.com"))
  } catch {
    return false
  }
}

/**
 * Requests an Apple Pay merchant session over mutual TLS. Pass the result
 * straight to `session.completeMerchantValidation()` in the browser.
 */
export const validateApplePayMerchant = (
  config: ApplePayMerchantConfig,
  validationUrl: string
): Promise<Record<string, unknown>> => {
  if (!isAppleValidationUrl(validationUrl)) {
    return Promise.reject(new ApplePayValidationError("Invalid Apple Pay validation URL"))
  }
  if (!config.merchantId || !config.merchantIdentityCert || !config.merchantIdentityKey || !config.domain) {
    return Promise.reject(new ApplePayValidationError("Apple Pay is not fully configured on this store", 500))
  }

  const body = JSON.stringify({
    merchantIdentifier: config.merchantId,
    displayName: config.displayName.slice(0, 64),
    initiative: "web",
    initiativeContext: config.domain.replace(/^https?:\/\//, "").replace(/\/.*$/, ""),
  })

  return new Promise((resolve, reject) => {
    const req = request(
      validationUrl,
      {
        method: "POST",
        cert: normalizePem(config.merchantIdentityCert),
        key: normalizePem(config.merchantIdentityKey),
        headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) },
        timeout: 30_000,
      },
      (res) => {
        let text = ""
        res.setEncoding("utf8")
        res.on("data", (c) => (text += c))
        res.on("end", () => {
          const code = res.statusCode ?? 0
          let json: Record<string, unknown> | undefined
          try {
            json = JSON.parse(text)
          } catch {
            /* handled below */
          }
          if (code === 403) {
            return reject(new ApplePayValidationError("Apple rejected the Merchant Identity Certificate", 502))
          }
          if (code < 200 || code >= 300 || !json?.merchantSessionIdentifier) {
            return reject(
              new ApplePayValidationError(
                "Apple Pay merchant validation failed. Check the Merchant ID, the certificate, and that this domain is verified with Apple.",
                502
              )
            )
          }
          resolve(json)
        })
      }
    )
    req.on("timeout", () => req.destroy(new Error("timeout")))
    req.on("error", () =>
      reject(new ApplePayValidationError("Could not reach Apple Pay servers to validate the merchant session", 502))
    )
    req.end(body)
  })
}

type RouteReq = { body?: unknown }
type RouteRes = { status(code: number): { json(body: unknown): unknown } }

/**
 * Ready-made Medusa API route for Apple Pay merchant validation.
 *
 * ```ts
 * // src/api/store/easypayment/apple-pay/route.ts
 * import { createApplePayValidationRoute } from "@easypayment/medusa-authorizenet"
 * export const POST = createApplePayValidationRoute({ ... })
 * ```
 */
export const createApplePayValidationRoute = (config: ApplePayMerchantConfig) => {
  return async (req: RouteReq, res: RouteRes) => {
    const url = (req.body as { validation_url?: unknown } | undefined)?.validation_url
    try {
      if (typeof url !== "string") throw new ApplePayValidationError("Missing validation_url")
      const session = await validateApplePayMerchant(config, url)
      return res.status(200).json({ merchant_session: session })
    } catch (e) {
      const err = e instanceof ApplePayValidationError ? e : new ApplePayValidationError("Apple Pay validation failed", 500)
      return res.status(err.status).json({ message: err.message })
    }
  }
}
