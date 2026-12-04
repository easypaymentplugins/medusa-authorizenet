import { useState } from "react"
import { createRoot } from "react-dom/client"
import { EasyCheckout, EasyPaymentProvider, type PaymentMethod } from "../../src/react"

/* Offline Accept.js stand-in so the demo runs without credentials. */
;(window as any).Accept = {
  dispatchData(secure: any, cb: (r: any) => void) {
    setTimeout(() => {
      const bank = !!secure.bankData
      cb({
        messages: { resultCode: "Ok", message: [{ code: "I_WC_01", text: "Successful." }] },
        opaqueData: { dataDescriptor: bank ? "COMMON.ACCEPT.INAPP.CHECK" : "COMMON.ACCEPT.INAPP.PAYMENT", dataValue: "demo-token" },
      })
    }, 650)
  },
}

const ACCENTS = ["#4f46e5", "#0f766e", "#111827", "#c2410c", "#be185d"]

function Demo() {
  const [theme, setTheme] = useState<"light" | "dark">(
    matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"
  )
  const [accent, setAccent] = useState(ACCENTS[0])
  const [echeck, setEcheck] = useState(true)
  const [key, setKey] = useState(0)
  document.documentElement.dataset.theme = theme

  const methods: PaymentMethod[] = ["google_pay", "card", ...(echeck ? (["echeck"] as const) : [])]

  return (
    <div className="page">
      <header className="topbar">
        <div className="brand">
          <span className="logo" aria-hidden="true">◆</span> Northwind Supply
        </div>
        <div className="controls">
          <div className="swatches" role="radiogroup" aria-label="Accent color">
            {ACCENTS.map((c) => (
              <button
                key={c}
                role="radio"
                aria-checked={accent === c}
                aria-label={`Accent ${c}`}
                className="swatch"
                style={{ background: c }}
                onClick={() => setAccent(c)}
              />
            ))}
          </div>
          <label className="toggle">
            <input type="checkbox" checked={echeck} onChange={(e) => setEcheck(e.target.checked)} /> eCheck
          </label>
          <button className="ghost" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
            {theme === "dark" ? "Light" : "Dark"} mode
          </button>
        </div>
      </header>

      <main className="layout">
        <section className="summary" aria-label="Order summary">
          <p className="eyebrow">Order summary</p>
          <p className="total">$128.40</p>
          <ul className="lines">
            <li>
              <span className="thumb t1" />
              <span className="name">
                Linen field jacket<small>Olive · M</small>
              </span>
              <span>$98.00</span>
            </li>
            <li>
              <span className="thumb t2" />
              <span className="name">
                Waxed canvas tote<small>Natural</small>
              </span>
              <span>$22.00</span>
            </li>
          </ul>
          <dl className="totals">
            <div>
              <dt>Subtotal</dt>
              <dd>$120.00</dd>
            </div>
            <div>
              <dt>Shipping</dt>
              <dd>Free</dd>
            </div>
            <div>
              <dt>Tax</dt>
              <dd>$8.40</dd>
            </div>
            <div className="grand">
              <dt>Total due</dt>
              <dd>$128.40</dd>
            </div>
          </dl>
        </section>

        <section className="pay" aria-label="Payment">
          <h1>Payment</h1>
          <EasyPaymentProvider
            key={key}
            apiLoginId="demo"
            clientKey="demo"
            environment="sandbox"
            googlePay={{ gatewayMerchantId: "demo", merchantName: "Northwind Supply" }}
            appearance={{ theme, variables: { accent } }}
          >
            <EasyCheckout
              amount={128.4}
              currencyCode="usd"
              merchantName="Northwind Supply"
              methods={methods}
              onPay={async (r) => {
                await new Promise((res) => setTimeout(res, 900))
                if (r.payment_method === "card" && (document.activeElement as HTMLElement)?.dataset?.decline) {
                  throw new Error("Payment declined: This transaction has been declined.")
                }
                console.log("Medusa session data:", r)
              }}
              onSuccess={() => setTimeout(() => setKey((k) => k + 1), 2500)}
            />
          </EasyPaymentProvider>
        </section>
      </main>
    </div>
  )
}

createRoot(document.getElementById("root")!).render(<Demo />)
