import { jest } from '@jest/globals'

type Listener = (...args: unknown[]) => unknown

function createEvent () {
  const listeners: Listener[] = []
  const addListener: (fn: Listener, filter?: unknown) => void = fn => { listeners.push(fn) }
  const removeListener = (fn: Listener) => {
    const i = listeners.indexOf(fn)
    if (i >= 0) listeners.splice(i, 1)
  }
  const hasListener = (fn: Listener) => listeners.includes(fn)
  return { addListener, removeListener, hasListener, _listeners: listeners }
}

const onMessage = createEvent()

type ProxySettingDetails = { value: { mode?: string; pacScript?: { data: string } }; levelOfControl?: string }

const browser = {
    proxy: {
      onRequest: createEvent(),
      onError: createEvent(),
      settings: {
        get: jest.fn(async (): Promise<ProxySettingDetails> => ({ value: {}, levelOfControl: 'controlled_by_this_extension' })),
        set: jest.fn<(details: { value: { mode?: string; pacScript: { data: string } } }) => Promise<void>>(async () => {}),
        onChange: createEvent(),
      },
    },
    webRequest: {
      onAuthRequired: createEvent(),
      onBeforeRequest: createEvent(),
      onBeforeSendHeaders: createEvent(),
      onCompleted: createEvent(),
      onErrorOccurred: createEvent(),
    },
    storage: {
      local: {
        get: jest.fn<(keys?: unknown) => Promise<Record<string, unknown>>>(async () => ({})),
        set: jest.fn<(items: Record<string, unknown>) => Promise<void>>(async () => {}),
        remove: jest.fn<(key: string) => Promise<void>>(async () => {}),
      },
      sync: {
        get: jest.fn<(keys?: unknown) => Promise<Record<string, unknown>>>(async () => ({})),
        set: jest.fn<(items: Record<string, unknown>) => Promise<void>>(async () => {}),
        remove: jest.fn<(keys?: unknown) => Promise<void>>(async () => {}),
      },
      onChanged: createEvent(),
    },
    tabs: {
      get: jest.fn(async (id: number) => ({ id, url: '' }) as { id: number; url: string; discarded?: boolean }),
      query: jest.fn(async () => []),
      onUpdated: createEvent(),
      onActivated: createEvent(),
      onRemoved: createEvent(),
    },
    runtime: {
      onMessage,
      sendMessage: jest.fn(async (msg: unknown) => {
        for (const fn of onMessage._listeners) {
          const res = await fn(msg)
          if (res !== undefined) return res
        }
      }),
      getManifest: jest.fn(() => ({ name: 'GeoBypass', version: '0.1.0' })),
    },
    notifications: {
      create: jest.fn(),
      clear: jest.fn(async () => true),
    },
  }

Object.assign(global, { browser })

jest.mock('webextension-polyfill', () => ({ __esModule: true, default: browser, Proxy: {}, Tabs: {}, WebRequest: {} }))

export { browser }
