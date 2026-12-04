export type CardBrand = "visa" | "mastercard" | "amex" | "discover" | "diners" | "jcb" | "unknown"

export interface BrandSpec {
  brand: Exclude<CardBrand, "unknown">
  label: string
  pattern: RegExp
  lengths: number[]
  gaps: number[]
  cvcLength: number
}

/** Networks accepted by Authorize.net card-not-present processing. */
export const BRANDS: BrandSpec[] = [
  { brand: "amex", label: "American Express", pattern: /^3[47]/, lengths: [15], gaps: [4, 10], cvcLength: 4 },
  {
    brand: "mastercard",
    label: "Mastercard",
    pattern: /^(5[1-5]|222[1-9]|22[3-9]\d|2[3-6]\d{2}|27[01]\d|2720)/,
    lengths: [16],
    gaps: [4, 8, 12, 16],
    cvcLength: 3,
  },
  { brand: "visa", label: "Visa", pattern: /^4/, lengths: [13, 16, 19], gaps: [4, 8, 12, 16], cvcLength: 3 },
  {
    brand: "discover",
    label: "Discover",
    pattern: /^(6011|65|64[4-9]|622)/,
    lengths: [16, 19],
    gaps: [4, 8, 12, 16],
    cvcLength: 3,
  },
  { brand: "diners", label: "Diners Club", pattern: /^(36|38|30[0-5]|39)/, lengths: [14, 16, 19], gaps: [4, 10], cvcLength: 3 },
  { brand: "jcb", label: "JCB", pattern: /^35(2[89]|[3-8])/, lengths: [16, 19], gaps: [4, 8, 12, 16], cvcLength: 3 },
]

const DEFAULT_SPEC = { lengths: [16, 19], gaps: [4, 8, 12, 16], cvcLength: 3 }

export const digitsOnly = (v: string) => v.replace(/\D/g, "")

export const detectBrand = (number: string): BrandSpec | undefined => {
  const d = digitsOnly(number)
  return d ? BRANDS.find((b) => b.pattern.test(d)) : undefined
}

export const maxLengthFor = (spec?: BrandSpec) => Math.max(...(spec ?? DEFAULT_SPEC).lengths)

export const formatCardNumber = (raw: string): string => {
  const spec = detectBrand(raw)
  const d = digitsOnly(raw).slice(0, maxLengthFor(spec))
  const gaps = (spec ?? DEFAULT_SPEC).gaps
  let out = ""
  for (let i = 0; i < d.length; i++) {
    if (gaps.includes(i)) out += " "
    out += d[i]
  }
  return out
}

export const luhn = (number: string): boolean => {
  const d = digitsOnly(number)
  let sum = 0
  let dbl = false
  for (let i = d.length - 1; i >= 0; i--) {
    let n = d.charCodeAt(i) - 48
    if (dbl) {
      n *= 2
      if (n > 9) n -= 9
    }
    sum += n
    dbl = !dbl
  }
  return d.length > 0 && sum % 10 === 0
}

export type FieldStatus = "empty" | "incomplete" | "invalid" | "complete"

export const validateNumber = (number: string): FieldStatus => {
  const d = digitsOnly(number)
  if (!d) return "empty"
  const spec = detectBrand(d)
  const lengths = (spec ?? DEFAULT_SPEC).lengths
  if (d.length < Math.min(...lengths)) return "incomplete"
  if (!lengths.includes(d.length)) {
    return d.length >= maxLengthFor(spec) ? "invalid" : "incomplete"
  }
  if (luhn(d)) return "complete"
  // Visa 16 may continue to 19; only invalid at max length
  return d.length >= maxLengthFor(spec) ? "invalid" : "incomplete"
}

/** Formats user input to "MM / YY", padding single digit months ("4" -> "04 / "). */
export const formatExpiry = (raw: string, deleting = false): string => {
  let d = digitsOnly(raw).slice(0, 4)
  if (d.length === 1 && Number(d) > 1) d = "0" + d
  if (d.length >= 2) {
    const mm = d.slice(0, 2)
    const yy = d.slice(2)
    if (deleting && !yy) return mm
    return `${mm} / ${yy}`
  }
  return d
}

export const parseExpiry = (value: string): { month: string; year: string } | undefined => {
  const d = digitsOnly(value)
  if (d.length !== 4) return undefined
  return { month: d.slice(0, 2), year: d.slice(2) }
}

export const validateExpiry = (value: string, now = new Date()): FieldStatus => {
  const d = digitsOnly(value)
  if (!d) return "empty"
  if (d.length >= 2) {
    const m = Number(d.slice(0, 2))
    if (m < 1 || m > 12) return "invalid"
  }
  if (d.length < 4) return "incomplete"
  const exp = parseExpiry(value)!
  const year = 2000 + Number(exp.year)
  const month = Number(exp.month)
  const curY = now.getFullYear()
  const curM = now.getMonth() + 1
  if (year < curY || (year === curY && month < curM)) return "invalid"
  if (year > curY + 20) return "invalid"
  return "complete"
}

export const validateCvc = (value: string, brand?: BrandSpec): FieldStatus => {
  const d = digitsOnly(value)
  if (!d) return "empty"
  const len = brand?.cvcLength
  if (len) return d.length < len ? "incomplete" : d.length === len ? "complete" : "invalid"
  return d.length < 3 ? "incomplete" : "complete"
}

export const validatePostal = (value: string): FieldStatus => {
  const v = value.trim()
  if (!v) return "empty"
  return v.length >= 3 ? "complete" : "incomplete"
}
