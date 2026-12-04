import type { CardBrand } from "./card-utils"

type IconProps = { className?: string; title?: string }

const Frame = ({ children, fill, stroke, className, title }: IconProps & { children: React.ReactNode; fill: string; stroke?: string }) => (
  <svg
    className={className}
    viewBox="0 0 34 24"
    width="34"
    height="24"
    role={title ? "img" : undefined}
    aria-hidden={title ? undefined : true}
    aria-label={title}
    focusable="false"
  >
    <rect x="0.5" y="0.5" width="33" height="23" rx="3.5" fill={fill} stroke={stroke ?? "rgba(0,0,0,.08)"} />
    {children}
  </svg>
)

const Visa = (p: IconProps) => (
  <Frame {...p} fill="#1A1F71">
    <text x="17" y="15.6" textAnchor="middle" fontFamily="Arial Black, Arial, sans-serif" fontWeight="900" fontStyle="italic" fontSize="9.5" fill="#fff" letterSpacing=".3">
      VISA
    </text>
  </Frame>
)

const Mastercard = (p: IconProps) => (
  <Frame {...p} fill="#1B1B1F">
    <circle cx="13.5" cy="12" r="6.2" fill="#EB001B" />
    <circle cx="20.5" cy="12" r="6.2" fill="#F79E1B" />
    <path d="M17 6.9a6.2 6.2 0 0 1 0 10.2 6.2 6.2 0 0 1 0-10.2z" fill="#FF5F00" />
  </Frame>
)

const Amex = (p: IconProps) => (
  <Frame {...p} fill="#1F72CD">
    <text x="17" y="14.8" textAnchor="middle" fontFamily="Arial, sans-serif" fontWeight="800" fontSize="7.4" fill="#fff" letterSpacing=".4">
      AMEX
    </text>
  </Frame>
)

const Discover = (p: IconProps) => (
  <Frame {...p} fill="#fff" stroke="rgba(0,0,0,.14)">
    <path d="M14 23.5h16.5a3 3 0 0 0 3-3V14c-5 4.6-11.6 8-19.5 9.5z" fill="#F48120" />
    <text x="16.6" y="12.6" textAnchor="middle" fontFamily="Arial, sans-serif" fontWeight="800" fontSize="5.6" fill="#231F20" letterSpacing=".1">
      DISCOVER
    </text>
  </Frame>
)

const Diners = (p: IconProps) => (
  <Frame {...p} fill="#fff" stroke="rgba(0,0,0,.14)">
    <circle cx="17" cy="12" r="7" fill="#0079BE" />
    <circle cx="14.4" cy="12" r="4.4" fill="none" stroke="#fff" strokeWidth="1.6" />
    <circle cx="19.6" cy="12" r="4.4" fill="none" stroke="#fff" strokeWidth="1.6" />
  </Frame>
)

const Jcb = (p: IconProps) => (
  <Frame {...p} fill="#fff" stroke="rgba(0,0,0,.14)">
    <rect x="6" y="5" width="7" height="14" rx="2.4" fill="#0E4C96" />
    <rect x="13.5" y="5" width="7" height="14" rx="2.4" fill="#E21836" />
    <rect x="21" y="5" width="7" height="14" rx="2.4" fill="#00A651" />
    <text x="17" y="14.2" textAnchor="middle" fontFamily="Arial, sans-serif" fontWeight="800" fontSize="5.6" fill="#fff">JCB</text>
  </Frame>
)

export const GenericCard = ({ className }: IconProps) => (
  <svg className={className} viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2.75" y="5.25" width="18.5" height="13.5" rx="2.25" />
    <path d="M2.75 9.5h18.5M6.5 15h3.5" />
  </svg>
)

export const CvcIcon = ({ className, amex }: IconProps & { amex?: boolean }) => (
  <svg className={className} viewBox="0 0 28 20" width="28" height="20" aria-hidden="true" focusable="false" fill="none">
    <rect x="1" y="1" width="26" height="18" rx="3" stroke="currentColor" strokeWidth="1.4" opacity=".55" />
    {!amex && <rect x="1.7" y="4.5" width="24.6" height="3.4" fill="currentColor" opacity=".35" />}
    <rect x={amex ? 15 : 13} y={amex ? 5 : 11} width={amex ? 9.5 : 11} height="5" rx="1.6" fill="var(--ep-accent)" opacity=".9" />
    <text x={amex ? 19.75 : 18.5} y={amex ? 9.05 : 15} textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="3.6" fontWeight="700" fill="#fff">
      {amex ? "1234" : "123"}
    </text>
  </svg>
)

export const LockIcon = ({ className }: IconProps) => (
  <svg className={className} viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false" fill="currentColor">
    <path d="M8 1.25a3.25 3.25 0 0 0-3.25 3.25V6.5h-.5A1.75 1.75 0 0 0 2.5 8.25v4.5c0 .97.78 1.75 1.75 1.75h7.5c.97 0 1.75-.78 1.75-1.75v-4.5c0-.97-.78-1.75-1.75-1.75h-.5V4.5A3.25 3.25 0 0 0 8 1.25zm1.75 5.25h-3.5V4.5a1.75 1.75 0 1 1 3.5 0v2z" />
  </svg>
)

export const AlertIcon = ({ className }: IconProps) => (
  <svg className={className} viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false" fill="currentColor">
    <path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1zm-.75 3.75a.75.75 0 0 1 1.5 0v3.5a.75.75 0 0 1-1.5 0v-3.5zM8 11.9a.9.9 0 1 1 0-1.8.9.9 0 0 1 0 1.8z" />
  </svg>
)

export const CheckIcon = ({ className }: IconProps) => (
  <svg className={className} viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4.5 10.5l3.5 3.5 7.5-8" />
  </svg>
)

export const Spinner = ({ className }: IconProps) => (
  <svg className={className} viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false" fill="none">
    <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeOpacity=".3" strokeWidth="2.2" />
    <path d="M17.5 10A7.5 7.5 0 0 0 10 2.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
)

const BRAND_ICONS: Record<Exclude<CardBrand, "unknown">, (p: IconProps) => React.ReactElement> = {
  visa: Visa,
  mastercard: Mastercard,
  amex: Amex,
  discover: Discover,
  diners: Diners,
  jcb: Jcb,
}

export const BrandIcon = ({ brand, className, title }: IconProps & { brand: Exclude<CardBrand, "unknown"> }) => {
  const Icon = BRAND_ICONS[brand]
  return <Icon className={className} title={title} />
}

export const BankIcon = ({ className }: IconProps) => (
  <svg className={className} viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3.5 9.25L12 4.5l8.5 4.75" />
    <path d="M5.5 10v7M9.8 10v7M14.2 10v7M18.5 10v7" />
    <path d="M3.5 19.5h17" />
  </svg>
)

export const ShieldIcon = ({ className }: IconProps) => (
  <svg className={className} viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
    <path d="M8 1.75l5 1.9v3.9c0 3.1-2.1 5.6-5 6.7-2.9-1.1-5-3.6-5-6.7v-3.9l5-1.9z" />
    <path d="M5.75 8.1l1.6 1.6 2.9-3.1" strokeLinecap="round" />
  </svg>
)
