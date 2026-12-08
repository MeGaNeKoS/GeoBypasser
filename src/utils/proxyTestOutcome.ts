import type { ProxyTestResult } from '@customTypes/proxy'
import type { LoginFailureKind } from '@utils/proxyLoginFailures'

export type ProxyTestOutcome =
  | { state: 'idle' }
  | { state: 'busy' }
  | { state: 'finished'; result: ProxyTestResult }

export type ProxyTestPanel =
  | { kind: 'idle' }
  | { kind: 'busy' }
  | { kind: 'connected'; proxy: string }
  | { kind: 'failed'; reason: string }

const NO_RESPONSE_REASON = 'no response through this proxy.'
const TIMEOUT_ERROR_NAME = 'AbortError'
const REFUSED_REASON = 'the proxy refused the connection: the address is not allowed or the login is wrong.'
const UNREACHABLE_REASON = 'the proxy could not be reached.'
const TUNNEL_REFUSED_REASON = 'the proxy would not open a connection to this address.'
const REJECTED_LOGIN_REASON = 'the proxy rejected the username or password.'
const MISSING_LOGIN_REASON = 'the proxy asked for a login and none is saved.'

const REASON_BY_LOGIN_FAILURE: Record<LoginFailureKind, string> = {
  rejected: REJECTED_LOGIN_REASON,
  missing: MISSING_LOGIN_REASON,
}

const REASON_BY_ERROR_CODE: Record<string, string> = {
  NS_ERROR_PROXY_FORBIDDEN: REFUSED_REASON,
  NS_ERROR_PROXY_CONNECTION_REFUSED: UNREACHABLE_REASON,
  'net::ERR_PROXY_CONNECTION_FAILED': UNREACHABLE_REASON,
  'net::ERR_TUNNEL_CONNECTION_FAILED': TUNNEL_REFUSED_REASON,
}

export function proxyTestPanelOf (outcome: ProxyTestOutcome): ProxyTestPanel {
  if (outcome.state === 'idle') return { kind: 'idle' }
  if (outcome.state === 'busy') return { kind: 'busy' }
  const { result } = outcome
  return result.success
    ? { kind: 'connected', proxy: result.proxy }
    : { kind: 'failed', reason: result.error }
}

export function testFailureReason (thrown: unknown, errorCode?: string, loginFailure?: LoginFailureKind): string {
  if (loginFailure !== undefined) return REASON_BY_LOGIN_FAILURE[loginFailure]
  if (thrown instanceof Error && thrown.name === TIMEOUT_ERROR_NAME) return thrown.message
  return (errorCode !== undefined && REASON_BY_ERROR_CODE[errorCode]) || NO_RESPONSE_REASON
}
