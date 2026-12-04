import { digitsOnly, type FieldStatus } from "./card-utils"

/** ABA routing number checksum (3-7-1 weighting). */
export const isValidRouting = (value: string): boolean => {
  const d = digitsOnly(value)
  if (d.length !== 9) return false
  const n = d.split("").map(Number)
  const sum = 3 * (n[0] + n[3] + n[6]) + 7 * (n[1] + n[4] + n[7]) + (n[2] + n[5] + n[8])
  return sum % 10 === 0 && sum > 0
}

export const validateRouting = (value: string): FieldStatus => {
  const d = digitsOnly(value)
  if (!d) return "empty"
  if (d.length < 9) return "incomplete"
  return isValidRouting(d) ? "complete" : "invalid"
}

export const validateAccount = (value: string): FieldStatus => {
  const d = digitsOnly(value)
  if (!d) return "empty"
  if (d.length < 4) return "incomplete"
  return d.length <= 17 ? "complete" : "invalid"
}

export const validateConfirm = (value: string, account: string): FieldStatus => {
  const d = digitsOnly(value)
  if (!d) return "empty"
  if (d === digitsOnly(account)) return "complete"
  return digitsOnly(account).startsWith(d) ? "incomplete" : "invalid"
}

export const validateHolder = (value: string): FieldStatus => {
  const v = value.trim()
  if (!v) return "empty"
  return v.length >= 2 ? "complete" : "incomplete"
}
