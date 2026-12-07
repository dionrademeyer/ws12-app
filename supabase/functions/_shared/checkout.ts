// create-checkout: starts a PayFast sandbox or Stripe test mode checkout for a paid tier
// (Product Bible 2.3 and 9.2). Sandbox and test mode only (CLAUDE.md): PayFast needs
// PAYFAST_MODE=sandbox and Stripe needs an sk_test_ key, the same guards as the webhooks.
//
// The price is read on the server by public.checkout_product, never taken from the request.
// What we send matches what the webhooks expect (supabase/functions/README.md): for PayFast our
// reference in m_payment_id, the product code in custom_str1 and the buyer email in
// email_address; for Stripe the product code in the session metadata as product_code, in ZAR.

import {
  CodedError,
  corsHeaders,
  errorResponse,
  errorSummary,
  jsonResponse,
  parseOrigins,
  readJsonObject,
  type EnvReader,
} from './http.ts'
import { payfastSignature, readPayfastConfig } from './payfast.ts'

export const PAYFAST_SANDBOX_PROCESS_URL = 'https://sandbox.payfast.co.za/eng/process'
export const STRIPE_CHECKOUT_SESSIONS_URL = 'https://api.stripe.com/v1/checkout/sessions'

export const checkoutTiers = ['r99', 'r199', 'r349'] as const
export type CheckoutTier = (typeof checkoutTiers)[number]

export const checkoutProviders = ['payfast', 'stripe'] as const
export type CheckoutProvider = (typeof checkoutProviders)[number]

export interface PayfastCheckoutConfig {
  merchantId: string
  merchantKey: string
  passphrase: string
  notifyUrl: string
  returnUrl: string
  cancelUrl: string
}

export interface StripeCheckoutConfig {
  secretKey: string
  successUrl: string
  cancelUrl: string
}

type ConfigResult<T> = { ok: true; config: T } | { ok: false; reason: string }

export interface CheckoutConfig {
  allowedOrigins: string[]
  payfast: ConfigResult<PayfastCheckoutConfig>
  stripe: ConfigResult<StripeCheckoutConfig>
}

// Return and cancel pages are fixed on the server so the function cannot be used to redirect
// buyers anywhere else. https only, except a local dev server.
function pageUrl(value: string | undefined): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    const local = url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)
    return url.protocol === 'https:' || local ? url.toString() : null
  } catch {
    return null
  }
}

export function readCheckoutConfig(env: EnvReader): CheckoutConfig {
  const returnUrl = pageUrl(env('CHECKOUT_RETURN_URL'))
  const cancelUrl = pageUrl(env('CHECKOUT_CANCEL_URL'))
  const pages =
    returnUrl && cancelUrl
      ? ({ ok: true, returnUrl, cancelUrl } as const)
      : ({ ok: false, reason: 'CHECKOUT_RETURN_URL and CHECKOUT_CANCEL_URL must be set' } as const)

  let payfast: ConfigResult<PayfastCheckoutConfig>
  const payfastBase = readPayfastConfig(env)
  const merchantKey = env('PAYFAST_MERCHANT_KEY')
  const supabaseUrl = env('SUPABASE_URL')
  if (!payfastBase.ok) {
    payfast = payfastBase
  } else if (!merchantKey || !supabaseUrl) {
    payfast = { ok: false, reason: 'PAYFAST_MERCHANT_KEY and SUPABASE_URL are required' }
  } else if (!pages.ok) {
    payfast = pages
  } else {
    payfast = {
      ok: true,
      config: {
        merchantId: payfastBase.config.merchantId,
        merchantKey,
        passphrase: payfastBase.config.passphrase,
        notifyUrl: `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/payfast-itn`,
        returnUrl: pages.returnUrl,
        cancelUrl: pages.cancelUrl,
      },
    }
  }

  let stripe: ConfigResult<StripeCheckoutConfig>
  const secretKey = env('STRIPE_SECRET_KEY')
  if (!secretKey?.startsWith('sk_test_')) {
    stripe = { ok: false, reason: 'STRIPE_SECRET_KEY must be a test key until Didi approves live' }
  } else if (!pages.ok) {
    stripe = pages
  } else {
    stripe = {
      ok: true,
      config: { secretKey, successUrl: pages.returnUrl, cancelUrl: pages.cancelUrl },
    }
  }

  return { allowedOrigins: parseOrigins(env('ALLOWED_ORIGINS')), payfast, stripe }
}

export interface CheckoutProduct {
  productCode: string
  tier: CheckoutTier
  priceCents: number
  buyerEmail: string
}

// 9900 to "99.00", without floating point.
export function formatRand(cents: number): string {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`
}

export function checkoutItemName(tier: CheckoutTier): string {
  return `WS12 ${tier.toUpperCase()}`
}

export interface FormField {
  name: string
  value: string
}

// The PayFast payment form in the order PayFast documents, signed with the passphrase.
export function payfastCheckoutFields(
  config: PayfastCheckoutConfig,
  product: CheckoutProduct,
  reference: string,
): FormField[] {
  const pairs: [string, string][] = [
    ['merchant_id', config.merchantId],
    ['merchant_key', config.merchantKey],
    ['return_url', config.returnUrl],
    ['cancel_url', config.cancelUrl],
    ['notify_url', config.notifyUrl],
    ['email_address', product.buyerEmail],
    ['m_payment_id', reference],
    ['amount', formatRand(product.priceCents)],
    ['item_name', checkoutItemName(product.tier)],
    ['custom_str1', product.productCode],
  ]
  pairs.push(['signature', payfastSignature(pairs, config.passphrase)])
  return pairs.map(([name, value]) => ({ name, value }))
}

// The form body for POST /v1/checkout/sessions.
export function stripeCheckoutForm(
  config: StripeCheckoutConfig,
  product: CheckoutProduct,
  reference: string,
): URLSearchParams {
  return new URLSearchParams([
    ['mode', 'payment'],
    ['success_url', config.successUrl],
    ['cancel_url', config.cancelUrl],
    ['customer_email', product.buyerEmail],
    ['client_reference_id', reference],
    ['line_items[0][quantity]', '1'],
    ['line_items[0][price_data][currency]', 'zar'],
    ['line_items[0][price_data][unit_amount]', String(product.priceCents)],
    ['line_items[0][price_data][product_data][name]', checkoutItemName(product.tier)],
    ['metadata[product_code]', product.productCode],
    ['metadata[reference]', reference],
    ['payment_intent_data[metadata][product_code]', product.productCode],
  ])
}

export interface StripeSession {
  id: string
  url: string
  livemode: boolean
}

export interface CreateCheckoutDeps {
  config: CheckoutConfig
  // Calls public.checkout_product with the caller's session. Throws a CodedError
  // (not_signed_in, invalid_input, email_not_verified, consent_required or not_found).
  checkoutProduct(authorization: string, tier: CheckoutTier): Promise<CheckoutProduct>
  // Creates the Stripe Checkout Session with the test key. The reference is the idempotency key.
  createStripeSession(
    secretKey: string,
    form: URLSearchParams,
    reference: string,
  ): Promise<StripeSession>
  newReference(): string
}

function isOneOf<T extends string>(values: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (values as readonly string[]).includes(value)
}

// Anything unexpected (a database outage, a Stripe network failure) is logged and answered with
// server_error, still with the CORS headers so the browser lets the app read the code.
export function createCheckoutHandler(deps: CreateCheckoutDeps) {
  return async (request: Request): Promise<Response> => {
    const cors = corsHeaders(request, deps.config.allowedOrigins)
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
    try {
      return await startCheckout(deps, request, cors)
    } catch (error) {
      console.error('create-checkout failed', errorSummary(error))
      return jsonResponse(500, { error: 'server_error' }, cors)
    }
  }
}

async function startCheckout(
  deps: CreateCheckoutDeps,
  request: Request,
  cors: Record<string, string>,
): Promise<Response> {
  if (request.method !== 'POST') return errorResponse('invalid_input', {}, cors)

  const authorization = request.headers.get('Authorization') ?? ''
  if (!authorization.startsWith('Bearer ')) return errorResponse('not_signed_in', {}, cors)

  const body = await readJsonObject(request)
  const tier = body?.tier
  const provider = body?.provider
  if (!isOneOf(checkoutTiers, tier) || !isOneOf(checkoutProviders, provider)) {
    return errorResponse('invalid_input', {}, cors)
  }

  const start = provider === 'payfast' ? payfastStart(deps) : stripeStart(deps)
  if (!start) return jsonResponse(503, { error: 'not_configured' }, cors)

  let product: CheckoutProduct
  try {
    product = await deps.checkoutProduct(authorization, tier)
  } catch (error) {
    if (error instanceof CodedError) return errorResponse(error.code, {}, cors)
    throw error
  }

  const reference = deps.newReference()
  const result = await start(product, reference)
  return jsonResponse(result.status, { provider, reference, ...result.body }, cors)
}

type CheckoutStart = (
  product: CheckoutProduct,
  reference: string,
) => Promise<{ status: number; body: Record<string, unknown> }>

function payfastStart(deps: CreateCheckoutDeps): CheckoutStart | null {
  const payfast = deps.config.payfast
  if (!payfast.ok) return null
  return async (product, reference) => ({
    status: 200,
    body: {
      action: PAYFAST_SANDBOX_PROCESS_URL,
      method: 'POST',
      fields: payfastCheckoutFields(payfast.config, product, reference),
    },
  })
}

function stripeStart(deps: CreateCheckoutDeps): CheckoutStart | null {
  const stripe = deps.config.stripe
  if (!stripe.ok) return null
  return async (product, reference) => {
    const session = await deps.createStripeSession(
      stripe.config.secretKey,
      stripeCheckoutForm(stripe.config, product, reference),
      reference,
    )
    if (session.livemode !== false) return { status: 503, body: { error: 'live_mode_refused' } }
    return { status: 200, body: { url: session.url } }
  }
}
