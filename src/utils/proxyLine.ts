import type { ProxyType } from '@customTypes/generic'

export type ProxyLineFields = {
  type: ProxyType;
  host: string;
  port: number;
  username: string;
  password: string;
}

export type ProxyLineResult =
  | { ok: true; fields: Partial<ProxyLineFields> }
  | { ok: false; problem: string }

const EMPTY_LINE_PROBLEM = 'Paste or type a proxy line first.'
const UNKNOWN_SCHEME_PROBLEM = 'The scheme must be http, socks, or socks5.'
const EMPTY_HOST_PROBLEM = 'The line has no host name or address.'
const MISSING_PORT_PROBLEM = 'The line has no port. Put it after the host, such as :8080.'
const PORT_RANGE_PROBLEM = 'The port must be a number from 1 to 65535.'
const NOT_A_PROXY_LINE_PROBLEM = 'This is not a proxy line. Use scheme://user:pass@host:port, user:pass@host:port, host:port, or host:port:user:pass.'
const BAD_CREDENTIAL_PROBLEM = 'The user name or password has a percent sign that is not a valid escape.'

const SCHEME_TYPES = new Map<string, ProxyType>([
  ['http', 'http'],
  ['socks', 'socks'],
  ['socks5', 'socks'],
])
const SCHEME_SEPARATOR = '://'
const PARSING_SCHEME = 'proxy-line'
const MIN_PORT = 1
const MAX_PORT = 65535
const DIGITS_ONLY = /^\d+$/
const TRAILING_PORT = /:(\d+)(?=[/?#]|$)/
const BRACKETED_HOST = /^\[(.*)\]$/

type Problem = { ok: false; problem: string }

function problem (text: string): Problem {
  return { ok: false, problem: text }
}

export function parseProxyLine (line: string): ProxyLineResult {
  const text = line.trim()
  if (text === '') return problem(EMPTY_LINE_PROBLEM)
  if (text.includes(SCHEME_SEPARATOR)) return parseSchemeForm(text)
  return parseBareForm(text)
}

function parseSchemeForm (text: string): ProxyLineResult {
  const separatorAt = text.indexOf(SCHEME_SEPARATOR)
  const type = SCHEME_TYPES.get(text.slice(0, separatorAt).toLowerCase())
  if (type === undefined) return problem(UNKNOWN_SCHEME_PROBLEM)
  const url = parseUrl(`${PARSING_SCHEME}${SCHEME_SEPARATOR}${text.slice(separatorAt + SCHEME_SEPARATOR.length)}`)
  if (url === undefined) return problem(unparsableUrlProblem(text))
  const host = url.hostname.replace(BRACKETED_HOST, '$1')
  if (host === '') return problem(EMPTY_HOST_PROBLEM)
  if (url.port === '') return problem(MISSING_PORT_PROBLEM)
  const port = Number(url.port)
  if (!isPortInRange(port)) return problem(PORT_RANGE_PROBLEM)
  const username = decodedCredential(url.username)
  const password = decodedCredential(url.password)
  if (username === undefined || password === undefined) return problem(BAD_CREDENTIAL_PROBLEM)
  return {
    ok: true,
    fields: { type, host, port, ...nonEmptyCredentials({ username, password }) },
  }
}

function parseUrl (text: string): URL | undefined {
  try {
    return new URL(text)
  } catch {
    return undefined
  }
}

function unparsableUrlProblem (text: string): string {
  const match = TRAILING_PORT.exec(text)
  if (match !== null && !isPortInRange(Number(match[1]))) return PORT_RANGE_PROBLEM
  return hasEmptyHost(text) ? EMPTY_HOST_PROBLEM : NOT_A_PROXY_LINE_PROBLEM
}

function hasEmptyHost (text: string): boolean {
  const afterScheme = text.slice(text.indexOf(SCHEME_SEPARATOR) + SCHEME_SEPARATOR.length)
  const authority = afterScheme.split(/[/?#]/)[0]
  return authority.slice(authority.lastIndexOf('@') + 1).startsWith(':')
}

function decodedCredential (text: string): string | undefined {
  try {
    return decodeURIComponent(text)
  } catch {
    return undefined
  }
}

function parseBareForm (text: string): ProxyLineResult {
  if (isFourFieldForm(text)) {
    const [host, portText, username, password] = text.split(':')
    return hostAndPortResult(host, portText, { username, password })
  }
  const at = text.lastIndexOf('@')
  const userInfo = at === -1 ? undefined : parseUserInfo(text.slice(0, at))
  const hostPort = parseHostPort(at === -1 ? text : text.slice(at + 1))
  if (!hostPort.ok) return hostPort
  return hostAndPortResult(hostPort.host, hostPort.portText, userInfo ?? {})
}

function isFourFieldForm (text: string): boolean {
  return !text.includes('@') && !text.includes('[') && text.split(':').length === 4
}

function parseUserInfo (userInfo: string): { username: string; password?: string } {
  const colon = userInfo.indexOf(':')
  if (colon === -1) return { username: userInfo }
  return { username: userInfo.slice(0, colon), password: userInfo.slice(colon + 1) }
}

type HostPort = { ok: true; host: string; portText: string } | Problem

function parseHostPort (hostPort: string): HostPort {
  if (hostPort.startsWith('[')) return parseBracketedHostPort(hostPort)
  const parts = hostPort.split(':')
  if (parts.length === 1) return problem(MISSING_PORT_PROBLEM)
  if (parts.length !== 2) return problem(NOT_A_PROXY_LINE_PROBLEM)
  return { ok: true, host: parts[0], portText: parts[1] }
}

function parseBracketedHostPort (hostPort: string): HostPort {
  const close = hostPort.indexOf(']')
  if (close === -1) return problem(NOT_A_PROXY_LINE_PROBLEM)
  const rest = hostPort.slice(close + 1)
  if (rest === '') return problem(MISSING_PORT_PROBLEM)
  if (!rest.startsWith(':')) return problem(NOT_A_PROXY_LINE_PROBLEM)
  return { ok: true, host: hostPort.slice(1, close), portText: rest.slice(1) }
}

function hostAndPortResult (
  host: string,
  portText: string,
  credentials: { username?: string; password?: string },
): ProxyLineResult {
  if (host === '') return problem(EMPTY_HOST_PROBLEM)
  if (portText === '') return problem(MISSING_PORT_PROBLEM)
  const port = DIGITS_ONLY.test(portText) ? Number(portText) : NaN
  if (!isPortInRange(port)) return problem(PORT_RANGE_PROBLEM)
  return {
    ok: true,
    fields: { host, port, ...nonEmptyCredentials(credentials) },
  }
}

function nonEmptyCredentials (credentials: { username?: string; password?: string }): Partial<ProxyLineFields> {
  return {
    ...(credentials.username ? { username: credentials.username } : {}),
    ...(credentials.password ? { password: credentials.password } : {}),
  }
}

function isPortInRange (port: number): boolean {
  return Number.isInteger(port) && port >= MIN_PORT && port <= MAX_PORT
}
