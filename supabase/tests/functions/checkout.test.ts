// @vitest-environment node
// create-checkout against the PGlite database, with the Supabase client replaced by direct calls
// as the caller and the Stripe API replaced by a recorder. The products below are test fixtures,
// not real prices.
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  createCheckoutHandler,
  PAYFAST_SANDBOX_PROCESS_URL,
  readCheckoutConfig,
  type CheckoutConfig,
  type CheckoutProduct,
  type CreateCheckoutDeps,
  type FormField,
  type StripeSession,
} from '../../functions/_shared/checkout.ts'
import { codedOrThrow } from '../../functions/_shared/http.ts'
import {
  createPayfastItnHandler,
  forwardedClientIp,
  payfastSignature,
  phpUrlEncode,
} from '../../functions/_shared/payfast.ts'
import { isRecordPaymentResult, recordPaymentArgs } from '../../functions/_shared/payments.ts'
import {
  asAnon,
  asService,
  asUser,
  createAdultLearner,
  createMinorLearner,
  createParent,
  createTestDatabase,
} from '../harness.ts'

let db: PGlite

beforeAll(async () => {
  db = await createTestDatabase({ seed: true })
  await db.exec(`
    insert into public.products (code, tier, price_cents, active) values
      ('fixture-r99', 'r99', 9900, true),
      ('fixture-r99-old', 'r99', 5000, false),
      ('fixture-r349', 'r349', 34900, true);
  `)
})

afterAll(async () => {
  await db.close()
})

const passphrase = 'sandbox passphrase'
const sandboxEnv: Record<string, string> = {
  SUPABASE_URL: 'https://project.supabase.test/',
  ALLOWED_ORIGINS: 'https://app.winstrat12.co.za',
  CHECKOUT_RETURN_URL: 'https://app.winstrat12.co.za/app/library?checkout=done',
  CHECKOUT_CANCEL_URL: 'https://app.winstrat12.co.za/app/library?checkout=cancelled',
  PAYFAST_MODE: 'sandbox',
  PAYFAST_MERCHANT_ID: '10000100',
  PAYFAST_MERCHANT_KEY: '46f0cd694581a',
  PAYFAST_PASSPHRASE: passphrase,
  STRIPE_SECRET_KEY: 'sk_test_checkout',
}

function configWith(overrides: Record<string, string | undefined> = {}): CheckoutConfig {
  const env: Record<string, string | undefined> = { ...sandboxEnv, ...overrides }
  return readCheckoutConfig((name) => env[name])
}

const bearer = (userId: string) => `Bearer ${userId}`

async function checkoutProduct(authorization: string, tier: string): Promise<CheckoutProduct> {
  try {
    const result = await asUser(db, authorization.slice('Bearer '.length), (tx) =>
      tx.query<{ product_code: string; tier: string; price_cents: number; buyer_email: string }>(
        'select * from public.checkout_product($1)',
        [tier],
      ),
    )
    const row = result.rows[0]!
    return {
      productCode: row.product_code,
      tier: row.tier as CheckoutProduct['tier'],
      priceCents: row.price_cents,
      buyerEmail: row.buyer_email,
    }
  } catch (error) {
    codedOrThrow({ message: (error as Error).message })
    throw error
  }
}

function setup(
  options: { config?: CheckoutConfig; session?: Partial<StripeSession>; reference?: string } = {},
) {
  const product = vi.fn(checkoutProduct)
  const stripe = vi.fn<CreateCheckoutDeps['createStripeSession']>(async () => ({
    id: 'cs_test_1',
    url: 'https://checkout.stripe.com/c/pay/cs_test_1',
    livemode: false,
    ...options.session,
  }))
  const deps: CreateCheckoutDeps = {
    config: options.config ?? configWith(),
    checkoutProduct: product,
    createStripeSession: stripe,
    newReference: () => options.reference ?? 'ref-0001',
  }
  return { handle: createCheckoutHandler(deps), product, stripe }
}

function checkoutRequest(body: unknown, authorization?: string, origin?: string): Request {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (authorization) headers.Authorization = authorization
  if (origin) headers.Origin = origin
  return new Request('https://functions.test/create-checkout', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
}

interface PayfastBody {
  provider: string
  reference: string
  action: string
  method: string
  fields: FormField[]
}

describe('create-checkout configuration', () => {
  it('accepts a PayFast sandbox and a Stripe test key with fixed return pages', () => {
    const config = configWith()
    expect(config.payfast).toEqual({
      ok: true,
      config: {
        merchantId: '10000100',
        merchantKey: '46f0cd694581a',
        passphrase,
        notifyUrl: 'https://project.supabase.test/functions/v1/payfast-itn',
        returnUrl: sandboxEnv.CHECKOUT_RETURN_URL,
        cancelUrl: sandboxEnv.CHECKOUT_CANCEL_URL,
      },
    })
    expect(config.stripe.ok).toBe(true)
    expect(config.allowedOrigins).toEqual(['https://app.winstrat12.co.za'])
  })

  it('refuses PayFast unless PAYFAST_MODE is sandbox and every PayFast value is set', () => {
    expect(configWith({ PAYFAST_MODE: 'live' }).payfast.ok).toBe(false)
    expect(configWith({ PAYFAST_MODE: undefined }).payfast.ok).toBe(false)
    expect(configWith({ PAYFAST_MERCHANT_KEY: undefined }).payfast.ok).toBe(false)
    expect(configWith({ PAYFAST_PASSPHRASE: undefined }).payfast.ok).toBe(false)
    expect(configWith({ SUPABASE_URL: undefined }).payfast.ok).toBe(false)
  })

  it('refuses Stripe unless the secret key is a test key', () => {
    expect(configWith({ STRIPE_SECRET_KEY: 'sk_live_real' }).stripe.ok).toBe(false)
    expect(configWith({ STRIPE_SECRET_KEY: 'rk_live_real' }).stripe.ok).toBe(false)
    expect(configWith({ STRIPE_SECRET_KEY: undefined }).stripe.ok).toBe(false)
  })

  it('refuses both providers without safe return and cancel pages', () => {
    for (const overrides of [
      { CHECKOUT_RETURN_URL: undefined },
      { CHECKOUT_CANCEL_URL: 'not a url' },
      { CHECKOUT_RETURN_URL: 'http://evil.example.test/' },
      { CHECKOUT_CANCEL_URL: 'javascript:alert(1)' },
    ]) {
      const config = configWith(overrides)
      expect(config.payfast.ok, JSON.stringify(overrides)).toBe(false)
      expect(config.stripe.ok, JSON.stringify(overrides)).toBe(false)
    }
    expect(configWith({ CHECKOUT_RETURN_URL: 'http://localhost:5173/app' }).stripe.ok).toBe(true)
  })
})

describe('create-checkout', () => {
  let adult: string
  let parent: string

  beforeAll(async () => {
    adult = await createAdultLearner(db, 'Checkout.Adult@Example.test')
    parent = await createParent(db, 'checkout.parent@example.test')
  })

  it('returns a signed PayFast sandbox form with the price from the products table', async () => {
    const { handle, stripe } = setup()
    const response = await handle(
      checkoutRequest(
        { tier: 'r99', provider: 'payfast', amount: '1.00', price_cents: 100 },
        bearer(adult),
      ),
    )
    expect(response.status).toBe(200)
    const body = (await response.json()) as PayfastBody
    expect(body.provider).toBe('payfast')
    expect(body.reference).toBe('ref-0001')
    expect(body.action).toBe(PAYFAST_SANDBOX_PROCESS_URL)
    expect(body.action.startsWith('https://sandbox.payfast.co.za/')).toBe(true)
    expect(body.method).toBe('POST')

    const fields = body.fields.map(({ name, value }) => [name, value] as [string, string])
    expect(fields).toEqual([
      ['merchant_id', '10000100'],
      ['merchant_key', '46f0cd694581a'],
      ['return_url', sandboxEnv.CHECKOUT_RETURN_URL],
      ['cancel_url', sandboxEnv.CHECKOUT_CANCEL_URL],
      ['notify_url', 'https://project.supabase.test/functions/v1/payfast-itn'],
      ['email_address', 'checkout.adult@example.test'],
      ['m_payment_id', 'ref-0001'],
      ['amount', '99.00'],
      ['item_name', 'WS12 R99'],
      ['custom_str1', 'fixture-r99'],
      ['signature', expect.stringMatching(/^[0-9a-f]{32}$/)],
    ])
    const unsigned = fields.slice(0, -1)
    expect(fields.at(-1)![1]).toBe(payfastSignature(unsigned, passphrase))
    expect(stripe).not.toHaveBeenCalled()
  })

  it('produces what payfast-itn records as a paid r99 purchase for the buyer', async () => {
    const { handle } = setup({ reference: 'ref-end-to-end' })
    const response = await handle(
      checkoutRequest({ tier: 'r99', provider: 'payfast' }, bearer(parent)),
    )
    const { fields } = (await response.json()) as PayfastBody
    const sent = Object.fromEntries(fields.map(({ name, value }) => [name, value]))

    const itn: [string, string][] = [
      ['m_payment_id', sent.m_payment_id!],
      ['pf_payment_id', '5550001'],
      ['payment_status', 'COMPLETE'],
      ['item_name', sent.item_name!],
      ['amount_gross', sent.amount!],
      ['custom_str1', sent.custom_str1!],
      ['email_address', sent.email_address!],
      ['merchant_id', sent.merchant_id!],
    ]
    const itnHandler = createPayfastItnHandler({
      config: {
        ok: true,
        config: { merchantId: '10000100', passphrase, allowedRanges: ['197.97.145.144/28'] },
      },
      clientIp: forwardedClientIp,
      validate: async () => true,
      async recordPayment(record) {
        const args = recordPaymentArgs(record)
        const result = await asService(db, (tx) =>
          tx.query<{ result: string }>(
            'select public.record_payment($1, $2, $3, $4, $5, $6, $7, $8) as result',
            Object.values(args),
          ),
        )
        const value = result.rows[0]?.result
        if (!isRecordPaymentResult(value)) throw new Error(`unexpected result ${value}`)
        return value
      },
    })
    const body = [...itn, ['signature', payfastSignature(itn, passphrase)]]
      .map(([key, value]) => `${key}=${phpUrlEncode(value!)}`)
      .join('&')
    const notified = await itnHandler(
      new Request('https://functions.test/payfast-itn', {
        method: 'POST',
        headers: { 'X-Forwarded-For': '197.97.145.150' },
        body,
      }),
    )
    expect(notified.status).toBe(200)

    const purchase = await db.query(
      `select p.status, p.amount_cents, e.tier, e.user_id = $2 as for_buyer
       from public.purchases p join public.entitlements e on e.source_purchase_id = p.id
       where p.provider = 'payfast' and p.provider_ref = $1`,
      ['ref-end-to-end', parent],
    )
    expect(purchase.rows).toEqual([
      { status: 'paid', amount_cents: 9900, tier: 'r99', for_buyer: true },
    ])
  })

  it('creates a Stripe test mode session in rand with the product code in the metadata', async () => {
    const { handle, stripe } = setup({ reference: 'ref-stripe' })
    const response = await handle(
      checkoutRequest({ tier: 'r349', provider: 'stripe', unit_amount: 1 }, bearer(adult)),
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      provider: 'stripe',
      reference: 'ref-stripe',
      url: 'https://checkout.stripe.com/c/pay/cs_test_1',
    })

    expect(stripe).toHaveBeenCalledTimes(1)
    const [secretKey, form, idempotencyKey] = stripe.mock.calls[0]!
    expect(secretKey).toBe('sk_test_checkout')
    expect(idempotencyKey).toBe('ref-stripe')
    expect(Object.fromEntries(form)).toEqual({
      mode: 'payment',
      success_url: sandboxEnv.CHECKOUT_RETURN_URL,
      cancel_url: sandboxEnv.CHECKOUT_CANCEL_URL,
      customer_email: 'checkout.adult@example.test',
      client_reference_id: 'ref-stripe',
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': 'zar',
      'line_items[0][price_data][unit_amount]': '34900',
      'line_items[0][price_data][product_data][name]': 'WS12 R349',
      'metadata[product_code]': 'fixture-r349',
      'metadata[reference]': 'ref-stripe',
      'payment_intent_data[metadata][product_code]': 'fixture-r349',
    })
  })

  it('refuses a Stripe session that comes back in live mode', async () => {
    const { handle } = setup({ session: { livemode: true } })
    const response = await handle(
      checkoutRequest({ tier: 'r99', provider: 'stripe' }, bearer(adult)),
    )
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual(expect.objectContaining({ error: 'live_mode_refused' }))
  })

  it('refuses to run for a provider that is not in sandbox or test mode, before any lookup', async () => {
    const live = configWith({ PAYFAST_MODE: 'live', STRIPE_SECRET_KEY: 'sk_live_real' })
    for (const provider of ['payfast', 'stripe']) {
      const { handle, product, stripe } = setup({ config: live })
      const response = await handle(checkoutRequest({ tier: 'r99', provider }, bearer(adult)))
      expect(response.status, provider).toBe(503)
      expect(await response.json()).toEqual({ error: 'not_configured' })
      expect(product).not.toHaveBeenCalled()
      expect(stripe).not.toHaveBeenCalled()
    }
  })

  it('answers bad requests with stable error codes', async () => {
    const { handle, product } = setup()
    const cases: [Request, number, string][] = [
      [checkoutRequest({ tier: 'r99', provider: 'payfast' }), 401, 'not_signed_in'],
      [checkoutRequest({ tier: 'free', provider: 'payfast' }, bearer(adult)), 400, 'invalid_input'],
      [checkoutRequest({ tier: 'R99', provider: 'payfast' }, bearer(adult)), 400, 'invalid_input'],
      [checkoutRequest({ tier: 'r99', provider: 'paypal' }, bearer(adult)), 400, 'invalid_input'],
      [checkoutRequest({ product_code: 'fixture-r99' }, bearer(adult)), 400, 'invalid_input'],
      [checkoutRequest(['r99'], bearer(adult)), 400, 'invalid_input'],
    ]
    for (const [request, status, code] of cases) {
      const response = await handle(request)
      expect(response.status, code).toBe(status)
      expect(await response.json()).toEqual({ error: code })
    }
    expect(product).not.toHaveBeenCalled()
  })

  it('refuses a tier without exactly one active product, a minor without consent and an unverified email', async () => {
    const minor = await createMinorLearner(db, 'checkout.minor@example.test')
    const unverified = await createAdultLearner(db, 'checkout.unverified@example.test', {
      verified: false,
    })
    const { handle, stripe } = setup()
    const cases: [string, string, number, string][] = [
      [adult, 'r199', 404, 'not_found'],
      [minor, 'r99', 403, 'consent_required'],
      [unverified, 'r99', 403, 'email_not_verified'],
    ]
    for (const [userId, tier, status, code] of cases) {
      const response = await handle(checkoutRequest({ tier, provider: 'stripe' }, bearer(userId)))
      expect(response.status, code).toBe(status)
      expect(await response.json()).toEqual({ error: code })
    }

    await db.query(
      "insert into public.products (code, tier, price_cents, active) values ('fixture-r199-a', 'r199', 1, true), ('fixture-r199-b', 'r199', 2, true)",
    )
    const ambiguous = await handle(
      checkoutRequest({ tier: 'r199', provider: 'payfast' }, bearer(adult)),
    )
    expect(ambiguous.status).toBe(404)
    expect(stripe).not.toHaveBeenCalled()
  })

  it('answers an unexpected failure with server_error and the CORS headers', async () => {
    const origin = 'https://app.winstrat12.co.za'
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const { handle, stripe } = setup()
      stripe.mockRejectedValueOnce(new TypeError('network connection lost'))
      const stripeDown = await handle(
        checkoutRequest({ tier: 'r99', provider: 'stripe' }, bearer(adult), origin),
      )
      expect(stripeDown.status).toBe(500)
      expect(stripeDown.headers.get('Access-Control-Allow-Origin')).toBe(origin)
      expect(stripeDown.headers.get('Content-Type')).toBe('application/json')
      expect(await stripeDown.json()).toEqual({ error: 'server_error' })

      const databaseDown = setup()
      databaseDown.product.mockRejectedValueOnce(new Error('connection refused'))
      const lookupFailed = await databaseDown.handle(
        checkoutRequest({ tier: 'r99', provider: 'payfast' }, bearer(adult), origin),
      )
      expect(lookupFailed.status).toBe(500)
      expect(lookupFailed.headers.get('Access-Control-Allow-Origin')).toBe(origin)
      expect(await lookupFailed.json()).toEqual({ error: 'server_error' })
      expect(logged).toHaveBeenCalledTimes(2)
    } finally {
      logged.mockRestore()
    }
  })

  it('answers CORS preflight for listed origins only', async () => {
    const { handle } = setup()
    const listed = await handle(
      new Request('https://functions.test/create-checkout', {
        method: 'OPTIONS',
        headers: { Origin: 'https://app.winstrat12.co.za' },
      }),
    )
    expect(listed.status).toBe(204)
    expect(listed.headers.get('Access-Control-Allow-Origin')).toBe('https://app.winstrat12.co.za')
    const other = await handle(
      checkoutRequest({ tier: 'r99', provider: 'payfast' }, bearer(adult), 'https://evil.test'),
    )
    expect(other.headers.get('Access-Control-Allow-Origin')).toBeNull()
  })
})

describe('checkout_product()', () => {
  it('is not callable by a signed-out visitor', async () => {
    await expect(
      asAnon(db, (tx) => tx.query("select * from public.checkout_product('r99')")),
    ).rejects.toThrow(/permission denied/)
  })

  it('needs a signed-in caller even through the service role', async () => {
    await expect(
      asService(db, (tx) => tx.query("select * from public.checkout_product('r99')")),
    ).rejects.toThrow(/^not_signed_in$/)
  })
})
