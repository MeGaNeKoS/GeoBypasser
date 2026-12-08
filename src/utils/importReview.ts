import { DIRECT_PROXY_ID } from '@constant/proxy'
import type { ProxyListItem, ProxyRule } from '@customTypes/proxy'
import type { GeoBypassSettings } from '@customTypes/settings'
import { findSettingChanges, withAppliedSettings } from '@utils/importFiles'
import type { ImportableSetting, ImportableSettings, ImportNote, SettingChange } from '@utils/importFiles'
import { duplicateKeysOf, mapAfterImport } from '@utils/mapImport'
import { storedProxyLabel } from '@utils/pageView'
import { applyImportedProxy, duplicateIndexOf } from '@utils/proxyDraft'
import type { DuplicateChoice } from '@utils/proxyDraft'
import { ruleFormOf } from '@utils/ruleDraft'
import { exportedRule } from '@utils/ruleExport'
import { chromeIgnoresLimits } from '@utils/ruleTuning'

export type ReviewTargets = Pick<GeoBypassSettings, 'proxyList' | 'rules' | 'keepAliveRules' | 'perWebsiteOverride'> & ImportableSettings

export type DuplicateResolution = 'keepExisting' | 'useNew' | 'keepBoth'
export type DuplicateKind = 'proxy' | 'site' | 'keepAlive' | 'rule'

export interface ReviewDuplicate {
  key: string;
  kind: DuplicateKind;
  label: string;
  allowedResolutions: DuplicateResolution[];
  resolution: DuplicateResolution;
  storedIndex?: number;
}

export interface AddCounts {
  proxies: number;
  rules: number;
  keepAliveRules: number;
  siteOverrides: number;
}

export interface ImportReview {
  adds: AddCounts;
  notes: { refused: ImportNote[]; ignored: ImportNote[] };
  duplicates: ReviewDuplicate[];
  rulesAlreadyPresent: number;
  directRules: number;
  chromeLimitedRules: number;
  settingChanges: SettingChange[];
  canImport: boolean;
}

interface RuleWrite {
  rule: ProxyRule;
  storedIndex: number | undefined;
}

export interface ImportDecisions {
  duplicates: Record<string, DuplicateResolution>;
  settings: ImportableSetting[];
  directRulesProxyId: string | undefined;
}

export interface AppliedImport {
  targets: ReviewTargets;
  added: AddCounts;
}

type IncomingTargets = Partial<ReviewTargets>

const DEFAULT_RESOLUTION: DuplicateResolution = 'keepExisting'
const PROXY_RESOLUTIONS: DuplicateResolution[] = ['keepExisting', 'useNew', 'keepBoth']
const MAP_RESOLUTIONS: DuplicateResolution[] = ['keepExisting', 'useNew']
const PROXY_CHOICES: Record<DuplicateResolution, DuplicateChoice> = {
  keepExisting: 'skip',
  useNew: 'replace',
  keepBoth: 'keepBoth',
}
const COUNT_PHRASES: [keyof AddCounts, string, string][] = [
  ['rules', 'rule', 'rules'],
  ['proxies', 'proxy', 'proxies'],
  ['keepAliveRules', 'keep-alive rule', 'keep-alive rules'],
  ['siteOverrides', 'site', 'sites'],
]
const NO_DECISIONS: ImportDecisions = { duplicates: {}, settings: [], directRulesProxyId: undefined }
const NOTHING_IMPORTABLE = 'Nothing in this file can be imported'
const NOTHING_IMPORTED = 'Nothing was imported'
const IMPORTED_PREFIX = 'Imported '
const PLANNED_COPY_ID_PREFIX = 'planned-copy-'

export function reviewImport (
  stored: ReviewTargets,
  incoming: IncomingTargets,
  notes: ImportNote[],
  decisions: ImportDecisions = NO_DECISIONS,
): ImportReview {
  const proxies = incoming.proxyList ?? []
  const proxyIds = finalProxyIds(stored.proxyList, proxies, decisions, plannedCopyId)
  const remapped = remapIncoming(incoming, proxyIds)
  const rules = remapped.rules ?? []
  const keepAliveRules = remapped.keepAliveRules ?? {}
  const siteOverrides = remapped.perWebsiteOverride ?? {}
  const rulesAlreadyPresent = rules.filter(rule => isIdenticalToStored(stored.rules, rule)).length
  const directRules = rules.filter(rule => rule.proxyId === DIRECT_PROXY_ID && !isIdenticalToStored(stored.rules, rule)).length
  const chromeLimitedRules = rules.filter(rule => !isIdenticalToStored(stored.rules, rule) && chromeIgnoresLimits(ruleFormOf(rule))).length
  const duplicates = [
    ...proxyDuplicates(stored.proxyList, proxies),
    ...ruleDuplicates(stored.rules, rules),
    ...mapDuplicates('site', stored.perWebsiteOverride, siteOverrides, stored.proxyList),
    ...mapDuplicates('keepAlive', stored.keepAliveRules ?? {}, keepAliveRules, stored.proxyList),
  ]
  const adds: AddCounts = {
    proxies: proxies.length - duplicateCount(duplicates, 'proxy'),
    rules: rules.length - rulesAlreadyPresent - duplicateCount(duplicates, 'rule'),
    keepAliveRules: Object.keys(keepAliveRules).length - duplicateCount(duplicates, 'keepAlive'),
    siteOverrides: Object.keys(siteOverrides).length - duplicateCount(duplicates, 'site'),
  }
  const settingChanges = findSettingChanges(stored, remapped, stored.proxyList)
  return {
    adds,
    notes: {
      refused: notes.filter(note => note.kind === 'refused'),
      ignored: notes.filter(note => note.kind === 'ignored'),
    },
    duplicates,
    rulesAlreadyPresent,
    directRules,
    chromeLimitedRules,
    settingChanges,
    canImport: totalOf(adds) + duplicates.length > 0 || settingChanges.length > 0,
  }
}

export function defaultDecisions (review: ImportReview): ImportDecisions {
  return {
    duplicates: Object.fromEntries(review.duplicates.map(duplicate => [duplicate.key, duplicate.resolution])),
    settings: [],
    directRulesProxyId: undefined,
  }
}

export function applyImportDecisions (
  stored: ReviewTargets,
  incoming: IncomingTargets,
  review: ImportReview,
  decisions: ImportDecisions,
  newId: () => string,
): AppliedImport {
  const proxies = incoming.proxyList ?? []
  const copyIds = proxies.map(() => newId())
  const copyIdFor = (index: number) => copyIds[index]
  const proxyIds = finalProxyIds(stored.proxyList, proxies, decisions, copyIdFor)
  const remapped = remapIncoming(incoming, proxyIds)
  const storedSettings: ImportableSettings = {
    defaultProxy: stored.defaultProxy,
    fallbackDirect: stored.fallbackDirect,
    testProxyUrl: stored.testProxyUrl,
  }
  const importedSettings: ImportableSettings = { ...storedSettings, ...remapped }
  const applied = decisions.settings.filter(setting => review.settingChanges.some(change => change.setting === setting))
  const ruleWrites = ruleWritesFor(stored.rules, remapped.rules ?? [], review.duplicates, decisions)
    .map(write => withChosenProxy(write, decisions.directRulesProxyId, stored.proxyList))
  return {
    targets: {
      proxyList: applyProxies(stored.proxyList, proxies, review.duplicates, decisions, copyIdFor),
      rules: applyRuleWrites(stored.rules, ruleWrites),
      keepAliveRules: applyMap('keepAlive', stored.keepAliveRules ?? {}, remapped.keepAliveRules ?? {}, review.duplicates, decisions),
      perWebsiteOverride: applyMap('site', stored.perWebsiteOverride, remapped.perWebsiteOverride ?? {}, review.duplicates, decisions),
      ...withAppliedSettings(storedSettings, importedSettings, applied),
    },
    added: { ...addedCounts(remapped, review.duplicates, decisions), rules: ruleWrites.length },
  }
}

export function describePlanned (counts: AddCounts): string {
  const parts = countPhrases(counts)
  return parts.length === 0 ? NOTHING_IMPORTABLE : parts.join(', ')
}

export function plannedGroupShown (review: ImportReview): boolean {
  return totalOf(review.adds) > 0 || review.duplicates.length + review.settingChanges.length === 0
}

export function reviewStillHolds (shown: ImportReview, current: ImportReview): boolean {
  return JSON.stringify([shown.duplicates, shown.settingChanges]) === JSON.stringify([current.duplicates, current.settingChanges])
}

export function describeImported (counts: AddCounts): string {
  const parts = countPhrases(counts)
  return parts.length === 0 ? NOTHING_IMPORTED : `${IMPORTED_PREFIX}${parts.join(', ')}`
}

function countPhrases (counts: AddCounts): string[] {
  return COUNT_PHRASES
    .filter(([key]) => counts[key] > 0)
    .map(([key, singular, plural]) => `${counts[key]} ${counts[key] === 1 ? singular : plural}`)
}

function plannedCopyId (index: number): string {
  return `${PLANNED_COPY_ID_PREFIX}${index}`
}

function proxyKey (index: number) {
  return `proxy:${index}`
}

function ruleKey (index: number) {
  return `rule:${index}`
}

function resolutionOf (decisions: ImportDecisions, key: string): DuplicateResolution {
  return decisions.duplicates[key] ?? DEFAULT_RESOLUTION
}

function finalProxyIds (
  stored: ProxyListItem[],
  incoming: ProxyListItem[],
  decisions: ImportDecisions,
  copyIdFor: (index: number) => string,
): Map<string, string> {
  return new Map(incoming.map((proxy, index) => [proxy.id, finalProxyId(stored, proxy, index, decisions, copyIdFor)]))
}

function finalProxyId (
  stored: ProxyListItem[],
  proxy: ProxyListItem,
  index: number,
  decisions: ImportDecisions,
  copyIdFor: (index: number) => string,
): string {
  const storedIndex = duplicateIndexOf(stored, proxy)
  if (storedIndex === undefined) return isIdStored(stored, proxy.id) ? copyIdFor(index) : proxy.id
  if (resolutionOf(decisions, proxyKey(index)) === 'keepBoth') return copyIdFor(index)
  return stored[storedIndex].id
}

function isIdStored (stored: ProxyListItem[], id: string): boolean {
  return stored.some(entry => entry !== null && entry.id === id)
}

function remapIncoming (incoming: IncomingTargets, proxyIds: Map<string, string>): IncomingTargets {
  const remapId = (proxyId: string) => proxyIds.get(proxyId) ?? proxyId
  return {
    ...incoming,
    defaultProxy: incoming.defaultProxy === undefined ? undefined : remapId(incoming.defaultProxy),
    rules: incoming.rules?.map(rule => ({ ...rule, proxyId: remapId(rule.proxyId) })),
    perWebsiteOverride: incoming.perWebsiteOverride && mapValues(incoming.perWebsiteOverride, remapId),
    keepAliveRules: incoming.keepAliveRules && mapKeys(incoming.keepAliveRules, remapId),
  }
}

function mapValues<T, U> (record: Record<string, T>, change: (value: T) => U): Record<string, U> {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, change(value)]))
}

function mapKeys<T> (record: Record<string, T>, change: (key: string) => string): Record<string, T> {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [change(key), value]))
}

function proxyDuplicates (stored: ProxyListItem[], incoming: ProxyListItem[]): ReviewDuplicate[] {
  return incoming.flatMap((proxy, index) => {
    const storedIndex = duplicateIndexOf(stored, proxy)
    if (storedIndex === undefined) return []
    return [{
      key: proxyKey(index),
      kind: 'proxy',
      label: `${proxy.host}:${proxy.port}`,
      allowedResolutions: PROXY_RESOLUTIONS,
      resolution: DEFAULT_RESOLUTION,
      storedIndex,
    }]
  })
}

function ruleDuplicates (stored: ProxyRule[], incoming: ProxyRule[]): ReviewDuplicate[] {
  return incoming.flatMap((rule, index) => {
    if (isIdenticalToStored(stored, rule)) return []
    const storedIndex = stored.findIndex(entry => entry !== null && entry.name === rule.name)
    if (storedIndex === -1) return []
    return [{
      key: ruleKey(index),
      kind: 'rule',
      label: rule.name,
      allowedResolutions: MAP_RESOLUTIONS,
      resolution: DEFAULT_RESOLUTION,
      storedIndex,
    }]
  })
}

function isIdenticalToStored (stored: ProxyRule[], rule: ProxyRule): boolean {
  const serialized = serializedRule(rule)
  return stored.some(entry => serializedRule(entry) === serialized)
}

function serializedRule (rule: ProxyRule): string {
  return JSON.stringify(exportedRule(rule, true))
}

function ruleWritesFor (
  stored: ProxyRule[],
  incoming: ProxyRule[],
  duplicates: ReviewDuplicate[],
  decisions: ImportDecisions,
): RuleWrite[] {
  return incoming.flatMap((rule, index) => {
    if (isIdenticalToStored(stored, rule)) return []
    const duplicate = duplicateOf(duplicates, ruleKey(index))
    if (!duplicate) return [{ rule, storedIndex: undefined }]
    if (resolutionFor(duplicate, decisions) !== 'useNew') return []
    return [{ rule, storedIndex: duplicate.storedIndex }]
  })
}

function withChosenProxy (write: RuleWrite, chosenProxyId: string | undefined, storedProxies: ProxyListItem[]): RuleWrite {
  if (chosenProxyId === undefined || write.rule.proxyId !== DIRECT_PROXY_ID) return write
  if (!isIdStored(storedProxies, chosenProxyId)) return write
  return { ...write, rule: { ...write.rule, proxyId: chosenProxyId } }
}

function applyRuleWrites (stored: ProxyRule[], writes: RuleWrite[]): ProxyRule[] {
  return writes.reduce<ProxyRule[]>((list, write) => {
    if (write.storedIndex === undefined) return [...list, write.rule]
    return list.map((entry, position) => position === write.storedIndex ? write.rule : entry)
  }, stored)
}

function mapDuplicates (
  kind: 'site' | 'keepAlive',
  stored: Record<string, unknown>,
  incoming: Record<string, unknown>,
  storedProxies: ProxyListItem[],
): ReviewDuplicate[] {
  return duplicateKeysOf(stored, incoming).map(targetKey => ({
    key: mapDuplicateKey(kind, targetKey),
    kind,
    label: kind === 'keepAlive' ? storedProxyLabel(storedProxies, targetKey) ?? targetKey : targetKey,
    allowedResolutions: MAP_RESOLUTIONS,
    resolution: DEFAULT_RESOLUTION,
  }))
}

function mapDuplicateKey (kind: 'site' | 'keepAlive', targetKey: string) {
  return `${kind}:${targetKey}`
}

function duplicateCount (duplicates: ReviewDuplicate[], kind: DuplicateKind) {
  return duplicates.filter(duplicate => duplicate.kind === kind).length
}

function totalOf (counts: AddCounts) {
  return Object.values(counts).reduce((sum, count) => sum + count, 0)
}

function resolutionFor (duplicate: ReviewDuplicate, decisions: ImportDecisions): DuplicateResolution {
  const chosen = decisions.duplicates[duplicate.key] ?? duplicate.resolution
  if (!duplicate.allowedResolutions.includes(chosen)) {
    throw new Error(`Duplicate ${duplicate.key} does not offer ${chosen}`)
  }
  return chosen
}

function duplicateOf (duplicates: ReviewDuplicate[], key: string) {
  return duplicates.find(duplicate => duplicate.key === key)
}

function applyProxies (
  storedProxies: ProxyListItem[],
  incoming: ProxyListItem[],
  duplicates: ReviewDuplicate[],
  decisions: ImportDecisions,
  copyIdFor: (index: number) => string,
): ProxyListItem[] {
  return incoming.reduce<ProxyListItem[]>((list, proxy, index) => {
    const duplicate = duplicateOf(duplicates, proxyKey(index))
    if (!duplicate) {
      const id = finalProxyId(storedProxies, proxy, index, decisions, copyIdFor)
      return applyImportedProxy(list, { proxy: { ...proxy, id }, copyId: copyIdFor(index) })
    }
    const choice = PROXY_CHOICES[resolutionFor(duplicate, decisions)]
    return applyImportedProxy(list, { proxy, duplicateIndex: duplicate.storedIndex, choice, copyId: copyIdFor(index) })
  }, storedProxies)
}

function applyMap<T>(
  kind: 'site' | 'keepAlive',
  stored: Record<string, T>,
  incoming: Record<string, T>,
  duplicates: ReviewDuplicate[],
  decisions: ImportDecisions,
): Record<string, T> {
  const replacedKeys = Object.keys(incoming).filter(key => {
    const duplicate = duplicateOf(duplicates, mapDuplicateKey(kind, key))
    return duplicate !== undefined && resolutionFor(duplicate, decisions) === 'useNew'
  })
  return mapAfterImport(stored, incoming, replacedKeys)
}

function skippedCount (kind: DuplicateKind, duplicates: ReviewDuplicate[], decisions: ImportDecisions) {
  return duplicates.filter(duplicate => duplicate.kind === kind && resolutionFor(duplicate, decisions) === 'keepExisting').length
}

function addedCounts (incoming: IncomingTargets, duplicates: ReviewDuplicate[], decisions: ImportDecisions): Omit<AddCounts, 'rules'> {
  return {
    proxies: (incoming.proxyList?.length ?? 0) - skippedCount('proxy', duplicates, decisions),
    keepAliveRules: Object.keys(incoming.keepAliveRules ?? {}).length - skippedCount('keepAlive', duplicates, decisions),
    siteOverrides: Object.keys(incoming.perWebsiteOverride ?? {}).length - skippedCount('site', duplicates, decisions),
  }
}
