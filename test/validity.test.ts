import { isValidOverrideEntry, isValidPattern, isValidProxyItem, isValidRule, isValidStaticExtensions, isValidTestUrl } from '@utils/validity'
import type { ProxyListItem, ProxyRule } from '@customTypes/proxy'

function proxy (overrides: Partial<ProxyListItem>): ProxyListItem {
  return { id: 'p1', type: 'http', host: 'proxy.example', port: 8080, proxyDNS: false, ...overrides } as ProxyListItem
}

function rule (overrides: Record<string, unknown> = {}): ProxyRule {
  return { active: true, name: 'r', match: ['https://example.com/*'], proxyId: 'p1', ...overrides }
}

describe('isValidPattern', () => {
  it('accepts a URL match pattern and the all urls pattern', () => {
    expect(isValidPattern('https://example.com/*')).toBe(true)
    expect(isValidPattern('<all_urls>')).toBe(true)
  })
})

describe('isValidProxyItem', () => {
  it('accepts a host with an underscore and a host padded with spaces', () => {
    expect(isValidProxyItem(proxy({ host: 'proxy_1.lan' }))).toBe(true)
    expect(isValidProxyItem(proxy({ host: '  proxy.example  ' }))).toBe(true)
  })
})

describe('isValidRule', () => {
  it('accepts a rule whose proxy is not in the list', () => {
    expect(isValidRule(rule({ proxyId: 'gone' }))).toBe(true)
  })

  it('accepts a rule with a listed resource type set and an empty one', () => {
    expect(isValidRule(rule({ proxyOnlyResourceTypes: ['image', 'script'] }))).toBe(true)
    expect(isValidRule(rule({ proxyOnlyResourceTypes: [] }))).toBe(true)
  })

  it('accepts a rule with page hostnames in the keep-alive form, bare or wildcard', () => {
    expect(isValidRule(rule({ proxyOnlyPageHostnames: ['site.example', '*.news.example'] }))).toBe(true)
  })
})

describe('isValidStaticExtensions', () => {
  it('accepts an absent or empty value', () => {
    expect(isValidStaticExtensions(undefined)).toBe(true)
    expect(isValidStaticExtensions('')).toBe(true)
  })

  it('accepts a /pattern/flags value where the pattern compiles', () => {
    expect(isValidStaticExtensions('/\\.(png|css)$/')).toBe(true)
    expect(isValidStaticExtensions('/\\.(png|css)$/gi')).toBe(true)
  })
})

describe('isValidTestUrl', () => {
  it('accepts an absolute http or https URL', () => {
    expect(isValidTestUrl('https://www.google.com/')).toBe(true)
    expect(isValidTestUrl('http://example.com/ping')).toBe(true)
  })
})

describe('isValidOverrideEntry with a key that is a bare hostname', () => {
  it.each([
    ['a bracketed IPv6 literal', '[::1]'],
    ['a trailing dot', 'example.com.'],
    ['an uppercase name', 'Example.COM'],
    ['a dotted IPv4 address', '127.0.0.1'],
  ])('accepts %s', (_, domain) => {
    expect(isValidOverrideEntry(domain, 'p1')).toBe(true)
  })
})
