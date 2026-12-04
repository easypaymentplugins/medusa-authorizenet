import { createHmac, timingSafeEqual } from "crypto"

/**
 * Verifies the X-ANET-Signature header: "sha512=<HEX>", an HMAC-SHA512 of the raw
 * request body keyed with the merchant's Signature Key.
 */
export const verifyWebhookSignature = (
  rawBody: string | Buffer,
  header: string | string[] | undefined,
  signatureKey: string
): boolean => {
  const value = Array.isArray(header) ? header[0] : header
  if (!value || !signatureKey) return false

  const received = value.replace(/^sha512=/i, "").trim().toLowerCase()
  const expected = createHmac("sha512", signatureKey).update(rawBody).digest("hex")

  const a = Buffer.from(received, "utf8")
  const b = Buffer.from(expected, "utf8")
  return a.length === b.length && timingSafeEqual(a, b)
}

export const getHeader = (
  headers: Record<string, unknown> | undefined,
  name: string
): string | undefined => {
  if (!headers) return undefined
  const key = Object.keys(headers).find((k) => k.toLowerCase() === name.toLowerCase())
  const v = key ? headers[key] : undefined
  return Array.isArray(v) ? String(v[0]) : v === undefined ? undefined : String(v)
}
