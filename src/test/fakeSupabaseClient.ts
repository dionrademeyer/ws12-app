import type { SupabaseClient } from '@supabase/supabase-js'
import { vi } from 'vitest'

// A small stand-in for the Supabase client: rpc, functions.invoke and chained table queries.
export function fakeClient(options: {
  rpc?: (fn: string, args?: unknown) => { data: unknown; error: unknown }
  invoke?: (fn: string, body: unknown) => { data: unknown; error: unknown }
  tables?: Record<string, { data: unknown; error: unknown }>
}) {
  const calls: { table: string; method: string; args: unknown[] }[] = []
  const from = vi.fn((table: string) => {
    const result = options.tables?.[table] ?? { data: [], error: null }
    const chain: Record<string, unknown> = {}
    for (const method of [
      'select',
      'eq',
      'is',
      'not',
      'ilike',
      'order',
      'limit',
      'single',
      'update',
      'delete',
      'insert',
      'upsert',
    ]) {
      chain[method] = (...args: unknown[]) => {
        calls.push({ table, method, args })
        return chain
      }
    }
    chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve)
    return chain
  })
  const client = {
    rpc: vi.fn(
      async (fn: string, args?: unknown) => options.rpc?.(fn, args) ?? { data: null, error: null },
    ),
    functions: {
      invoke: vi.fn(
        async (fn: string, { body }: { body: unknown }) =>
          options.invoke?.(fn, body) ?? { data: null, error: null },
      ),
    },
    from,
  }
  return { client: client as unknown as SupabaseClient, raw: client, calls }
}
