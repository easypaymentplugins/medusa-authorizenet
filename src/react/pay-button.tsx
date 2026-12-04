import type { ButtonHTMLAttributes, ReactNode } from "react"
import { CheckIcon, LockIcon, Spinner } from "./icons"
import { useRootProps } from "./provider"

export interface PayButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  state?: "idle" | "loading" | "success"
  loadingLabel?: ReactNode
  successLabel?: ReactNode
}

export function PayButton({
  state = "idle",
  loadingLabel = "Processing…",
  successLabel = "Payment complete",
  children,
  className,
  disabled,
  ...rest
}: PayButtonProps) {
  const root = useRootProps()
  return (
    <div {...root}>
      <button
        type="submit"
        {...rest}
        className={["ep-pay", className].filter(Boolean).join(" ")}
        data-state={state}
        disabled={disabled || state !== "idle"}
        aria-busy={state === "loading"}
      >
        <span className="ep-pay__icon" aria-hidden="true">
          {state === "loading" ? <Spinner className="ep-spin" /> : state === "success" ? <CheckIcon /> : <LockIcon />}
        </span>
        <span className="ep-pay__label" aria-live="polite">
          {state === "loading" ? loadingLabel : state === "success" ? successLabel : children}
        </span>
      </button>
    </div>
  )
}
