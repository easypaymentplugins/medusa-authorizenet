<p align="center">
  <img src="./.github/banner.svg" alt="EasyPayment: Authorize.net for Medusa. Cards, eCheck (ACH), Google Pay and Apple Pay." width="100%" />
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@easypayment/medusa-authorizenet"><img alt="npm" src="https://img.shields.io/npm/v/@easypayment/medusa-authorizenet?style=flat-square&color=5b52f0&label=npm"></a>
  <img alt="Medusa v2" src="https://img.shields.io/badge/Medusa-v2-111827?style=flat-square">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square">
  <img alt="License" src="https://img.shields.io/badge/license-MIT-0f8a5f?style=flat-square">
</p>

<p align="center">
  <b>One payment provider. Four ways to pay. A checkout your customers will trust.</b><br/>
  <sub>Server provider for Medusa v2 &nbsp;·&nbsp; Drop-in React checkout &nbsp;·&nbsp; Webhooks &nbsp;·&nbsp; Refunds &amp; voids</sub>
</p>

<br/>

<table>
<tr>
<td width="25%" valign="top">

**💳 Cards**

Visa, Mastercard, Amex, Discover, Diners Club and JCB through Accept.js. Card numbers never reach your server.

</td>
<td width="25%" valign="top">

**🏦 eCheck (ACH)**

Bank payments from US checking and savings accounts, with routing-number validation and a built-in debit authorization.

</td>
<td width="25%" valign="top">

<img src="./.github/google-pay.svg" alt="" height="18" align="absmiddle" /> **Google Pay**

The official Google Pay button, shown only on devices that can use it.

</td>
<td width="25%" valign="top">

<img src="./.github/apple-pay.svg" alt="" height="18" align="absmiddle" /> **Apple Pay**

Native Apple Pay sheet in Safari, with a ready-made merchant validation route.

</td>
</tr>
</table>

---

## Contents

- [Why EasyPayment](#why-easypayment)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Storefront checkout](#storefront-checkout)
- [Theming](#theming)
- [Payment methods setup](#payment-methods-setup)
- [Webhooks](#webhooks)
- [How a payment flows](#how-a-payment-flows)
- [Refunds, voids and captures](#refunds-voids-and-captures)
- [Testing in sandbox](#testing-in-sandbox)
- [Security](#security)
- [Troubleshooting](#troubleshooting)
- [API reference](#api-reference)

---

## Why EasyPayment

|                         |                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------- |
| **Complete**            | Cards, ACH, Google Pay and Apple Pay in one provider, with one session shape and one webhook endpoint.     |
| **Correct money flows** | Real authorize-and-capture, automatic void before settlement, partial refunds after settlement, and no double charges when a request is retried. |
| **Beautiful by default**| A checkout UI with live card-brand detection, smart formatting, auto-advance, inline errors, dark mode and an ACH check diagram. |
| **Accessible**          | Labelled fields, `aria-invalid` errors that screen readers announce, keyboard-navigable tabs, high-contrast mode and reduced motion. |
| **Secure**              | Browser-side tokenization (PCI SAQ A-EP), webhooks signed with HMAC-SHA512 and re-checked against the API, and a server-side allow-list for token types. |
| **Lightweight**         | No Authorize.net SDK. It talks to the JSON API over `fetch`. The React kit has no dependencies beyond React. |

---

## Quick start

### 1 · Install

```bash
npm install @easypayment/medusa-authorizenet
```

### 2 · Register the provider in `medusa-config.ts`

```ts
import { defineConfig } from "@medusajs/framework/utils"

export default defineConfig({
  // ...
  modules: [
    {
      resolve: "@medusajs/medusa/payment",
      options: {
        providers: [
          {
            resolve: "@easypayment/medusa-authorizenet",
            id: "authorizenet",
            options: {
              api_login_id: process.env.AUTHORIZENET_API_LOGIN_ID,
              transaction_key: process.env.AUTHORIZENET_TRANSACTION_KEY,
              signature_key: process.env.AUTHORIZENET_SIGNATURE_KEY,
              environment: process.env.AUTHORIZENET_ENVIRONMENT, // "sandbox" | "production"
              payment_methods: {
                card: true,
                echeck: true,
                google_pay: true,
                apple_pay: true,
              },
            },
          },
        ],
      },
    },
  ],
})
```

Then enable **`pp_easypayment_authorizenet`** on your regions in Medusa Admin → **Settings → Regions**.

### 3 · Drop the checkout into your storefront

```tsx
"use client"
import { EasyPaymentProvider, EasyCheckout, toPaymentSessionData } from "@easypayment/medusa-authorizenet/react"
import "@easypayment/medusa-authorizenet/react/styles.css"

export function Payment({ cart }) {
  return (
    <EasyPaymentProvider
      apiLoginId={process.env.NEXT_PUBLIC_AUTHORIZENET_API_LOGIN_ID!}
      clientKey={process.env.NEXT_PUBLIC_AUTHORIZENET_CLIENT_KEY!}
      environment="sandbox"
    >
      <EasyCheckout
        amount={cart.total}
        currencyCode={cart.currency_code}
        methods={["card", "echeck"]}
        onPay={async (result) => {
          await sdk.store.payment.initiatePaymentSession(cart, {
            provider_id: "pp_easypayment_authorizenet",
            data: toPaymentSessionData(result, { email: cart.email, billing_address: cart.billing_address }),
          })
          const res = await sdk.store.cart.complete(cart.id)
          if (res.type !== "order") throw new Error(res.error?.message ?? "Payment failed")
          router.push(`/order/${res.order.id}/confirmed`)
        }}
      />
    </EasyPaymentProvider>
  )
}
```

That's a complete integration. The rest of this README covers each option.

---

## Configuration

### Environment variables

```bash
# Server (Medusa)
AUTHORIZENET_API_LOGIN_ID=
AUTHORIZENET_TRANSACTION_KEY=
AUTHORIZENET_SIGNATURE_KEY=
AUTHORIZENET_ENVIRONMENT=sandbox

# Storefront (public, safe in the browser)
NEXT_PUBLIC_AUTHORIZENET_API_LOGIN_ID=
NEXT_PUBLIC_AUTHORIZENET_CLIENT_KEY=
```

> [!TIP]
> All credentials live in the Authorize.net Merchant Interface under **Account → Settings → Security Settings → General Security Settings → API Credentials & Keys**. The **Public Client Key** is on the *Manage Public Client Key* page in the same section.

### Provider options

| Option             | Type                    | Default     | Description |
| ------------------ | ----------------------- | ----------- | ----------- |
| `api_login_id`     | `string`                | required    | API Login ID |
| `transaction_key`  | `string`                | required    | Transaction Key |
| `environment`      | `"sandbox" \| "production"` | `"sandbox"` | Which Authorize.net environment to use |
| `capture`          | `boolean`               | `false`     | `true` charges immediately (`authCaptureTransaction`). `false` only authorizes, and you capture from Medusa Admin when you fulfil the order |
| `signature_key`    | `string`                | none        | Required for webhooks. Unsigned notifications are ignored |
| `currencies`       | `string[]`              | `["usd"]`   | Currencies accepted for cards and wallets |
| `payment_methods`  | `object`                | card only   | See below |
| `solution_id`      | `string`                | EasyPayment's ID | Authorize.net partner Solution ID. Set automatically per environment; override only if Authorize.net issued you your own |

#### `payment_methods`

```ts
payment_methods: {
  card: true,                       // default true
  echeck: {                         // or just `true`
    capture: true,                  // ACH is normally charged right away (default true)
    currencies: ["usd"],            // ACH is a US network (default ["usd"])
  },
  google_pay: true,
  apple_pay: true,
}
```

A method that is not enabled is rejected at session creation, before it ever reaches Authorize.net.

---

## Storefront checkout

The React kit lives at **`@easypayment/medusa-authorizenet/react`** and needs React 18 or later. It works with Next.js App Router, since the bundle is already marked `"use client"`, and with Vite and Remix.

### `<EasyCheckout />`, the drop-in

<table>
<tr><td>

- Express wallet row (**Apple Pay** and **Google Pay**). It appears only when the shopper's device supports a wallet.
- **Card / Bank account** tabs with keyboard arrow navigation
- Card form with **live brand detection**, 4-4-4-4 / 4-6-5 formatting, Luhn check, expiry and CVC validation, and **auto-advance** between fields
- Bank form with **ABA routing checksum**, confirm-account field, account-type switch, a **"Where do I find these?"** check diagram, and NACHA debit authorization text
- Pay button with **loading → success** states, plus a trust footer
- Sandbox shortcuts: **"Use test card"** and **"Use test account"**, shown only in sandbox

</td></tr>
</table>

| Prop           | Type | Description |
| -------------- | ---- | ----------- |
| `amount`       | `number` | Total in major units (`49.99`) |
| `currencyCode` | `string` | `"usd"`. eCheck is hidden automatically for other currencies |
| `countryCode`  | `string` | Merchant country for wallets. Default `"US"` |
| `methods`      | `("card" \| "echeck" \| "google_pay" \| "apple_pay")[]` | Order matters. Default: configured wallets plus card |
| `onPay`        | `(result) => Promise<void>` | Create the Medusa session and complete the cart. **Throw to show an error**; the shopper can retry |
| `onSuccess` / `onError` | callbacks | Run after a payment succeeds or fails |
| `merchantName` | `string` | Used in the ACH authorization text |
| `buttonLabel`  | `ReactNode` | Default `Pay $49.99` |
| `card`         | `CardFormProps` | e.g. `{ showCardholderName: true }` |
| `bank`         | `BankFormProps` | e.g. `{ accountTypes: ["checking", "savings", "businessChecking"] }` |
| `footer`       | `ReactNode \| null` | Replace or hide the trust line |

### Build your own layout

Every piece is exported on its own, so you can compose a checkout that matches your design system exactly:

```tsx
import { CardForm, BankForm, GooglePayButton, ApplePayButton, PayButton, type CardFormHandle } from "@easypayment/medusa-authorizenet/react"

const card = useRef<CardFormHandle>(null)

<CardForm ref={card} showCardholderName onChange={(s) => setReady(s.complete)} />
<PayButton state={busy ? "loading" : "idle"} onClick={async () => {
  const opaque_data = await card.current!.tokenize() // throws EasyPaymentError on invalid input
  await pay({ payment_method: "card", opaque_data })
}}>Place order</PayButton>
```

| Component | Handle / key props |
| --- | --- |
| `CardForm` | `tokenize()`, `focus()`, `clear()` · `showCardholderName`, `showPostalCode`, `labels`, `onChange` |
| `BankForm` | `tokenize()`, `focus()`, `clear()` · `accountTypes`, `confirmAccountNumber`, `mandate`, `merchantName` |
| `GooglePayButton` | `amount`, `currencyCode`, `onToken`, `buttonType`, `buttonColor` |
| `ApplePayButton` | `amount`, `currencyCode`, `onToken`, `buttonType`, `buttonStyle` |
| `PayButton` | `state: "idle" \| "loading" \| "success"` |

### What gets sent to Medusa

Every method produces the same small object, which becomes the payment session's `data`:

```jsonc
{
  "payment_method": "card",          // "card" | "echeck" | "google_pay" | "apple_pay"
  "opaque_data": {                   // one-time token, valid for 15 minutes
    "dataDescriptor": "COMMON.ACCEPT.INAPP.PAYMENT",
    "dataValue": "eyJjb2RlIjoiNTBfMl8wNjAw..."
  },
  "email": "alex@example.com",       // optional, improves fraud screening
  "billing_address": { ... }         // optional, Medusa address shape, used for AVS
}
```

The server re-derives `dataDescriptor` from `payment_method`, so a tampered descriptor has no effect.

---

## Theming

Pick a theme and accent color, or override any of the design tokens:

```tsx
<EasyPaymentProvider
  appearance={{
    theme: "auto", // "light" | "dark" | "auto" (follows the OS)
    variables: { accent: "#0f766e", radius: "14px", fontFamily: "Inter, sans-serif" },
  }}
  {...keys}
>
```

Or from plain CSS:

```css
.ep-root {
  --ep-accent: #0f766e;
  --ep-radius: 14px;
  --ep-field-height: 52px;
}
```

<details>
<summary><b>All design tokens</b></summary>

| Variable | `appearance.variables` key | Light default |
| --- | --- | --- |
| `--ep-accent` | `accent` | `#4f46e5` |
| `--ep-accent-contrast` | `accentContrast` | `#ffffff` |
| `--ep-bg` | `background` | `#ffffff` |
| `--ep-surface` | `surface` | `#f6f7f9` |
| `--ep-text` | `text` | `#0f172a` |
| `--ep-text-muted` | `textMuted` | `#5b6474` |
| `--ep-border` | `border` | `#d8dce3` |
| `--ep-danger` | `danger` | `#d92d20` |
| `--ep-success` | `success` | `#0f8a5f` |
| `--ep-radius` | `radius` | `10px` |
| `--ep-font` | `fontFamily` | system UI stack |
| `--ep-font-size` | `fontSize` | `15px` |
| `--ep-field-height` | `fieldHeight` | `48px` |

Dark mode has its own tuned defaults. Every class is prefixed `ep-` so it never clashes with your styles.

</details>

**Built-in UX details:**
- Inputs are 16px so iOS doesn't zoom in.
- Number fields use `inputMode="numeric"` and `autocomplete="cc-*"`, so password managers can fill them.
- The cursor keeps its place when you edit the middle of a formatted number.
- Backspace in an empty field jumps back to the previous one.
- Errors appear on blur, not while typing.
- Layouts adapt to the width of their container, not the viewport.

---

## Payment methods setup

<details open>
<summary><b>💳 Cards</b></summary>

Enabled by default. Create a **Public Client Key** in the Merchant Interface and pass it to `<EasyPaymentProvider clientKey>`. Accept.js only runs on **HTTPS** pages, **including on `localhost`**. For local development use `next dev --experimental-https`, Vite's `@vitejs/plugin-basic-ssl`, or any locally trusted certificate (e.g. `mkcert`).

</details>

<details>
<summary><b>🏦 eCheck (ACH)</b></summary>

1. Ask Authorize.net to enable **eCheck.Net** on your merchant account.
2. Set `payment_methods.echeck: true` on the provider.
3. Add `"echeck"` to `<EasyCheckout methods>`.

ACH payments take **3–5 business days to settle**, and banks can return them afterwards. Consider holding fulfilment of high-value orders until settlement. The `merchantName` prop fills in the NACHA debit authorization text. Pass `bank={{ mandate: <YourText/> }}` to use your own wording.

</details>

<details>
<summary><img src="./.github/google-pay.svg" alt="" height="16" align="absmiddle" /> <b>Google Pay</b></summary>

1. In the Merchant Interface, open **Account → Digital Payment Solutions → Google Pay** and enable it.
2. Copy your **Payment Gateway ID**, shown under **Account → Settings → Merchant Profile**.
3. For production, register in the [Google Pay & Wallet Console](https://pay.google.com/business/console) and get a **Merchant ID**.

```tsx
<EasyPaymentProvider
  googlePay={{
    gatewayMerchantId: process.env.NEXT_PUBLIC_AUTHORIZENET_GATEWAY_ID!,
    merchantId: process.env.NEXT_PUBLIC_GOOGLE_MERCHANT_ID, // required in production
    merchantName: "Your Store",
  }}
  {...keys}
>
```

</details>

<details>
<summary><img src="./.github/apple-pay.svg" alt="" height="16" align="absmiddle" /> <b>Apple Pay</b></summary>

Apple Pay on the web needs four things:

1. **Authorize.net:** under **Account → Digital Payment Solutions → Apple Pay**, enable it and add your Apple Merchant ID. Authorize.net holds the *Payment Processing* certificate.
2. **Apple Developer:** create a **Merchant Identity Certificate** for the same Merchant ID and export its certificate and private key as PEM.
3. **Domain verification:** serve Apple's `apple-developer-merchantid-domain-association` file from your **storefront** at `/.well-known/apple-developer-merchantid-domain-association`. In Next.js, put it in `public/.well-known/`.
4. **Merchant validation route:** add this file to your **Medusa** app:

```ts
// src/api/store/easypayment/apple-pay/route.ts
import { createApplePayValidationRoute } from "@easypayment/medusa-authorizenet"

export const POST = createApplePayValidationRoute({
  merchantId: process.env.APPLE_PAY_MERCHANT_ID!,              // merchant.com.yourstore
  merchantIdentityCert: process.env.APPLE_PAY_IDENTITY_CERT!,  // PEM, "\n" escapes are fine
  merchantIdentityKey: process.env.APPLE_PAY_IDENTITY_KEY!,
  displayName: "Your Store",
  domain: "shop.example.com",
})
```

Then point the storefront at it:

```tsx
<EasyPaymentProvider
  applePay={{
    validateMerchantUrl: `${MEDUSA_BACKEND_URL}/store/easypayment/apple-pay`,
    merchantName: "Your Store",
    headers: { "x-publishable-api-key": process.env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY! },
  }}
  {...keys}
>
```

The route only ever contacts `*.apple.com` over HTTPS. The button appears only in Safari on devices with Apple Pay set up.

</details>

---

## Webhooks

Webhooks keep Medusa in sync when something happens outside your store, such as a fraud review being approved or a capture made in the Merchant Interface.

1. In the Merchant Interface, open **Account → Webhooks → Add Endpoint**.
2. Set the URL to `https://<your-medusa-backend>/hooks/payment/easypayment_authorizenet`.
3. Subscribe to these events:

| Event | Medusa action |
| --- | --- |
| `net.authorize.payment.authorization.created` | authorized |
| `net.authorize.payment.authcapture.created` | captured |
| `net.authorize.payment.capture.created` | captured |
| `net.authorize.payment.priorAuthCapture.created` | captured |
| `net.authorize.payment.fraud.held` | pending |
| `net.authorize.payment.fraud.approved` | authorized |
| `net.authorize.payment.fraud.declined` | failed |
| `net.authorize.payment.void.created` | canceled |

4. Copy the **Signature Key** into the `signature_key` option.

Each notification goes through two checks. Its `X-ANET-Signature` HMAC-SHA512 must match. Then the transaction is fetched fresh from the API to find its Medusa session. The webhook body alone is never trusted.

---

## How a payment flows

```mermaid
sequenceDiagram
    autonumber
    participant S as Shopper
    participant SF as Storefront (EasyCheckout)
    participant AN as Authorize.net
    participant M as Medusa (EasyPayment provider)

    S->>SF: Enters card / bank details or taps a wallet
    SF->>AN: Tokenize (Accept.js, Google Pay or Apple Pay)
    AN-->>SF: One-time token (opaque_data)
    SF->>M: initiatePaymentSession({ payment_method, opaque_data })
    SF->>M: cart.complete()
    M->>AN: createTransaction (authOnly / authCapture)
    AN-->>M: transId · approved / held / declined
    M-->>SF: Order ✓, or a clear error the shopper can act on
    AN-)M: Webhook (signed) → status kept in sync
```

---

## Refunds, voids and captures

Refunds work from Medusa Admin like any other provider. The provider picks the right Authorize.net operation for you:

| Payment state at Authorize.net | Full refund | Partial refund |
| --- | --- | --- |
| Authorized, not captured | use **Cancel** → void | n/a |
| Captured, **not yet settled** (cards ≈ 24h, ACH 3–5 days) | **void** automatically | blocked, with a clear message to retry after settlement |
| **Settled**, card or wallet | `refundTransaction` | `refundTransaction` |
| **Settled**, eCheck | blocked: refund in the Merchant Interface | same |

Captures use `priorAuthCaptureTransaction` for the authorized amount. A transaction held for fraud review stays *pending* until a webhook settles it.

---

## Testing in sandbox

Create a free sandbox account at [developer.authorize.net](https://developer.authorize.net/hello_world/sandbox.html). In sandbox mode the UI shows **Use test card** and **Use test account** shortcuts.

| Method | Test data |
| --- | --- |
| Visa | `4111 1111 1111 1111` · any future date · any CVC |
| Mastercard | `5424 0000 0000 0015` |
| Amex | `3700 000000 00002` · 4-digit CVC |
| Discover | `6011 0000 0000 0012` |
| **Force a decline** | any test card with ZIP **`46282`** |
| eCheck | routing `111000025` · account `1234567890` · any name |
| eCheck **held for review** | routing `125000024` · account `1234567890` |
| Google Pay | Chrome with a card saved in your Google account. `TEST` environment tokens work with the sandbox |
| Apple Pay | Safari with an [Apple Pay sandbox tester](https://developer.apple.com/apple-pay/sandbox-testing/) account |

---

## Security

- **Card and bank numbers never touch your servers.** They are tokenized in the browser by Accept.js, which keeps you at PCI DSS **SAQ A-EP**.
- Tokens are **single-use** and are deleted from the session as soon as they are used.
- Session data is **allow-listed**. Unknown fields sent from the browser are dropped.
- The **descriptor allow-list** is enforced on the server, per payment method.
- **Webhooks** must pass an HMAC-SHA512 signature check, compared in constant time, and are then confirmed against the API.
- The **Apple Pay** route only opens a mutual-TLS connection to `*.apple.com` over HTTPS.
- Authorization is **idempotent**: a retried request never charges twice.

---

## Troubleshooting

<details>
<summary><b><code>E00007</code>: User authentication failed</b></summary>

The API Login ID or Transaction Key is wrong, or belongs to the other environment. Sandbox and production credentials are separate.
</details>

<details>
<summary><b><code>E_WC_21</code> in the browser console</b></summary>

The Public Client Key or API Login ID passed to `<EasyPaymentProvider>` is invalid, or comes from the other environment.
</details>

<details>
<summary><b><code>E_WC_02</code>: HTTPS connection required</b></summary>

Accept.js refuses to tokenize on plain-HTTP pages, **even `http://localhost`**. Serve your storefront over HTTPS in development too (`next dev --experimental-https`, or a certificate from `mkcert`).
</details>

<details>
<summary><b>Error <code>153</code>: There was an error processing the payment data</b></summary>

The token couldn't be decrypted. For **Apple Pay**, check that the Payment Processing certificate is uploaded in Authorize.net for the same Merchant ID. For **Google Pay**, check `gatewayMerchantId`. For **eCheck**, the provider already handles the descriptor variation some accounts return.
</details>

<details>
<summary><b>"This payment has not settled yet"</b></summary>

Authorize.net can't partially refund an unsettled transaction. Wait for settlement (cards ≈ 24h) and try again, or refund the full amount, which voids it.
</details>

<details>
<summary><b>Google Pay or Apple Pay button doesn't appear</b></summary>

Both buttons appear only when the device can pay with that wallet. Apple Pay needs Safari, a card in Wallet and a verified domain. Google Pay needs a supported browser and a saved card. Also check that the wallet is enabled in `payment_methods` and configured on `<EasyPaymentProvider>`.
</details>

---

## API reference

<details>
<summary><b>Server exports</b> · <code>@easypayment/medusa-authorizenet</code></summary>

| Export | Description |
| --- | --- |
| `default` | Medusa module provider (`ModuleProvider(Modules.PAYMENT)`) |
| `AuthorizeNetProviderService` | The provider class, identifier `easypayment` |
| `createApplePayValidationRoute(config)` | Medusa route handler for Apple Pay merchant validation |
| `validateApplePayMerchant(config, url)` | The lower-level function, for custom routes |
| `AuthorizeNetClient` | Minimal typed JSON API client |
| `verifyWebhookSignature(raw, header, key)` | HMAC-SHA512 verification |
| `DESCRIPTORS` | `dataDescriptor` for each payment method |

</details>

<details>
<summary><b>Storefront exports</b> · <code>@easypayment/medusa-authorizenet/react</code></summary>

| Export | Description |
| --- | --- |
| `EasyPaymentProvider` | Keys, environment, wallets and appearance |
| `EasyCheckout` | Drop-in checkout |
| `CardForm`, `BankForm` | Forms with imperative `tokenize()` |
| `GooglePayButton`, `ApplePayButton` | Wallet buttons |
| `PayButton` | Submit button with loading and success states |
| `toPaymentSessionData(result, extras)` | Builds Medusa session `data` |
| `EasyPaymentError` | `{ message, code, field? }` |
| `useEasyPayment()` | Read provider context |

</details>

---

## Local development

```bash
npm install
npm test          # provider unit tests against a mocked Authorize.net API
npm run build     # server (CJS) + React kit (ESM, CJS, d.ts, CSS)
npm run demo      # builds the interactive demo into examples/demo/dist
```

### Against your own sandbox

Put your sandbox credentials in `.env` (`AUTHORIZENET_API_LOGIN_ID`, `AUTHORIZENET_TRANSACTION_KEY`, `AUTHORIZENET_SIGNATURE_KEY`, optional `AUTHORIZENET_GATEWAY_ID`). Both tools refuse to run against production.

```bash
npm run test:live   # 14 real API flows: authorize, capture, void, decline, token reuse, webhooks
npm run sandbox     # the real checkout UI wired to the provider, at https://localhost:5179
```

Accept.js requires HTTPS, so `npm run sandbox` serves over TLS when `.certs/localhost.pem` and `.certs/localhost-key.pem` exist (create them with `mkcert localhost`).

## License

MIT © EasyPayment
