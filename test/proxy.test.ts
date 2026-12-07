import {
  makeDefaultProxyHandler,
  makeDomainProxyHandler,
  makeProxyHandler,
  makeTabProxyHandler,
  testProxyConfigQueued,
} from '@utils/proxy'
import { compileRules } from '@utils/storage'
import type { GeoBypassRuntimeSettings } from '@customTypes/settings'
import { browser } from './setup'
import type { ProxyListItem } from '@customTypes/proxy'
import type { Proxy } from 'webextension-polyfill'
import { DIRECT_PROXY_ID } from '@constant/proxy'
import * as genericModule from '@utils/generic'

beforeEach(() => {
  jest.clearAllMocks()
})

const proxy: ProxyListItem = { id: 'p1', type: 'http', host: 'h', port: 80, proxyDNS: true }

function baseConfig (): GeoBypassRuntimeSettings {
  return {
    proxyList: [proxy],
    defaultProxy: undefined,
    fallbackDirect: true,
    testProxyUrl: 'https://t/',
    rules: [],
    perWebsiteOverride: {},
  }
}

describe('makeTabProxyHandler', () => {
  it('maps by tab id and appends direct', async () => {
    const handler = makeTabProxyHandler(baseConfig(), { 1: 'p1' })
    const res = await handler({ tabId: 1, url: 'https://x', type: 'script' } as Proxy.OnRequestDetailsType)
    expect(res).toEqual({ proxyInfo: [{ ...proxy, proxyDNS: false }, { type: 'direct' }], proxyId: 'p1' })
  })
})

describe('makeDomainProxyHandler', () => {
  it('resolves override by hostname', async () => {
    const cfg = baseConfig()
    cfg.perWebsiteOverride = { 'example.com': 'p1' }
    browser.tabs.get.mockResolvedValue({ id: 1, url: 'https://example.com/path' })
    const res = await makeDomainProxyHandler(cfg, browser.tabs.get)({ tabId: 1 } as Proxy.OnRequestDetailsType)
    expect(res).toEqual({ proxyInfo: [{ ...proxy, proxyDNS: false }, { type: 'direct' }], proxyId: 'p1' })
  })

  it('warns when proxy missing', async () => {
    const cfg = baseConfig()
    cfg.perWebsiteOverride = { 'example.com': 'missing' }
    browser.tabs.get.mockResolvedValue({ id: 1, url: 'https://example.com' })
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    await makeDomainProxyHandler(cfg, browser.tabs.get)({ tabId: 1 } as Proxy.OnRequestDetailsType)
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe('makeProxyHandler', () => {
  const cfg = baseConfig()
  cfg.rules = compileRules([
    {
      active: true,
      name: 'r',
      match: ['<all_urls>'],
      forceProxyUrlPatterns: ['https://force/*'],
      bypassUrlPatterns: ['https://bypass/*'],
      bypassResourceTypes: ['image'],
      staticExtensions: '/\\.jpg$/',
      fallbackDirect: true,
      proxyId: 'p1',
    },
  ])
  const handler = makeProxyHandler(cfg)

  it('uses force proxy patterns', async () => {
    const res = await handler({ url: 'https://force/1', type: 'script' } as Proxy.OnRequestDetailsType)
    expect(res).toEqual([{ ...proxy, proxyDNS: false }, { type: 'direct' }])
  })

  it('bypasses via url pattern', async () => {
    const res = await handler({ url: 'https://bypass/1', type: 'script' } as Proxy.OnRequestDetailsType)
    expect(res).toEqual([{ type: 'direct' }])
  })

  it('bypasses via request type', async () => {
    const res = await handler({ url: 'https://x/1', type: 'image' } as Proxy.OnRequestDetailsType)
    expect(res).toEqual([{ type: 'direct' }])
  })

  it('bypasses via static extension', async () => {
    const res = await handler({ url: 'https://x/1.jpg', type: 'script' } as Proxy.OnRequestDetailsType)
    expect(res).toEqual([{ type: 'direct' }])
  })

  it('supports direct rule', async () => {
    const cfg2 = baseConfig()
    cfg2.rules = compileRules([
      { active: true, name: 'd', match: ['<all_urls>'], proxyId: DIRECT_PROXY_ID },
    ])
    const res = await makeProxyHandler(cfg2)({ url: 'https://x', type: 'script' } as Proxy.OnRequestDetailsType)
    expect(res).toEqual([{ type: 'direct' }])
  })
})

describe('makeDefaultProxyHandler', () => {
  it('returns default proxy or warns', async () => {
    const cfg = baseConfig()
    cfg.defaultProxy = 'p1'
    let res = await makeDefaultProxyHandler(cfg)()
    expect(res).toEqual({ proxyInfo: [{ ...proxy, proxyDNS: false }, { type: 'direct' }], proxyId: 'p1' })
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    cfg.defaultProxy = undefined
    res = await makeDefaultProxyHandler(cfg)()
    expect(res).toBeUndefined()
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe('testProxyConfigQueued', () => {
  it('processes queued tests sequentially', async () => {
    const fetchSpy = jest.spyOn(genericModule, 'fetchWithTimeout').mockResolvedValue({ ok: true } as Response)
    const results: string[] = []
    await testProxyConfigQueued(proxy, 'https://t', () => { results.push('1') })
    await testProxyConfigQueued(proxy, 'https://t', () => { results.push('2') })
    await Promise.resolve()
    await Promise.resolve()
    expect(results).toEqual(['1', '2'])
    fetchSpy.mockRestore()
  })
})
