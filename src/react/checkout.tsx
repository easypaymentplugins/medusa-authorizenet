import { useCallback, useId, useMemo, useRef, useState, type ReactNode } from "react"
import { EasyPaymentError, type OpaqueData } from "./accept"
import { BankForm, type BankFormProps, type BankFormHandle } from "./bank-form"
import { CardForm, type CardFormHandle, type CardFormProps } from "./card-form"
import { ErrorMessage } from "./fields"
import { BankIcon, GenericCard, ShieldIcon } from "./icons"
import { PayButton } from "./pay-button"
import { useEasyPayment, useRootProps } from "./provider"
import { ApplePayButton, GooglePayButton } from "./wallet-buttons"

export type PaymentMethod = "card" | "echeck" | "google_pay" | "apple_pay"

/** Exactly what the Medusa payment session expects as `data`. */
export interface EasyPaymentResult {
  payment_method: PaymentMethod
  opaque_data: OpaqueData
}

export interface EasyCheckoutProps {
  /** Order total in major units, e.g. 49.99 */
  amount: number
  currencyCode: string
  countryCode?: string
  /** Methods to offer, in order. Default: card, plus any wallet configured on the provider. eCheck is opt-in. */
  methods?: PaymentMethod[]
  /**
   * Create the Medusa payment session with `data` and complete the cart.
   * Throw to show an error; the shopper can retry.
   */
  onPay: (result: EasyPaymentResult) => Promise<void>
  onSuccess?: () => void
  onError?: (error: Error) => void
  /** Pay button text. Default "Pay {amount}". */
  buttonLabel?: ReactNode
  merchantName?: string
  card?: Omit<CardFormProps, "onSubmitRequest" | "disabled">
  bank?: Omit<BankFormProps, "onSubmitRequest" | "disabled" | "merchantName">
  /** Footer trust line. Set to null to hide. */
  footer?: ReactNode | null
  className?: string
}

const formatMoney = (amount: number, currency: string) => {
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency: currency.toUpperCase() }).format(amount)
  } catch {
    return `${amount.toFixed(2)} ${currency.toUpperCase()}`
  }
}

export function EasyCheckout(props: EasyCheckoutProps) {
  const { amount, currencyCode, countryCode = "US", onPay, onSuccess, onError, merchantName } = props
  const ctx = useEasyPayment()
  const root = useRootProps(["ep-checkout", props.className].filter(Boolean).join(" "))
  const id = useId()

  const methods = useMemo<PaymentMethod[]>(() => {
    const wanted =
      props.methods ??
      ([ctx.applePay && "apple_pay", ctx.googlePay && "google_pay", "card"].filter(Boolean) as PaymentMethod[])
    // ACH is a US-dollar network.
    return wanted.filter((m) => m !== "echeck" || currencyCode.toLowerCase() === "usd")
  }, [props.methods, ctx.applePay, ctx.googlePay, currencyCode])

  const formMethods = methods.filter((m): m is "card" | "echeck" => m === "card" || m === "echeck")
  const walletMethods = methods.filter((m) => m === "google_pay" || m === "apple_pay")

  const [tab, setTab] = useState<"card" | "echeck">(formMethods[0] ?? "card")
  const [state, setState] = useState<"idle" | "loading" | "success">("idle")
  const [error, setError] = useState<string>()
  const [walletAvail, setWalletAvail] = useState<Record<string, boolean>>({})
  const cardRef = useRef<CardFormHandle>(null)
  const bankRef = useRef<BankFormHandle>(null)

  const run = useCallback(
    async (method: PaymentMethod, getToken: () => Promise<OpaqueData>) => {
      setError(undefined)
      setState("loading")
      try {
        const opaque_data = await getToken()
        await onPay({ payment_method: method, opaque_data })
        setState("success")
        onSuccess?.()
      } catch (e) {
        setState("idle")
        const err = e as Error
        // Field validation is already shown next to the field.
        if (!(err instanceof EasyPaymentError && err.code === "validation")) {
          setError(err.message || "Payment failed. Please try again.")
        }
        onError?.(err)
      }
    },
    [onPay, onSuccess, onError]
  )

  const submit = () => {
    if (state !== "idle") return
    if (tab === "card") run("card", () => cardRef.current!.tokenize())
    else run("echeck", () => bankRef.current!.tokenize())
  }

  // Wallets call onPay inside their own sheet, so errors surface on the sheet and here.
  const walletToken = (method: PaymentMethod) => async (data: OpaqueData) => {
    setError(undefined)
    setState("loading")
    try {
      await onPay({ payment_method: method, opaque_data: data })
      setState("success")
      onSuccess?.()
    } catch (e) {
      setState("idle")
      setError((e as Error).message || "Payment failed. Please try again.")
      onError?.(e as Error)
      throw e
    }
  }
  const walletError = (e: EasyPaymentError) => setError(e.message)

  const anyWallet = walletMethods.some((m) => walletAvail[m])
  const busy = state !== "idle"
  const label = props.buttonLabel ?? `Pay ${formatMoney(amount, currencyCode)}`

  const footer =
    props.footer === null
      ? null
      : props.footer ?? (
          <>
            <ShieldIcon />
            <span>Payments are encrypted and processed securely by Authorize.net</span>
          </>
        )

  return (
    <form
      {...root}
      noValidate
      aria-busy={busy}
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      {walletMethods.length > 0 && (
        <div className="ep-express" hidden={!anyWallet}>
          <div className="ep-express__buttons" data-count={walletMethods.filter((m) => walletAvail[m]).length}>
            {walletMethods.map((m) =>
              m === "apple_pay" ? (
                <ApplePayButton
                  key={m}
                  amount={amount}
                  currencyCode={currencyCode}
                  countryCode={countryCode}
                  disabled={busy}
                  onToken={walletToken("apple_pay")}
                  onError={walletError}
                  onAvailability={(a) => setWalletAvail((s) => (s[m] === a ? s : { ...s, [m]: a }))}
                />
              ) : (
                <GooglePayButton
                  key={m}
                  amount={amount}
                  currencyCode={currencyCode}
                  countryCode={countryCode}
                  disabled={busy}
                  onToken={walletToken("google_pay")}
                  onError={walletError}
                  onAvailability={(a) => setWalletAvail((s) => (s[m] === a ? s : { ...s, [m]: a }))}
                />
              )
            )}
          </div>
          {formMethods.length > 0 && (
            <div className="ep-divider" role="separator">
              <span>or pay another way</span>
            </div>
          )}
        </div>
      )}

      {formMethods.length > 1 && (
        <div className="ep-tabs" role="tablist" aria-label="Payment method">
          {formMethods.map((m) => (
            <button
              key={m}
              type="button"
              role="tab"
              id={`${id}-tab-${m}`}
              aria-selected={tab === m}
              aria-controls={`${id}-panel`}
              tabIndex={tab === m ? 0 : -1}
              className="ep-tab"
              disabled={busy}
              onClick={() => {
                setTab(m)
                setError(undefined)
              }}
              onKeyDown={(e) => {
                if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return
                e.preventDefault()
                const n = formMethods[(formMethods.indexOf(tab) + 1) % formMethods.length]
                setTab(n)
                document.getElementById(`${id}-tab-${n}`)?.focus()
              }}
            >
              {m === "card" ? <GenericCard className="ep-tab__icon" /> : <BankIcon className="ep-tab__icon" />}
              <span className="ep-tab__text">
                <span className="ep-tab__title">{m === "card" ? "Card" : "Bank account"}</span>
                <span className="ep-tab__sub">{m === "card" ? "Credit or debit" : "ACH · US banks"}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      {formMethods.length > 0 && (
        <div
          id={`${id}-panel`}
          className="ep-panel"
          role={formMethods.length > 1 ? "tabpanel" : undefined}
          aria-labelledby={formMethods.length > 1 ? `${id}-tab-${tab}` : undefined}
        >
          {tab === "card" ? (
            <CardForm ref={cardRef} {...props.card} disabled={busy} onSubmitRequest={submit} />
          ) : (
            <BankForm ref={bankRef} {...props.bank} merchantName={merchantName} disabled={busy} onSubmitRequest={submit} />
          )}
        </div>
      )}

      {error && (
        <div className="ep-banner">
          <ErrorMessage id={`${id}-banner`} message={error} />
        </div>
      )}

      {formMethods.length > 0 && <PayButton state={state}>{label}</PayButton>}

      {footer && <p className="ep-footer">{footer}</p>}
    </form>
  )
}
