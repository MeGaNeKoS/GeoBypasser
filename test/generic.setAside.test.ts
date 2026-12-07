import { getAllMatchUrls } from '@utils/generic'
import { compileRules } from '@utils/storage'
import type { ProxyRule } from '@customTypes/proxy'
import type { GeoBypassSettings } from '@customTypes/settings'

describe('getAllMatchUrls with a set aside rule', () => {
  it('excludes the patterns of a set aside rule', () => {
    const config = {
      rules: compileRules([
        { active: true, name: 'bad', match: ['not a pattern'], proxyId: 'p1' } as ProxyRule,
        { active: true, name: 'good', match: ['https://example.com/*'], proxyId: 'p1' } as ProxyRule,
      ]),
    }
    const urls = getAllMatchUrls(config as GeoBypassSettings)
    expect(urls).not.toContain('not a pattern')
    expect(urls).toContain('https://example.com/*')
  })
})
