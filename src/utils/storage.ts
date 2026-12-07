import type { GeoBypassRuntimeSettings, GeoBypassSettings } from '@customTypes/settings'
import browser from 'webextension-polyfill'
import type { ProxyId } from '@customTypes/generic'
import { APP_NAME, DEFAULT_SETTINGS } from '@constant/defaults'
import { STORAGE_KEYS, TAB_PROXY_MAP } from '@constant/storageKeys'

import type { RuntimeProxyRule } from '@customTypes/proxy'
import { matchPattern } from 'browser-extension-url-match'
import { MatchPatternOptions } from 'browser-extension-url-match/dist/types'
import { compileStaticExtensions, isValidOverrideEntry, isValidRule, isValidTestUrl } from '@utils/validity'

function isValidTabProxyMap (obj: unknown): obj is Record<number, ProxyId> {
  if (typeof obj !== 'object' || obj === null) return false
  return Object.entries(obj).every(([key, value]) =>
    !isNaN(Number(key)) && typeof value === 'string',
  )
}

function isPlainObject (value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function safeCompile (pattern: string[] | string, options?: Partial<MatchPatternOptions>) {
  try {
    return matchPattern(pattern, options).assertValid()
  } catch (err) {
    console.error(`Invalid pattern "${pattern}":`, err)
    return
  }
}

export function compileRules (rules: unknown[] = []): RuntimeProxyRule[] {
  return rules.map(rule => {
    if (!isValidRule(rule)) return rule as RuntimeProxyRule
    return {
      ...rule,
      compiledMatch: safeCompile(rule.match, { strict: false }),
      compiledBypassUrlPatterns: safeCompile(rule.bypassUrlPatterns || [], { strict: false }),
      compiledForceProxyUrlPatterns: safeCompile(rule.forceProxyUrlPatterns || [], { strict: false }),
      compiledStaticExtensions: compileStaticExtensions(rule.staticExtensions),
    } as RuntimeProxyRule
  })
}

export function sanitizeSection (key: typeof STORAGE_KEYS.proxyList, value: unknown): GeoBypassRuntimeSettings['proxyList']
export function sanitizeSection (key: typeof STORAGE_KEYS.defaultProxy, value: unknown): GeoBypassRuntimeSettings['defaultProxy']
export function sanitizeSection (key: typeof STORAGE_KEYS.fallbackDirect, value: unknown): GeoBypassRuntimeSettings['fallbackDirect']
export function sanitizeSection (key: typeof STORAGE_KEYS.testProxyUrl, value: unknown): GeoBypassRuntimeSettings['testProxyUrl']
export function sanitizeSection (key: typeof STORAGE_KEYS.rules, value: unknown): GeoBypassRuntimeSettings['rules']
export function sanitizeSection (key: typeof STORAGE_KEYS.keepAliveRules, value: unknown): GeoBypassRuntimeSettings['keepAliveRules']
export function sanitizeSection (key: typeof STORAGE_KEYS.perWebsiteOverride, value: unknown): GeoBypassRuntimeSettings['perWebsiteOverride']
export function sanitizeSection (key: string, value: unknown): unknown {
  switch (key) {
    case STORAGE_KEYS.proxyList:
      return Array.isArray(value) ? value : []
    case STORAGE_KEYS.defaultProxy:
      return typeof value === 'string' ? value : undefined
    case STORAGE_KEYS.fallbackDirect:
      return typeof value === 'boolean' ? value : DEFAULT_SETTINGS.fallbackDirect
    case STORAGE_KEYS.testProxyUrl:
      return isValidTestUrl(value) ? value : DEFAULT_SETTINGS.testProxyUrl
    case STORAGE_KEYS.rules:
      return compileRules(Array.isArray(value) ? value : [])
    case STORAGE_KEYS.keepAliveRules:
      return isPlainObject(value) ? value : undefined
    case STORAGE_KEYS.perWebsiteOverride:
      if (!isPlainObject(value)) return {}
      warnInvalidOverrides(value)
      return value
    default:
      return value
  }
}

function warnInvalidOverrides (overrides: Record<string, unknown>) {
  for (const [domain, proxyId] of Object.entries(overrides)) {
    if (!isValidOverrideEntry(domain, proxyId)) {
      console.warn(`[${APP_NAME}] Website override "${domain}" is not valid and is ignored.`)
    }
  }
}

const COMPILED_RULE_FIELDS = ['compiledMatch', 'compiledBypassUrlPatterns', 'compiledForceProxyUrlPatterns', 'compiledStaticExtensions']

function omitCompiledFields (rule: unknown): unknown {
  if (!isPlainObject(rule)) return rule
  const plain: Record<string, unknown> = { ...rule }
  for (const field of COMPILED_RULE_FIELDS) delete plain[field]
  return plain
}

function toStoredRules (rules: unknown): unknown {
  return Array.isArray(rules) ? rules.map(omitCompiledFields) : rules
}

export class StorageWriteError extends Error {}

async function writeSections (values: Record<string, unknown>) {
  if (Object.keys(values).length === 0) return
  try {
    await browser.storage.local.set(values)
  } catch (cause) {
    const detail = cause instanceof Error ? cause.message : String(cause)
    throw new StorageWriteError(`Your last change was not saved to local storage: ${detail}`)
  }
  console.info(`[${APP_NAME}] Saved config to local storage.`)
}

export type StoredSections = {
  [STORAGE_KEYS.proxyList]: unknown;
  [STORAGE_KEYS.defaultProxy]: unknown;
  [STORAGE_KEYS.fallbackDirect]: unknown;
  [STORAGE_KEYS.testProxyUrl]: unknown;
  [STORAGE_KEYS.rules]: unknown;
  [STORAGE_KEYS.keepAliveRules]: unknown;
  [STORAGE_KEYS.perWebsiteOverride]: unknown;
}

export type StoredSectionKey = keyof StoredSections

function proxyListWithUniqueIds (list: unknown[], newId: () => string): unknown[] {
  const seenIds = new Set<unknown>()
  return list.map(entry => {
    if (!isPlainObject(entry)) return entry
    if (!seenIds.has(entry.id)) {
      seenIds.add(entry.id)
      return entry
    }
    const id = newId()
    seenIds.add(id)
    return { ...entry, id }
  })
}

async function repairedProxyList (stored: unknown, newId: () => string): Promise<unknown> {
  if (!Array.isArray(stored)) return stored
  const repaired = proxyListWithUniqueIds(stored, newId)
  if (repaired.every((entry, index) => entry === stored[index])) return stored
  console.warn(`[${APP_NAME}] Proxy list held duplicate ids. Gave each duplicate a new id and saved the list.`)
  await writeSections({ [STORAGE_KEYS.proxyList]: repaired })
  return repaired
}

export async function readStoredSections (newProxyId: () => string = () => crypto.randomUUID()): Promise<StoredSections> {
  const result = await browser.storage.local.get(Object.values(STORAGE_KEYS)) as Record<string, unknown>
  if (!result || Object.keys(result).length === 0) {
    console.warn(`[${APP_NAME}] No config found. Using default settings.`)
  }
  return {
    [STORAGE_KEYS.proxyList]: await repairedProxyList(result[STORAGE_KEYS.proxyList], newProxyId),
    [STORAGE_KEYS.defaultProxy]: result[STORAGE_KEYS.defaultProxy],
    [STORAGE_KEYS.fallbackDirect]: result[STORAGE_KEYS.fallbackDirect],
    [STORAGE_KEYS.testProxyUrl]: result[STORAGE_KEYS.testProxyUrl],
    [STORAGE_KEYS.rules]: result[STORAGE_KEYS.rules],
    [STORAGE_KEYS.keepAliveRules]: result[STORAGE_KEYS.keepAliveRules],
    [STORAGE_KEYS.perWebsiteOverride]: result[STORAGE_KEYS.perWebsiteOverride],
  }
}

export function settingsFromSections (sections: StoredSections): GeoBypassRuntimeSettings {
  return {
    proxyList: sanitizeSection(STORAGE_KEYS.proxyList, sections[STORAGE_KEYS.proxyList]),
    defaultProxy: sanitizeSection(STORAGE_KEYS.defaultProxy, sections[STORAGE_KEYS.defaultProxy]),
    fallbackDirect: sanitizeSection(STORAGE_KEYS.fallbackDirect, sections[STORAGE_KEYS.fallbackDirect]),
    testProxyUrl: sanitizeSection(STORAGE_KEYS.testProxyUrl, sections[STORAGE_KEYS.testProxyUrl]),
    rules: sanitizeSection(STORAGE_KEYS.rules, sections[STORAGE_KEYS.rules]),
    keepAliveRules: sanitizeSection(STORAGE_KEYS.keepAliveRules, sections[STORAGE_KEYS.keepAliveRules]),
    perWebsiteOverride: sanitizeSection(STORAGE_KEYS.perWebsiteOverride, sections[STORAGE_KEYS.perWebsiteOverride]),
  }
}

export async function getConfig (): Promise<GeoBypassRuntimeSettings> {
  const config = settingsFromSections(await readStoredSections())
  console.info(`[${APP_NAME}] Compiled ${config.rules.length} rule(s) with patterns.`)

  return config
}

export async function updateConfig (config: Partial<GeoBypassSettings>) {
  const update: Record<string, unknown> = {}
  if ('proxyList' in config) update[STORAGE_KEYS.proxyList] = config.proxyList
  if ('defaultProxy' in config) update[STORAGE_KEYS.defaultProxy] = config.defaultProxy
  if ('fallbackDirect' in config) update[STORAGE_KEYS.fallbackDirect] = config.fallbackDirect
  if ('testProxyUrl' in config) update[STORAGE_KEYS.testProxyUrl] = config.testProxyUrl
  if ('rules' in config) update[STORAGE_KEYS.rules] = toStoredRules(config.rules)
  if ('keepAliveRules' in config) update[STORAGE_KEYS.keepAliveRules] = config.keepAliveRules
  if ('perWebsiteOverride' in config) update[STORAGE_KEYS.perWebsiteOverride] = config.perWebsiteOverride
  await writeSections(update)
}

export async function getTabProxyMap (): Promise<Record<number, ProxyId>> {
  try {
    const result = await browser.storage.local.get(TAB_PROXY_MAP)
    const raw = result[TAB_PROXY_MAP]
    if (isValidTabProxyMap(raw)) {
      return raw
    }

    await browser.storage.local.remove(TAB_PROXY_MAP)
    console.warn(`[${APP_NAME}] Invalid tabProxyMap data found and removed.`)
    return {}
  } catch (error) {
    console.error(`[${APP_NAME}] Failed to get tabProxyMap:`, error)
    return {}
  }
}

export async function saveTabProxyMap (map: Record<number, ProxyId>) {
  await browser.storage.local.set({ [TAB_PROXY_MAP]: map })
  console.info(`[${APP_NAME}] Saved tabProxyMap to local storage.`)
}
