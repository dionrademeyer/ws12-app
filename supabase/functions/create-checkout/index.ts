import {
  createCheckoutHandler,
  readCheckoutConfig,
  STRIPE_CHECKOUT_SESSIONS_URL,
  type CheckoutTier,
} from '../_shared/checkout.ts'
import { userClient } from '../_shared/clients.ts'
import { codedOrThrow } from '../_shared/http.ts'

const config = readCheckoutConfig((name) => Deno.env.get(name))
if (!config.payfast.ok) console.error(`create-checkout refuses PayFast: ${config.payfast.reason}`)
if (!config.stripe.ok) console.error(`create-checkout refuses Stripe: ${config.stripe.reason}`)

interface ProductRow {
  product_code: string
  tier: CheckoutTier
  price_cents: number
  buyer_email: string
}

const handler = createCheckoutHandler({
  config,
  async checkoutProduct(authorization, tier) {
    const { data, error } = await userClient(authorization)
      .rpc('checkout_product', { p_tier: tier })
      .single<ProductRow>()
    codedOrThrow(error)
    if (!data) throw new Error('checkout_product returned no row')
    return {
      productCode: data.product_code,
      tier: data.tier,
      priceCents: data.price_cents,
      buyerEmail: data.buyer_email,
    }
  },
  async createStripeSession(secretKey, form, reference) {
    const response = await fetch(STRIPE_CHECKOUT_SESSIONS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secretKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': reference,
      },
      body: form,
    })
    const session = (await response.json()) as { id?: string; url?: string; livemode?: boolean }
    if (!response.ok || !session.id || !session.url || typeof session.livemode !== 'boolean') {
      throw new Error(`Stripe refused the checkout session (${response.status})`)
    }
    return { id: session.id, url: session.url, livemode: session.livemode }
  },
  newReference: () => crypto.randomUUID(),
})

Deno.serve(handler)
