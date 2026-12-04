import { forwardRef, useEffect, useId, useImperativeHandle, useRef, useState } from "react"
import { EasyPaymentError, tokenize, type AcceptBankData, type OpaqueData } from "./accept"
import { digitsOnly, type FieldStatus } from "./card-utils"
import { validateAccount, validateConfirm, validateHolder, validateRouting } from "./bank-utils"
import { ErrorMessage } from "./fields"
import { useEasyPayment, useRootProps } from "./provider"

type BankField = "holder" | "routing" | "account" | "confirm"
export type BankAccountType = AcceptBankData["accountType"]

export interface BankFormState {
  complete: boolean
  empty: boolean
  accountType: BankAccountType
  error?: string
}

export interface BankFormHandle {
  tokenize(): Promise<OpaqueData>
  focus(): void
  clear(): void
}

export interface BankFormProps {
  /** Account types offered. Default ["checking", "savings"]. */
  accountTypes?: BankAccountType[]
  defaultAccountHolder?: string
  /** Your business name, used in the ACH debit authorization text. */
  merchantName?: string
  /** Replace the authorization text entirely. Set to null to hide it. */
  mandate?: React.ReactNode | null
  /** Ask the shopper to re-type the account number. Default true. */
  confirmAccountNumber?: boolean
  showTestAccountShortcut?: boolean
  disabled?: boolean
  className?: string
  onChange?: (state: BankFormState) => void
  onSubmitRequest?: () => void
}

const TYPE_LABELS: Record<BankAccountType, string> = {
  checking: "Checking",
  savings: "Savings",
  businessChecking: "Business checking",
}

const MESSAGES: Record<BankField, Partial<Record<FieldStatus, string>>> = {
  holder: { empty: "Enter the account holder's name.", incomplete: "Enter the account holder's full name." },
  routing: {
    empty: "Enter your routing number.",
    incomplete: "Routing numbers are 9 digits.",
    invalid: "This routing number isn't valid. Check the first number on your check.",
  },
  account: {
    empty: "Enter your account number.",
    incomplete: "Your account number is too short.",
    invalid: "Account numbers are up to 17 digits.",
  },
  confirm: {
    empty: "Re-enter your account number.",
    incomplete: "Account numbers don't match yet.",
    invalid: "Account numbers don't match.",
  },
}

function CheckDiagram() {
  return (
    <svg className="ep-check-diagram" viewBox="0 0 320 132" role="img" aria-label="A paper check: the 9-digit routing number is printed first along the bottom, followed by the account number.">
      <rect x="1" y="1" width="318" height="130" rx="10" className="ep-check-paper" />
      <rect x="18" y="18" width="96" height="8" rx="4" className="ep-check-line" />
      <rect x="18" y="32" width="64" height="6" rx="3" className="ep-check-line ep-check-line--soft" />
      <rect x="222" y="18" width="80" height="8" rx="4" className="ep-check-line" />
      <rect x="18" y="58" width="200" height="1.5" className="ep-check-line ep-check-line--soft" />
      <rect x="232" y="50" width="70" height="14" rx="4" className="ep-check-line ep-check-line--soft" />
      <rect x="198" y="80" width="104" height="1.5" className="ep-check-line ep-check-line--soft" />
      <g className="ep-check-micr" fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace" fontSize="12.5" fontWeight="600">
        <text x="57" y="108" textAnchor="middle">123456789</text>
        <text x="166" y="108" textAnchor="middle">000123456789</text>
        <text x="262" y="108" textAnchor="middle">1001</text>
      </g>
      <rect x="14" y="94" width="86" height="20" rx="5" className="ep-check-hl ep-check-hl--routing" />
      <rect x="110" y="94" width="112" height="20" rx="5" className="ep-check-hl ep-check-hl--account" />
      <text x="57" y="128" textAnchor="middle" className="ep-check-caption">Routing</text>
      <text x="166" y="128" textAnchor="middle" className="ep-check-caption">Account</text>
    </svg>
  )
}

export const BankForm = forwardRef<BankFormHandle, BankFormProps>(function BankForm(props, ref) {
  const {
    accountTypes = ["checking", "savings"],
    confirmAccountNumber = true,
    showTestAccountShortcut = true,
    disabled,
    className,
    onChange,
    onSubmitRequest,
    merchantName,
  } = props
  const ctx = useEasyPayment()
  const root = useRootProps(["ep-bank", className].filter(Boolean).join(" "))
  const id = useId()

  const [holder, setHolder] = useState(props.defaultAccountHolder ?? "")
  const [type, setType] = useState<BankAccountType>(accountTypes[0] ?? "checking")
  const [routing, setRouting] = useState("")
  const [account, setAccount] = useState("")
  const [confirm, setConfirm] = useState("")
  const [touched, setTouched] = useState<Partial<Record<BankField, boolean>>>({})
  const [focused, setFocused] = useState<BankField>()
  const [submitted, setSubmitted] = useState(false)
  const [remote, setRemote] = useState<{ field?: string; message: string }>()
  const [helpOpen, setHelpOpen] = useState(false)

  const refs = {
    holder: useRef<HTMLInputElement>(null),
    routing: useRef<HTMLInputElement>(null),
    account: useRef<HTMLInputElement>(null),
    confirm: useRef<HTMLInputElement>(null),
  }

  const status: Record<BankField, FieldStatus | "off"> = {
    holder: validateHolder(holder),
    routing: validateRouting(routing),
    account: validateAccount(account),
    confirm: confirmAccountNumber ? validateConfirm(confirm, account) : "off",
  }
  const order: BankField[] = ["holder", "routing", "account", "confirm"]
  const active = order.filter((f) => status[f] !== "off")

  const fieldError = (f: BankField) => {
    if (remote?.field === f) return remote.message
    const s = status[f]
    if (s === "off" || s === "complete") return undefined
    if (s === "invalid" && (f !== "confirm" || touched.confirm || submitted)) return MESSAGES[f].invalid
    if (focused === f && s !== "empty") return undefined // don't nag mid-typing
    if ((touched[f] && s !== "empty") || submitted) return MESSAGES[f][s]
    return undefined
  }

  const complete = active.every((f) => status[f] === "complete")
  const empty = !holder && !routing && !account && !confirm
  const firstError = active.map(fieldError).find(Boolean) ?? remote?.message

  useEffect(() => {
    onChange?.({ complete, empty, accountType: type, error: firstError })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [complete, empty, type, firstError])

  const fillTest = () => {
    if (!holder) setHolder("Test Shopper")
    setRouting("111000025")
    setAccount("1234567890")
    setConfirm("1234567890")
    setRemote(undefined)
  }

  useImperativeHandle(ref, () => ({
    focus: () => refs.holder.current?.focus(),
    clear: () => {
      setRouting("")
      setAccount("")
      setConfirm("")
      setTouched({})
      setSubmitted(false)
      setRemote(undefined)
    },
    tokenize: async () => {
      setSubmitted(true)
      const bad = active.find((f) => status[f] !== "complete")
      if (bad) {
        refs[bad].current?.focus()
        throw new EasyPaymentError(MESSAGES[bad][status[bad] as FieldStatus] ?? "Check your bank details.", "validation", bad)
      }
      if (ctx.acceptError) throw new EasyPaymentError(ctx.acceptError, "script_load_failed")
      try {
        return await tokenize(
          ctx.environment,
          { clientKey: ctx.clientKey, apiLoginId: ctx.apiLoginId },
          {
            bankData: {
              nameOnAccount: holder.trim().slice(0, 22),
              routingNumber: digitsOnly(routing),
              accountNumber: digitsOnly(account),
              accountType: type,
              echeckType: "WEB",
            },
          }
        )
      } catch (e) {
        const err = e as EasyPaymentError
        // Field errors show next to the field; general errors are the caller's to show (EasyCheckout uses a banner).
        if (err.field) setRemote({ field: err.field, message: err.message })
        if (err.field && err.field in refs) refs[err.field as BankField].current?.focus()
        throw e
      }
    },
  }))

  const field = (
    f: BankField,
    label: string,
    input: Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> & { value: string; set: (v: string) => void; digits?: number },
    hint?: React.ReactNode
  ) => {
    const err = fieldError(f)
    const errId = `${id}-${f}-error`
    const { set, digits, ...rest } = input
    return (
      <div className="ep-field">
        <label className="ep-label" htmlFor={`${id}-${f}`}>
          {label}
        </label>
        <div className="ep-input-wrap" data-state={err ? "invalid" : status[f] === "complete" ? "complete" : undefined}>
          <input
            ref={refs[f]}
            id={`${id}-${f}`}
            className="ep-input"
            spellCheck={false}
            disabled={disabled}
            aria-invalid={!!err}
            aria-describedby={err ? errId : undefined}
            onChange={(e) => {
              set(digits ? digitsOnly(e.target.value).slice(0, digits) : e.target.value)
              if (remote && (remote.field === f || !remote.field)) setRemote(undefined)
            }}
            onFocus={() => setFocused(f)}
            onBlur={() => {
              setTouched((t) => ({ ...t, [f]: true }))
              setFocused((c) => (c === f ? undefined : c))
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault()
                onSubmitRequest?.()
              }
            }}
            {...rest}
          />
          {hint}
        </div>
        <ErrorMessage id={errId} message={err} />
      </div>
    )
  }

  const mandate =
    props.mandate === null
      ? null
      : props.mandate ?? (
          <>
            By paying, you authorize {merchantName ?? "us"} to debit the bank account above for the amount shown,
            in accordance with the NACHA rules. You can revoke this authorization by contacting us before the payment
            is processed.
          </>
        )

  return (
    <div {...root} data-disabled={disabled ? "" : undefined}>
      <div className="ep-label-row ep-label-row--flush">
        <span className="ep-section-title">Bank account</span>
        {ctx.environment === "sandbox" && showTestAccountShortcut && (
          <button type="button" className="ep-link" onClick={fillTest} disabled={disabled}>
            Use test account
          </button>
        )}
      </div>

      {accountTypes.length > 1 && (
        <div className="ep-field">
          <div className="ep-segmented" role="radiogroup" aria-label="Account type">
            {accountTypes.map((t) => (
              <button
                key={t}
                type="button"
                role="radio"
                aria-checked={type === t}
                className="ep-segmented__item"
                disabled={disabled}
                onClick={() => setType(t)}
                onKeyDown={(e) => {
                  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return
                  e.preventDefault()
                  const i = accountTypes.indexOf(type)
                  const n = accountTypes[(i + (e.key === "ArrowRight" ? 1 : accountTypes.length - 1)) % accountTypes.length]
                  setType(n)
                  ;(e.currentTarget.parentElement?.querySelector(`[data-type="${n}"]`) as HTMLElement | null)?.focus()
                }}
                data-type={t}
                tabIndex={type === t ? 0 : -1}
              >
                {TYPE_LABELS[t]}
              </button>
            ))}
          </div>
        </div>
      )}

      {field("holder", "Account holder name", {
        value: holder,
        set: setHolder,
        autoComplete: "name",
        autoCapitalize: "words",
        placeholder: "As it appears on the account",
        maxLength: 22,
      })}

      <div className="ep-grid-2">
        {field("routing", "Routing number", {
          value: routing,
          set: setRouting,
          digits: 9,
          inputMode: "numeric",
          autoComplete: "off",
          placeholder: "9 digits",
        })}
        {field("account", "Account number", {
          value: account,
          set: setAccount,
          digits: 17,
          inputMode: "numeric",
          autoComplete: "off",
          placeholder: "4–17 digits",
        })}
      </div>

      {confirmAccountNumber &&
        field(
          "confirm",
          "Confirm account number",
          {
            value: confirm,
            set: setConfirm,
            digits: 17,
            inputMode: "numeric",
            autoComplete: "off",
            placeholder: "Re-enter account number",
            onPaste: (e) => e.preventDefault(),
          },
          status.confirm === "complete" ? <span className="ep-match" aria-hidden="true">✓</span> : null
        )}

      <div className="ep-help">
        <button
          type="button"
          className="ep-link ep-help__toggle"
          aria-expanded={helpOpen}
          aria-controls={`${id}-help`}
          onClick={() => setHelpOpen((o) => !o)}
        >
          Where do I find these numbers?
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" className="ep-chevron">
            <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <div id={`${id}-help`} className="ep-help__panel" hidden={!helpOpen}>
          <CheckDiagram />
          <p>
            Look along the bottom of a check. The <strong>routing number</strong> is the first 9 digits; your{" "}
            <strong>account number</strong> follows it. You can also find both in your bank's app.
          </p>
        </div>
      </div>

      {mandate && <p className="ep-mandate">{mandate}</p>}
    </div>
  )
})
