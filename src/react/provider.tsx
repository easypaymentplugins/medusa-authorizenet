import { createContext, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react"
import { loadAccept, type EasyPaymentEnvironment } from "./accept"
import type { ApplePayConfig, GooglePayConfig } from "./wallets"

export interface Appearance {
  /** "light" (default), "dark", or "auto" to follow the shopper's OS setting */
  theme?: "light" | "dark" | "auto"
  /** Override any design token. Keys map to CSS variables: accent → --ep-accent */
  variables?: Partial<{
    accent: string
    accentContrast: string
    background: string
    surface: string
    text: string
    textMuted: string
    border: string
    danger: string
    success: string
    radius: string
    fontFamily: string
    fontSize: string
    fieldHeight: string
  }>
}

export interface EasyPaymentConfig {
  /** Authorize.net API Login ID (public, safe for the browser) */
  apiLoginId: string
  /** Authorize.net Public Client Key (Account → Security Settings → Manage Public Client Key) */
  clientKey: string
  environment?: EasyPaymentEnvironment
  googlePay?: GooglePayConfig
  applePay?: ApplePayConfig
  appearance?: Appearance
}

interface Ctx extends EasyPaymentConfig {
  environment: EasyPaymentEnvironment
  acceptReady: boolean
  acceptError?: string
}

const EasyPaymentContext = createContext<Ctx | null>(null)

export function EasyPaymentProvider({ children, ...config }: EasyPaymentConfig & { children: ReactNode }) {
  const environment = config.environment ?? "sandbox"
  const [acceptReady, setReady] = useState(false)
  const [acceptError, setError] = useState<string>()

  useEffect(() => {
    let live = true
    loadAccept(environment)
      .then(() => live && setReady(true))
      .catch((e: Error) => live && setError(e.message))
    return () => {
      live = false
    }
  }, [environment])

  const value = useMemo<Ctx>(
    () => ({ ...config, environment, acceptReady, acceptError }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [config.apiLoginId, config.clientKey, environment, config.googlePay, config.applePay, config.appearance, acceptReady, acceptError]
  )

  return <EasyPaymentContext.Provider value={value}>{children}</EasyPaymentContext.Provider>
}

export const useEasyPayment = (): Ctx => {
  const ctx = useContext(EasyPaymentContext)
  if (!ctx) throw new Error("EasyPayment components must be rendered inside <EasyPaymentProvider>")
  return ctx
}

const VAR_NAMES: Record<string, string> = {
  accent: "--ep-accent",
  accentContrast: "--ep-accent-contrast",
  background: "--ep-bg",
  surface: "--ep-surface",
  text: "--ep-text",
  textMuted: "--ep-text-muted",
  border: "--ep-border",
  danger: "--ep-danger",
  success: "--ep-success",
  radius: "--ep-radius",
  fontFamily: "--ep-font",
  fontSize: "--ep-font-size",
  fieldHeight: "--ep-field-height",
}

/** Props for each component's root element: theme attribute plus token overrides. */
export const useRootProps = (className?: string) => {
  const { appearance } = useEasyPayment()
  const style = useMemo(() => {
    const s: Record<string, string> = {}
    for (const [k, v] of Object.entries(appearance?.variables ?? {})) {
      if (v && VAR_NAMES[k]) s[VAR_NAMES[k]] = v
    }
    return s as CSSProperties
  }, [appearance?.variables])
  return {
    className: ["ep-root", className].filter(Boolean).join(" "),
    "data-theme": appearance?.theme ?? "light",
    style,
  }
}
