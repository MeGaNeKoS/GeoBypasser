export type LoginFailureKind = 'rejected' | 'missing'

const failuresByProxy = new Map<string, LoginFailureKind>()

function proxyKey (host: string, port: number): string {
  return JSON.stringify([host.trim(), port])
}

export function recordLoginFailure (host: string, port: number, kind: LoginFailureKind): void {
  failuresByProxy.set(proxyKey(host, port), kind)
}

export function takeLoginFailure (host: string, port: number): LoginFailureKind | undefined {
  const key = proxyKey(host, port)
  const kind = failuresByProxy.get(key)
  failuresByProxy.delete(key)
  return kind
}

export function forgetLoginFailure (host: string, port: number): void {
  failuresByProxy.delete(proxyKey(host, port))
}
