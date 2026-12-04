import { useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { EasyCheckout, EasyPaymentProvider, type EasyPaymentResult, type PaymentMethod } from "../../src/react"

type Config = { apiLoginId: string; clientKey: string; gatewayId?: string; error?: string }
type Entry = { at: string; step: string; ok: boolean; detail: unknown }

const post = async (path: string, body: unknown) => {
  const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
  const json = await res.json()
  if (!res.ok) throw new Error(json.message ?? `HTTP ${res.status}`)
  return json
}

function Live() {
  const [cfg, setCfg] = useState<Config>()
  const [amount, setAmount] = useState(12.5)
  const [capture, setCapture] = useState(false)
  const [last, setLast] = useState<Record<string, unknown>>()
  const [log, setLog] = useState<Entry[]>([])
  const [key, setKey] = useState(0)

  useEffect(() => {
    fetch("/config").then((r) => r.json()).then(setCfg)
  }, [])

  const add = (step: string, ok: boolean, detail: unknown) =>
    setLog((l) => [{ at: new Date().toLocaleTimeString(), step, ok, detail }, ...l])

  const action = async (name: "capture" | "void" | "refund" | "status", extra: Record<string, unknown> = {}) => {
    try {
      const out = await post(`/api/${name}`, { data: last, ...extra })
      setLast(out.data ?? last)
      add(name, true, out)
    } catch (e) {
      add(name, false, (e as Error).message)
    }
  }

  if (!cfg) return <p className="muted">Loading config…</p>
  if (cfg.error) return <p className="err">{cfg.error}</p>

  const methods: PaymentMethod[] = ["google_pay", "card", "echeck"]

  return (
    <div className="wrap">
      <section className="panel">
        <h1>Live sandbox test</h1>
        <div className="opts">
          <label>
            Amount $
            <input type="number" step="0.01" value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
          </label>
          <label>
            <input type="checkbox" checked={capture} onChange={(e) => setCapture(e.target.checked)} /> capture immediately
          </label>
        </div>
        <EasyPaymentProvider
          key={key}
          apiLoginId={cfg.apiLoginId}
          clientKey={cfg.clientKey}
          environment="sandbox"
          googlePay={cfg.gatewayId ? { gatewayMerchantId: cfg.gatewayId, merchantName: "EasyPayment Sandbox" } : undefined}
          appearance={{ theme: "light" }}
        >
          <EasyCheckout
            amount={amount}
            currencyCode="usd"
            merchantName="EasyPayment Sandbox"
            methods={methods}
            card={{ showCardholderName: true }}
            onPay={async (result: EasyPaymentResult) => {
              add("tokenized", true, { method: result.payment_method, descriptor: result.opaque_data.dataDescriptor })
              try {
                const out = await post("/api/pay", { result, amount, capture })
                setLast(out.data)
                add("authorize", true, out)
              } catch (e) {
                add("authorize", false, (e as Error).message)
                throw e
              }
            }}
            onSuccess={() => setTimeout(() => setKey((k) => k + 1), 1500)}
          />
        </EasyPaymentProvider>
      </section>

      <section className="panel">
        <h2>Last payment</h2>
        <div className="actions">
          <button disabled={!last} onClick={() => action("status")}>Status</button>
          <button disabled={!last} onClick={() => action("capture")}>Capture</button>
          <button disabled={!last} onClick={() => action("void")}>Void / cancel</button>
          <button disabled={!last} onClick={() => action("refund", { amount: (last?.amount as number) ?? amount })}>Refund full</button>
          <button disabled={!last} onClick={() => action("refund", { amount: 1 })}>Refund $1</button>
        </div>
        <pre className="data">{last ? JSON.stringify(last, null, 2) : "—"}</pre>
        <h2>Log</h2>
        <ol className="log">
          {log.map((e, i) => (
            <li key={i} data-ok={e.ok}>
              <b>{e.at} · {e.step}</b>
              <pre>{typeof e.detail === "string" ? e.detail : JSON.stringify(e.detail, null, 2)}</pre>
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}

createRoot(document.getElementById("root")!).render(<Live />)
