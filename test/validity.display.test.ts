import { isProxyShownInvalid, isRuleShownInvalid } from '@utils/validity'
import type { ProxyRule } from '@customTypes/proxy'

function rule (overrides: Record<string, unknown> = {}): ProxyRule {
  return { active: true, name: 'r', match: ['https://example.com/*'], proxyId: 'p1', ...overrides }
}

describe('isRuleShownInvalid', () => {
  it('is false for a valid rule', () => {
    expect(isRuleShownInvalid(rule({ staticExtensions: '/\\.png$/' }))).toBe(false)
  })
})

describe('isProxyShownInvalid', () => {
  it('is false for a valid proxy', () => {
    expect(isProxyShownInvalid({ id: 'p1', type: 'http', host: 'proxy_1.lan', port: 80, proxyDNS: false })).toBe(false)
  })
})
