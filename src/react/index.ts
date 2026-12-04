export { EasyPaymentProvider, useEasyPayment, type EasyPaymentConfig, type Appearance } from "./provider"
export { EasyCheckout, type EasyCheckoutProps, type EasyPaymentResult, type PaymentMethod } from "./checkout"
export { CardForm, type CardFormProps, type CardFormHandle, type CardFormState, type CardFormLabels } from "./card-form"
export { BankForm, type BankFormProps, type BankFormHandle, type BankFormState, type BankAccountType } from "./bank-form"
export {
  GooglePayButton,
  ApplePayButton,
  type GooglePayButtonProps,
  type ApplePayButtonProps,
  type WalletButtonProps,
} from "./wallet-buttons"
export { PayButton, type PayButtonProps } from "./pay-button"
export { EasyPaymentError, loadAccept, tokenize, type OpaqueData, type EasyPaymentEnvironment } from "./accept"
export type { GooglePayConfig, ApplePayConfig } from "./wallets"
export { detectBrand, luhn, type CardBrand } from "./card-utils"
export { isValidRouting } from "./bank-utils"

import type { EasyPaymentResult } from "./checkout"

/**
 * Builds the `data` for `sdk.store.payment.initiatePaymentSession(cart, { provider_id, data })`.
 * Billing address and email are optional but improve AVS and fraud screening.
 */
export const toPaymentSessionData = (
  result: EasyPaymentResult,
  extras?: { email?: string | null; billing_address?: Record<string, unknown> | null }
) => ({
  payment_method: result.payment_method,
  opaque_data: result.opaque_data,
  ...(extras?.email ? { email: extras.email } : {}),
  ...(extras?.billing_address ? { billing_address: extras.billing_address } : {}),
})
