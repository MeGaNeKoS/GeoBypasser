import { isRuleShownInvalid, isProxyShownInvalid } from '@utils/validity'
import type { ProxyRule } from '@customTypes/proxy'

function rule (overrides: Record<string, unknown> = {}): ProxyRule {
  return { active: true, name: 'r', match: ['https://example.com/*'], proxyId: 'p1', ...overrides }
}

describe('isRuleShownInvalid', () => {
  it('is true for a set aside rule', () => {
    expect(isRuleShownInvalid(rule({ match: ['not a pattern'] }))).toBe(true)
  })

  it('is false for a rule whose only fault is an invalid staticExtensions value', () => {
    expect(isRuleShownInvalid(rule({ staticExtensions: '/(/' }))).toBe(false)
  })
})

describe('isProxyShownInvalid', () => {
  it('is true for a set aside proxy', () => {
    expect(isProxyShownInvalid({ id: 'p1', type: 'http', host: 'a:1; PROXY x:8080', port: 80, proxyDNS: false })).toBe(true)
  })
})
