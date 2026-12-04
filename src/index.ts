import { ModuleProvider, Modules } from "@medusajs/framework/utils"
import { AuthorizeNetProviderService } from "./service"

export { AuthorizeNetProviderService } from "./service"
export { AuthorizeNetClient, AuthorizeNetError, SOLUTION_IDS } from "./client"
export { verifyWebhookSignature } from "./webhook"
export {
  createApplePayValidationRoute,
  validateApplePayMerchant,
  ApplePayValidationError,
  type ApplePayMerchantConfig,
} from "./apple-pay"
export * from "./types"

export default ModuleProvider(Modules.PAYMENT, {
  services: [AuthorizeNetProviderService],
})
