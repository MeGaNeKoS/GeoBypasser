import type { ProxyListItem } from '@customTypes/proxy'
import type { WebRequest } from 'webextension-polyfill'
import { APP_NAME } from '@constant/defaults'
import { getProxyTypeByChallenger } from '@utils/proxy'
import { recordLoginFailure, type LoginFailureKind } from '@utils/proxyLoginFailures'

export type AuthChallenge = Pick<WebRequest.OnAuthRequiredDetailsType, 'isProxy' | 'challenger' | 'requestId'>

export type ProxyAuthResponse = {
  authCredentials?: { username: string; password: string };
  cancel?: true;
}

export const MAX_TRACKED_AUTH_REQUESTS = 500

export type AnsweredAuthRequests = {
  has: (requestId: string) => boolean;
  add: (requestId: string) => void;
}

export function createAnsweredAuthRequests (): AnsweredAuthRequests {
  const requestIds = new Set<string>()
  return {
    has: requestId => requestIds.has(requestId),
    add: requestId => {
      requestIds.add(requestId)
      if (requestIds.size <= MAX_TRACKED_AUTH_REQUESTS) return
      const oldest = requestIds.values().next().value
      if (oldest !== undefined) requestIds.delete(oldest)
    },
  }
}

function loginFailureKindOf (username: string | undefined, password: string | undefined): LoginFailureKind {
  return username || password ? 'rejected' : 'missing'
}

export function answerProxyAuth (
  details: AuthChallenge,
  proxyList: ProxyListItem[],
  answered: AnsweredAuthRequests,
): ProxyAuthResponse {
  console.debug(`[${APP_NAME}BG] Auth required detected:`, details)

  const proxy = details.isProxy
    ? getProxyTypeByChallenger(details.challenger.host, details.challenger.port, proxyList)
    : undefined
  if (!proxy) {
    console.debug(
      `[${APP_NAME}BG] Auth required for ${details.challenger.host}:${details.challenger.port} - no proxy credentials apply.`)
    return {}
  }

  if (answered.has(details.requestId)) {
    recordLoginFailure(proxy.host, proxy.port, loginFailureKindOf(proxy.username, proxy.password))
    console.debug(`[${APP_NAME}BG] Proxy ${proxy.host}:${proxy.port} challenged the same request again - cancelled.`)
    return { cancel: true }
  }

  answered.add(details.requestId)
  console.debug(
    `[${APP_NAME}BG] Auth required for ${proxy.host}:${proxy.port} - providing proxy credentials.`)
  return { authCredentials: { username: proxy.username || '', password: proxy.password || '' } }
}

export type ProxyListReady = <R>(use: (proxyList: ProxyListItem[]) => R) => Promise<R>

export function answerProxyAuthWhenReady (
  details: AuthChallenge,
  proxyListReady: ProxyListReady,
  answered: AnsweredAuthRequests,
): Promise<ProxyAuthResponse> {
  return proxyListReady(proxyList => answerProxyAuth(details, proxyList, answered)).catch(error => {
    console.error(`[${APP_NAME}BG] Auth challenge answered without credentials, the stored proxy list did not load:`, error)
    return {}
  })
}
