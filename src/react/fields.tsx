import { useLayoutEffect, useRef, type RefObject } from "react"
import { digitsOnly } from "./card-utils"
import { AlertIcon } from "./icons"

export function ErrorMessage({ id, message }: { id: string; message?: string }) {
  return (
    <div id={id} className="ep-error" role="alert" aria-live="polite" data-visible={message ? "" : undefined}>
      {message ? (
        <>
          <AlertIcon className="ep-error__icon" />
          <span>{message}</span>
        </>
      ) : null}
    </div>
  )
}

/**
 * Keeps the caret next to the same digit after reformatting, so editing in the
 * middle of "4242 4242 4242 4242" doesn't throw the cursor to the end.
 */
export const useFormattedInput = () => {
  const pending = useRef<{ el: HTMLInputElement; pos: number } | null>(null)

  useLayoutEffect(() => {
    const p = pending.current
    if (p && document.activeElement === p.el) p.el.setSelectionRange(p.pos, p.pos)
    pending.current = null
  })

  return (el: HTMLInputElement, formatted: string) => {
    const raw = el.value
    const caret = el.selectionStart ?? raw.length
    if (caret >= raw.length) return
    const digitsBefore = digitsOnly(raw.slice(0, caret)).length
    let pos = 0
    let seen = 0
    while (pos < formatted.length && seen < digitsBefore) {
      if (/\d/.test(formatted[pos])) seen++
      pos++
    }
    pending.current = { el, pos }
  }
}

export const focusEnd = (ref: RefObject<HTMLInputElement | null>) => {
  const el = ref.current
  if (!el) return
  el.focus()
  const n = el.value.length
  try {
    el.setSelectionRange(n, n)
  } catch {
    /* some input types don't support selection */
  }
}
