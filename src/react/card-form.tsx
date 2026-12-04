import { forwardRef, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from "react"
import { EasyPaymentError, tokenize, type OpaqueData } from "./accept"
import {
  BRANDS,
  detectBrand,
  digitsOnly,
  formatCardNumber,
  formatExpiry,
  parseExpiry,
  validateCvc,
  validateExpiry,
  validateNumber,
  validatePostal,
  type CardBrand,
  type FieldStatus,
} from "./card-utils"
import { ErrorMessage, focusEnd, useFormattedInput } from "./fields"
import { BrandIcon, CvcIcon, GenericCard } from "./icons"
import { useEasyPayment, useRootProps } from "./provider"

type CardField = "name" | "number" | "expiry" | "cvc" | "postal"

export interface CardFormState {
  complete: boolean
  empty: boolean
  brand: CardBrand
  error?: string
}

export interface CardFormLabels {
  name: string
  card: string
  number: string
  expiry: string
  cvc: string
  postal: string
  testCard: string
}

export interface CardFormProps {
  /** Show a "Name on card" field. Default false. */
  showCardholderName?: boolean
  /** Show a postal code field (improves AVS match rates). Default true. */
  showPostalCode?: boolean
  /** Show the "Use test card" shortcut in sandbox. Default true. */
  showTestCardShortcut?: boolean
  disabled?: boolean
  autoFocus?: boolean
  defaultName?: string
  defaultPostalCode?: string
  labels?: Partial<CardFormLabels>
  className?: string
  onChange?: (state: CardFormState) => void
  /** Fired when the shopper presses Enter in the last field. */
  onSubmitRequest?: () => void
}

export interface CardFormHandle {
  /** Validates, then exchanges the card for a one-time Authorize.net token. */
  tokenize(): Promise<OpaqueData>
  focus(): void
  clear(): void
}

const DEFAULT_LABELS: CardFormLabels = {
  name: "Name on card",
  card: "Card information",
  number: "Card number",
  expiry: "Expiration date (MM / YY)",
  cvc: "Security code",
  postal: "ZIP / Postal code",
  testCard: "Use test card",
}

const MESSAGES: Record<CardField, Partial<Record<FieldStatus, string>>> = {
  name: { empty: "Enter the name on your card.", incomplete: "Enter the name on your card." },
  number: {
    empty: "Enter your card number.",
    incomplete: "Your card number is incomplete.",
    invalid: "Your card number is invalid.",
  },
  expiry: {
    empty: "Enter your card's expiration date.",
    incomplete: "Your card's expiration date is incomplete.",
    invalid: "Your card's expiration date is invalid or in the past.",
  },
  cvc: {
    empty: "Enter your card's security code.",
    incomplete: "Your card's security code is incomplete.",
    invalid: "Your card's security code is invalid.",
  },
  postal: { empty: "Enter your ZIP / postal code.", incomplete: "Your ZIP / postal code is incomplete." },
}

const ACCEPTED: Exclude<CardBrand, "unknown">[] = ["visa", "mastercard", "amex", "discover"]

export const CardForm = forwardRef<CardFormHandle, CardFormProps>(function CardForm(props, ref) {
  const {
    showCardholderName = false,
    showPostalCode = true,
    showTestCardShortcut = true,
    disabled,
    autoFocus,
    className,
    onChange,
    onSubmitRequest,
  } = props
  const ctx = useEasyPayment()
  const root = useRootProps(["ep-card", className].filter(Boolean).join(" "))
  const L = { ...DEFAULT_LABELS, ...props.labels }
  const id = useId()

  const [name, setName] = useState(props.defaultName ?? "")
  const [number, setNumber] = useState("")
  const [expiry, setExpiry] = useState("")
  const [cvc, setCvc] = useState("")
  const [postal, setPostal] = useState(props.defaultPostalCode ?? "")
  const [touched, setTouched] = useState<Partial<Record<CardField, boolean>>>({})
  const [submitted, setSubmitted] = useState(false)
  const [remote, setRemote] = useState<{ field?: string; message: string }>()
  const [focused, setFocused] = useState<CardField>()

  const refs = {
    name: useRef<HTMLInputElement>(null),
    number: useRef<HTMLInputElement>(null),
    expiry: useRef<HTMLInputElement>(null),
    cvc: useRef<HTMLInputElement>(null),
    postal: useRef<HTMLInputElement>(null),
  }
  const keepCaret = useFormattedInput()

  const spec = detectBrand(number)
  const brand: CardBrand = spec?.brand ?? "unknown"

  const status: Record<CardField, FieldStatus | "off"> = {
    name: showCardholderName ? (name.trim() ? "complete" : "empty") : "off",
    number: validateNumber(number),
    expiry: validateExpiry(expiry),
    cvc: validateCvc(cvc, spec),
    postal: showPostalCode ? validatePostal(postal) : "off",
  }
  const order: CardField[] = ["name", "number", "expiry", "cvc", "postal"]
  const active = order.filter((f) => status[f] !== "off")

  const fieldError = (f: CardField): string | undefined => {
    if (remote?.field === f) return remote.message
    const s = status[f]
    if (s === "off" || s === "complete") return undefined
    if (s === "invalid") return MESSAGES[f].invalid
    if (focused === f && s === "incomplete") return undefined // don't nag mid-typing
    if ((touched[f] && s === "incomplete") || submitted) return MESSAGES[f][s]
    return undefined
  }

  const firstError = active.map(fieldError).find(Boolean) ?? (remote && !remote.field ? remote.message : undefined)
  const groupFields: CardField[] = ["number", "expiry", "cvc", "postal"]
  const groupError = groupFields.map((f) => (status[f] === "off" ? undefined : fieldError(f))).find(Boolean)
  const nameError = fieldError("name")

  const complete = active.every((f) => status[f] === "complete")
  const empty = !name && !number && !expiry && !cvc && !postal

  useEffect(() => {
    onChange?.({ complete, empty, brand, error: firstError })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [complete, empty, brand, firstError])

  const clearRemote = (f: CardField) => remote && (remote.field === f || !remote.field) && setRemote(undefined)
  const blur = (f: CardField) => () => {
    setTouched((t) => ({ ...t, [f]: true }))
    setFocused((cur) => (cur === f ? undefined : cur))
  }
  const focus = (f: CardField) => () => setFocused(f)

  const next = (after: CardField) => {
    const i = active.indexOf(after)
    const n = active[i + 1]
    if (n && n !== "name") focusEnd(refs[n])
  }

  const onKeyDown = (f: CardField) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault()
      onSubmitRequest?.()
      return
    }
    // Backspace in an empty field jumps back to the previous one.
    if (e.key === "Backspace" && !e.currentTarget.value) {
      const i = active.indexOf(f)
      const prev = active[i - 1]
      if (prev && prev !== "name" && f !== "number") {
        e.preventDefault()
        focusEnd(refs[prev])
      }
    }
  }

  const fillTestCard = () => {
    const yy = String((new Date().getFullYear() + 3) % 100).padStart(2, "0")
    setNumber("4111 1111 1111 1111")
    setExpiry(`12 / ${yy}`)
    setCvc("123")
    if (showPostalCode) setPostal("46201")
    if (showCardholderName && !name) setName("Test Shopper")
    setRemote(undefined)
    setTimeout(() => refs[showPostalCode ? "postal" : "cvc"].current?.focus(), 0)
  }

  useImperativeHandle(ref, () => ({
    focus: () => focusEnd(showCardholderName ? refs.name : refs.number),
    clear: () => {
      setNumber("")
      setExpiry("")
      setCvc("")
      setTouched({})
      setSubmitted(false)
      setRemote(undefined)
    },
    tokenize: async () => {
      setSubmitted(true)
      const bad = active.find((f) => status[f] !== "complete")
      if (bad) {
        focusEnd(refs[bad])
        const s = status[bad] as FieldStatus
        throw new EasyPaymentError(MESSAGES[bad][s] ?? "Check your card details.", "validation", bad)
      }
      if (ctx.acceptError) throw new EasyPaymentError(ctx.acceptError, "script_load_failed")
      const exp = parseExpiry(expiry)!
      try {
        return await tokenize(
          ctx.environment,
          { clientKey: ctx.clientKey, apiLoginId: ctx.apiLoginId },
          {
            cardData: {
              cardNumber: digitsOnly(number),
              month: exp.month,
              year: "20" + exp.year,
              cardCode: digitsOnly(cvc),
              ...(showPostalCode ? { zip: postal.trim() } : {}),
              ...(showCardholderName ? { fullName: name.trim() } : {}),
            },
          }
        )
      } catch (e) {
        const err = e as EasyPaymentError
        // Field errors show next to the field; general errors are the caller's to show (EasyCheckout uses a banner).
        if (err.field) setRemote({ field: err.field, message: err.message })
        if (err.field && err.field in refs) focusEnd(refs[err.field as CardField])
        throw e
      }
    },
  }))

  const segState = (f: CardField) => (fieldError(f) ? "invalid" : status[f] === "complete" ? "complete" : undefined)
  const cvcLen = spec?.cvcLength ?? 3
  const sandbox = ctx.environment === "sandbox"
  const brandLabel = spec ? BRANDS.find((b) => b.brand === spec.brand)?.label : undefined
  const errorId = `${id}-error`
  const nameErrorId = `${id}-name-error`
  const showShortcut = useMemo(() => sandbox && showTestCardShortcut, [sandbox, showTestCardShortcut])

  return (
    <div {...root} data-disabled={disabled ? "" : undefined}>
      {showCardholderName && (
        <div className="ep-field">
          <label className="ep-label" htmlFor={`${id}-name`}>
            {L.name}
          </label>
          <div className="ep-input-wrap" data-state={segState("name")}>
            <input
              ref={refs.name}
              id={`${id}-name`}
              className="ep-input"
              autoComplete="cc-name"
              autoCapitalize="words"
              spellCheck={false}
              placeholder="Full name"
              value={name}
              disabled={disabled}
              aria-invalid={!!nameError}
              aria-describedby={nameError ? nameErrorId : undefined}
              onChange={(e) => {
                setName(e.target.value)
                clearRemote("name")
              }}
              onFocus={focus("name")}
              onBlur={blur("name")}
              onKeyDown={onKeyDown("name")}
            />
          </div>
          <ErrorMessage id={nameErrorId} message={nameError} />
        </div>
      )}

      <div className="ep-field" role="group" aria-labelledby={`${id}-card-label`}>
        <div className="ep-label-row">
          <span className="ep-label" id={`${id}-card-label`}>
            {L.card}
          </span>
          {showShortcut && (
            <button type="button" className="ep-link" onClick={fillTestCard} disabled={disabled}>
              {L.testCard}
            </button>
          )}
        </div>

        <div className="ep-group" data-invalid={groupError ? "" : undefined}>
          <div className="ep-seg ep-seg--number" data-state={segState("number")}>
            <input
              ref={refs.number}
              className="ep-input ep-input--number"
              aria-label={L.number}
              autoComplete="cc-number"
              inputMode="numeric"
              autoFocus={autoFocus}
              spellCheck={false}
              placeholder="1234 1234 1234 1234"
              value={number}
              disabled={disabled}
              aria-invalid={!!fieldError("number")}
              aria-describedby={fieldError("number") ? errorId : undefined}
              onChange={(e) => {
                const formatted = formatCardNumber(e.target.value)
                keepCaret(e.target, formatted)
                setNumber(formatted)
                clearRemote("number")
                const atEnd = (e.target.selectionStart ?? 0) >= e.target.value.length
                if (atEnd && validateNumber(formatted) === "complete") {
                  const s = detectBrand(formatted)
                  const len = digitsOnly(formatted).length
                  if (len >= 16 || !s || len === Math.max(...s.lengths)) next("number")
                }
              }}
              onFocus={focus("number")}
              onBlur={blur("number")}
              onKeyDown={onKeyDown("number")}
            />
            <span className="ep-brands" aria-hidden={!brandLabel}>
              {spec ? (
                <BrandIcon key={spec.brand} brand={spec.brand} className="ep-brand ep-brand--active" title={brandLabel} />
              ) : number ? (
                <GenericCard className="ep-brand-generic" />
              ) : (
                ACCEPTED.map((b) => <BrandIcon key={b} brand={b} className="ep-brand" />)
              )}
            </span>
          </div>

          <div className="ep-seg ep-seg--expiry" data-state={segState("expiry")}>
            <input
              ref={refs.expiry}
              className="ep-input"
              aria-label={L.expiry}
              autoComplete="cc-exp"
              inputMode="numeric"
              spellCheck={false}
              placeholder="MM / YY"
              value={expiry}
              disabled={disabled}
              aria-invalid={!!fieldError("expiry")}
              aria-describedby={fieldError("expiry") ? errorId : undefined}
              onChange={(e) => {
                const deleting = (e.nativeEvent as InputEvent).inputType?.startsWith("delete")
                const formatted = formatExpiry(e.target.value, deleting)
                setExpiry(formatted)
                clearRemote("expiry")
                if (!deleting && validateExpiry(formatted) === "complete") next("expiry")
              }}
              onFocus={focus("expiry")}
              onBlur={blur("expiry")}
              onKeyDown={onKeyDown("expiry")}
            />
          </div>

          <div className="ep-seg ep-seg--cvc" data-state={segState("cvc")}>
            <input
              ref={refs.cvc}
              className="ep-input"
              aria-label={L.cvc}
              autoComplete="cc-csc"
              inputMode="numeric"
              spellCheck={false}
              placeholder={cvcLen === 4 ? "CVV" : "CVC"}
              maxLength={4}
              value={cvc}
              disabled={disabled}
              aria-invalid={!!fieldError("cvc")}
              aria-describedby={fieldError("cvc") ? errorId : undefined}
              onChange={(e) => {
                const v = digitsOnly(e.target.value).slice(0, cvcLen)
                setCvc(v)
                clearRemote("cvc")
                if (v.length === cvcLen && showPostalCode) next("cvc")
              }}
              onFocus={focus("cvc")}
              onBlur={blur("cvc")}
              onKeyDown={onKeyDown("cvc")}
            />
            <CvcIcon className="ep-cvc-icon" amex={brand === "amex"} />
          </div>

          {showPostalCode && (
            <div className="ep-seg ep-seg--postal" data-state={segState("postal")}>
              <input
                ref={refs.postal}
                className="ep-input"
                aria-label={L.postal}
                autoComplete="postal-code"
                autoCapitalize="characters"
                spellCheck={false}
                placeholder="ZIP / Postal code"
                maxLength={10}
                value={postal}
                disabled={disabled}
                aria-invalid={!!fieldError("postal")}
                aria-describedby={fieldError("postal") ? errorId : undefined}
                onChange={(e) => {
                  setPostal(e.target.value.toUpperCase())
                  clearRemote("postal")
                }}
                onFocus={focus("postal")}
                onBlur={blur("postal")}
                onKeyDown={onKeyDown("postal")}
              />
            </div>
          )}
        </div>
        <ErrorMessage id={errorId} message={groupError} />
      </div>
    </div>
  )
})
