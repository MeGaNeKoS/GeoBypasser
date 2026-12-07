import { getConfig, StorageWriteError, updateConfig } from '@utils/storage'
import { STORAGE_KEYS } from '@constant/storageKeys'
import { browser } from './setup'
import type { ProxyRule } from '@customTypes/proxy'

const rawRules = [
  { name: 'bad', match: ['not a pattern'], proxyId: 'p1', futureField: { keep: true } },
  { name: 'ok', match: ['https://example.com/*'], proxyId: 'p1', active: false, extra: 'kept' },
  { name: 'third', match: ['https://example.org/*'], proxyId: 'p1', active: true },
]

const setAsideProxy = { id: 'p1', type: 'http', host: 'a:1; PROXY x:8080', port: 80, proxyDNS: false }

const stored: Record<string, unknown> = {
  [STORAGE_KEYS.proxyList]: [setAsideProxy],
  [STORAGE_KEYS.rules]: rawRules,
  [STORAGE_KEYS.perWebsiteOverride]: { 'example.com': 'p1' },
}

function loadStored (data: Record<string, unknown>) {
  browser.storage.local.get.mockImplementation(async (keys: unknown) => {
    if (typeof keys === 'string') return {}
    return Object.fromEntries((keys as string[]).filter(k => k in data).map(k => [k, data[k]]))
  })
}

function writtenValue (key: string) {
  const calls = browser.storage.local.set.mock.calls
  const last = calls[calls.length - 1][0]
  return last[key] as unknown[]
}

beforeEach(() => {
  jest.clearAllMocks()
})

describe('a rule edit saved through updateConfig', () => {
  it('stores every entry the user did not edit exactly as it was and in order', async () => {
    loadStored(stored)
    const config = await getConfig()
    config.rules[2].name = 'renamed'
    await updateConfig({ rules: config.rules })

    const saved = writtenValue(STORAGE_KEYS.rules)
    expect(saved).toHaveLength(3)
    expect(saved[0]).toEqual(rawRules[0])
    expect(saved[1]).toEqual(rawRules[1])
    expect(saved[1]).not.toHaveProperty('compiledMatch')
    expect(saved[2]).toEqual({ ...rawRules[2], name: 'renamed' })
  })
})

describe('a proxy list saved through updateConfig', () => {
  it('keeps a set aside proxy exactly as stored', async () => {
    loadStored(stored)
    const config = await getConfig()
    await updateConfig({ proxyList: config.proxyList })
    expect(writtenValue(STORAGE_KEYS.proxyList)).toEqual([setAsideProxy])
  })

  it('writes a changed proxy list with the set aside proxy still in it', async () => {
    loadStored(stored)
    const config = await getConfig()
    config.proxyList.push({ id: 'p2', type: 'http', host: 'two.lan', port: 3128, proxyDNS: false })
    await updateConfig({ proxyList: config.proxyList })
    const added = { id: 'p2', type: 'http', host: 'two.lan', port: 3128, proxyDNS: false }
    expect(writtenValue(STORAGE_KEYS.proxyList)).toEqual([setAsideProxy, added])
  })
})

describe('updateConfig from the popup', () => {
  it('stores untouched rules exactly as they were', async () => {
    loadStored(stored)
    const config = await getConfig()
    config.rules[1].active = true
    await updateConfig({ rules: config.rules })
    const saved = writtenValue(STORAGE_KEYS.rules)
    expect(saved[0]).toEqual(rawRules[0])
    expect(saved[1]).toEqual({ ...rawRules[1], active: true })
    expect(saved[2]).toEqual(rawRules[2])
  })
})

describe('a save whose write fails', () => {
  it('rejects, and the next save of the same section writes again', async () => {
    loadStored({ [STORAGE_KEYS.perWebsiteOverride]: {} })
    const config = await getConfig()
    config.perWebsiteOverride['example.com'] = 'p1'
    browser.storage.local.set.mockRejectedValueOnce(new Error('quota exceeded'))
    await expect(updateConfig({ perWebsiteOverride: config.perWebsiteOverride })).rejects.toBeInstanceOf(StorageWriteError)
    await updateConfig({ perWebsiteOverride: config.perWebsiteOverride })
    expect(browser.storage.local.set).toHaveBeenCalledTimes(2)
  })
})

describe('a section of the wrong type that is not saved', () => {
  it('is not written when another section is saved', async () => {
    loadStored({ [STORAGE_KEYS.rules]: 'oops', [STORAGE_KEYS.proxyList]: [] })
    await updateConfig({ perWebsiteOverride: { 'example.com': 'p1' } })
    const written = (browser.storage.local.set.mock.calls).flatMap(call => Object.keys(call[0]))
    expect(written).not.toContain(STORAGE_KEYS.rules)
  })
})

describe('a section of the wrong type that the user saves', () => {
  it('is replaced when the user saves that section', async () => {
    loadStored({ [STORAGE_KEYS.rules]: 'oops' })
    const config = await getConfig()
    config.rules.push({ name: 'new', match: ['https://example.net/*'], proxyId: 'p1' } as ProxyRule)
    await updateConfig({ rules: config.rules })
    const last = (browser.storage.local.set.mock.calls).slice(-1)[0][0]
    expect(last[STORAGE_KEYS.rules]).toEqual([{ name: 'new', match: ['https://example.net/*'], proxyId: 'p1' }])
  })
})
