// Prints what the sandbox account supports. Reads credentials from .env (node --env-file=.env).
const url = "https://apitest.authorize.net/xml/v1/request.api"
const res = await fetch(url, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    getMerchantDetailsRequest: {
      merchantAuthentication: { name: process.env.AUTHORIZENET_API_LOGIN_ID, transactionKey: process.env.AUTHORIZENET_TRANSACTION_KEY },
    },
  }),
})
const j = JSON.parse((await res.text()).replace(/^﻿/, ""))
console.log("result:", j.messages?.resultCode, j.messages?.message?.[0]?.text)
console.log("merchant:", j.merchantName, "| gatewayId:", j.gatewayId, "| testMode:", j.isTestMode)
console.log("processors:", JSON.stringify(j.processors))
console.log("currencies:", JSON.stringify(j.currencies))
console.log("paymentMethods:", JSON.stringify(j.paymentMethods))
console.log("marketTypes:", JSON.stringify(j.marketTypes), "| productCodes:", JSON.stringify(j.productCodes))
console.log("publicClientKey present:", !!j.publicClientKey)
