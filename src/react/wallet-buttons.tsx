import { useEffect, useRef, useState } from "react"
import { EasyPaymentError, type OpaqueData } from "./accept"
import { useEasyPayment, useRootProps } from "./provider"
import { createGooglePayClient, isApplePayReady, isGooglePayReady, requestGooglePay, startApplePay } from "./wallets"

export interface WalletButtonProps {
  amount: number
  currencyCode: string
  /** ISO country of your business. Default "US". */
  countryCode?: string
  /** Called with the wallet token. Create the Medusa payment session and complete the cart here. */
  onToken: (data: OpaqueData) => Promise<void>
  onError?: (error: EasyPaymentError) => void
  /** Called once availability is known, so layouts can hide an empty express section. */
  onAvailability?: (available: boolean) => void
  disabled?: boolean
  className?: string
}

export interface GooglePayButtonProps extends WalletButtonProps {
  buttonType?: "plain" | "buy" | "checkout" | "pay" | "order" | "book" | "donate" | "subscribe"
  buttonColor?: "default" | "black" | "white"
}

const asError = (e: unknown) =>
  e instanceof EasyPaymentError ? e : new EasyPaymentError((e as Error)?.message ?? "Payment failed", "unknown")

export function GooglePayButton(props: GooglePayButtonProps) {
  const ctx = useEasyPayment()
  const root = useRootProps(["ep-wallet ep-wallet--google", props.className].filter(Boolean).join(" "))
  const host = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  const latest = useRef(props)
  latest.current = props

  useEffect(() => {
    const cfg = ctx.googlePay
    if (!cfg) return props.onAvailability?.(false)
    let live = true
    ;(async () => {
      const ok = await isGooglePayReady(ctx.environment, cfg)
      props.onAvailability?.(ok)
      if (!ok || !live || !host.current) return
      const client = await createGooglePayClient(ctx.environment)
      const theme = ctx.appearance?.theme === "dark" ? "white" : "black"
      const button = client.createButton({
        buttonColor: props.buttonColor ?? (theme === "white" ? "white" : "default"),
        buttonType: props.buttonType ?? "pay",
        buttonSizeMode: "fill",
        buttonRadius: 10,
        onClick: async () => {
          const p = latest.current
          if (p.disabled) return
          try {
            const data = await requestGooglePay(ctx.environment, cfg, {
              amount: p.amount,
              currencyCode: p.currencyCode,
              countryCode: p.countryCode ?? "US",
            })
            await p.onToken(data)
          } catch (e) {
            const err = asError(e)
            if (err.code !== "canceled") p.onError?.(err)
          }
        },
      })
      if (!live || !host.current) return
      host.current.replaceChildren(button)
      setReady(true)
    })()
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.environment, ctx.googlePay, ctx.appearance?.theme])

  return <div {...root} ref={host} hidden={!ready} data-disabled={props.disabled ? "" : undefined} />
}

export interface ApplePayButtonProps extends WalletButtonProps {
  buttonType?: "plain" | "buy" | "check-out" | "pay" | "order" | "book" | "donate" | "subscribe"
  buttonStyle?: "black" | "white" | "white-outline"
}

export function ApplePayButton(props: ApplePayButtonProps) {
  const ctx = useEasyPayment()
  const root = useRootProps(["ep-wallet ep-wallet--apple", props.className].filter(Boolean).join(" "))
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const ok = !!ctx.applePay && isApplePayReady()
    setReady(ok)
    props.onAvailability?.(ok)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.applePay])

  if (!ready || !ctx.applePay) return null
  const style = props.buttonStyle ?? (ctx.appearance?.theme === "dark" ? "white" : "black")

  return (
    <div {...root}>
      <button
        type="button"
        className="ep-applepay"
        data-style={style}
        data-type={props.buttonType ?? "pay"}
        aria-label="Pay with Apple Pay"
        disabled={props.disabled}
        lang="en"
        // Must stay synchronous: Safari only opens the sheet from a direct user gesture.
        onClick={() => {
          startApplePay(
            ctx.applePay!,
            { amount: props.amount, currencyCode: props.currencyCode, countryCode: props.countryCode ?? "US" },
            props.onToken
          ).catch((e) => {
            const err = asError(e)
            if (err.code !== "canceled") props.onError?.(err)
          })
        }}
        style={{ ["WebkitAppearance" as string]: "-apple-pay-button" }}
      />
    </div>
  )
}
