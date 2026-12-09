// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { api, ApiError } from './api/client'
import type { HealthResponse, InstrumentDetailResponse, InstrumentMembershipResponse, PriceDto } from './api/types'
import { config } from './config'

const now = '2026-01-01T00:00:00Z'
const rows: PriceDto[] = ['MOCK00001', 'MOCK00002'].map(instrumentId => ({
  sourceId: 'mock-a', instrumentId, price: 10, currency: 'USD',
  sourceUpdatedAtUtc: now, receivedAtUtc: now, sourceRevision: 1, sourceStatus: 'Live',
}))
const health: HealthResponse = {
  status: 'ok', serverTimeUtc: now, startedAtUtc: now, mockMode: true, adminEnabled: false,
  sources: { total: 0, live: 0, initializing: 0, recovering: 0, stale: 0, disconnected: 0 },
  checkpoint: {
    enabled: false, loadedFrom: null, loadedSavedAtUtc: null, loadedRecordCount: null, loadWarnings: [],
    saveInProgress: false, lastAttemptAtUtc: null, lastSuccessAtUtc: null, lastSuccessRecordCount: null,
    lastSuccessBytes: null, lastSuccessDurationMs: null, lastErrorAtUtc: null, lastError: null, consecutiveFailures: 0,
  },
}
const detail = (instrumentId = rows[0]!.instrumentId): InstrumentDetailResponse => ({
  instrumentId, serverTimeUtc: now, page: 1, pageSize: 10, totalCount: 0, totalPages: 0, observations: [],
})
const memberships = (instrumentId = rows[0]!.instrumentId): InstrumentMembershipResponse => ({
  instrumentId, serverTimeUtc: now, sourceId: 'demo-composition', sourceStatus: 'Disconnected',
  lastSuccessfulValidationAtUtc: null, lastError: null, page: 1, pageSize: 10,
  totalCount: 0, totalPages: 0, items: [],
})
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

let container: HTMLDivElement
let root: Root
let captures: Map<Element, number>
const find = <T extends Element = HTMLElement,>(selector: string) => {
  const element = container.querySelector<T>(selector)
  if (!element) throw new Error(`Missing element: ${selector}`)
  return element
}
const button = (text: string) => {
  const element = [...container.querySelectorAll('button')].find(item => item.textContent?.trim() === text)
  if (!element) throw new Error(`Missing button: ${text}`)
  return element
}
const click = async (element: HTMLElement) => { await act(() => element.click()) }
const key = async (element: HTMLElement, value: string) => {
  await act(() => element.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true })))
}
const pointer = async (element: HTMLElement, type: string, x: number) => {
  await act(() => element.dispatchEvent(new PointerEvent(type, {
    pointerId: 1, isPrimary: true, button: 0, clientX: x, bubbles: true,
  })))
}
const resizeHandle = (label: string) => find<HTMLButtonElement>(`[aria-label="Resize ${label} column"]`)
const close = () => find<HTMLButtonElement>('[aria-label="Close instrument explorer"]')
const priceRow = (index = 0) => find<HTMLTableRowElement>(`.grid-prices tbody tr[data-index="${index}"]`)
const columnWidth = (id: string) => find<HTMLTableColElement>(`col[data-column-id="${id}"]`).style.width
const tick = async () => { await act(() => vi.advanceTimersByTimeAsync(config.pollIntervalMs)) }

beforeEach(async () => {
  vi.useFakeTimers()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  captures = new Map()
  Object.defineProperties(HTMLElement.prototype, {
    setPointerCapture: { configurable: true, value: function (id: number) { captures.set(this, id) } },
    hasPointerCapture: { configurable: true, value: function (id: number) { return captures.get(this) === id } },
    releasePointerCapture: { configurable: true, value: function () { captures.delete(this) } },
  })
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 120, 21))
  vi.spyOn(api, 'health').mockResolvedValue(health)
  vi.spyOn(api, 'sources').mockResolvedValue({ serverTimeUtc: now, sources: [] })
  vi.spyOn(api, 'prices').mockImplementation(async query => ({
    serverTimeUtc: now, page: query.page, pageSize: query.pageSize,
    totalCount: 250, totalPages: Math.ceil(250 / query.pageSize), items: rows, sources: [],
  }))
  vi.spyOn(api, 'instrument').mockImplementation(async id => detail(id))
  vi.spyOn(api, 'memberships').mockImplementation(async id => memberships(id))
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(() => root.render(<App />))
})
afterEach(async () => {
  await act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('Instrument Explorer close', () => {
  it('opens, closes with focus returned and no highlight, then reopens the same instrument', async () => {
    expect(container.querySelector('.instrument-explorer')).toBeNull()
    const row = priceRow()
    await key(row, 'Enter')
    expect(close()).toBeTruthy()
    expect(row.getAttribute('aria-selected')).toBe('true')
    close().focus()
    await click(close())
    expect(document.activeElement).toBe(row)
    expect(container.querySelector('.instrument-explorer')).toBeNull()
    expect(container.querySelector('.is-selected')).toBeNull()
    const priceCalls = vi.mocked(api.prices).mock.calls.length
    await click(row)
    expect(close()).toBeTruthy()
    expect(api.instrument).toHaveBeenCalledTimes(2)
    expect(api.prices).toHaveBeenCalledTimes(priceCalls)
    await key(row, 'ArrowDown')
    expect(priceRow(1).getAttribute('aria-selected')).toBe('true')
    await key(priceRow(1), 'Escape')
    expect(container.querySelector('.instrument-explorer')).toBeNull()
  })

  it('aborts both loading requests and a late response cannot reopen the panel', async () => {
    const oldDetail = deferred<InstrumentDetailResponse>()
    const oldMemberships = deferred<InstrumentMembershipResponse>()
    vi.mocked(api.instrument).mockReturnValueOnce(oldDetail.promise)
    vi.mocked(api.memberships).mockReturnValueOnce(oldMemberships.promise)
    await click(priceRow())
    expect(container.textContent).toContain('Loading instrument detail')
    const signal = vi.mocked(api.instrument).mock.calls[0]![3]
    expect(vi.mocked(api.memberships).mock.calls[0]![3]).toBe(signal)
    await click(close())
    expect(signal.aborted).toBe(true)
    await act(() => {
      oldMemberships.resolve({ ...memberships(), lastError: 'OBSOLETE' })
      oldDetail.resolve(detail())
    })
    expect(container.querySelector('.instrument-explorer')).toBeNull()
    await click(priceRow())
    expect(container.textContent).not.toContain('OBSOLETE')
    expect(close()).toBeTruthy()
    await click(priceRow(1))
    expect(find('#instrument-explorer-title').textContent).toContain('MOCK00002')
  })

  it('does not let a response from before Close overwrite a reopened same-ID panel', async () => {
    const old = deferred<InstrumentMembershipResponse>()
    vi.mocked(api.memberships).mockReturnValueOnce(old.promise)
    await click(priceRow())
    await click(close())
    await click(priceRow())
    await act(() => old.resolve({ ...memberships(), lastError: 'OBSOLETE' }))
    expect(container.textContent).not.toContain('OBSOLETE')
    expect(close()).toBeTruthy()
  })

  it('discards an old success after switching away and back without closing', async () => {
    const old = deferred<InstrumentMembershipResponse>()
    vi.mocked(api.memberships).mockReturnValueOnce(old.promise)
    await click(priceRow())
    const signal = vi.mocked(api.memberships).mock.calls[0]![3]
    await click(priceRow(1))
    await click(priceRow())
    await act(() => old.resolve({ ...memberships(), lastError: 'OBSOLETE' }))
    expect(signal.aborted).toBe(true)
    expect(container.textContent).not.toContain('OBSOLETE')
  })

  it('allows closing error, empty and cached/disconnected content without resuming prices', async () => {
    await click(button('Pause updates'))
    vi.mocked(api.instrument).mockRejectedValueOnce(new Error('Fixture failure'))
    await click(priceRow())
    expect(container.textContent).toContain('Fixture failure')
    await click(close())
    await click(priceRow())
    expect(container.textContent).toContain('No spot observations')
    vi.mocked(api.health).mockRejectedValue(new ApiError('unreachable', 'offline'))
    vi.mocked(api.sources).mockRejectedValue(new ApiError('unreachable', 'offline'))
    const priceCalls = vi.mocked(api.prices).mock.calls.length
    await tick()
    expect(container.textContent).toContain('BACKEND DISCONNECTED')
    await click(close())
    expect(container.querySelector('.instrument-explorer')).toBeNull()
    expect(button('Resume').getAttribute('aria-pressed')).toBe('true')
    await tick()
    expect(api.prices).toHaveBeenCalledTimes(priceCalls)
    expect(api.health).toHaveBeenCalledTimes(3)
  })

  it('keeps the same panel mounted while switching A to B and never shows A data as B', async () => {
    vi.mocked(api.memberships).mockImplementation(async id => ({ ...memberships(id), lastError: `DATA-${id}` }))
    await click(priceRow())
    const panel = find('.instrument-explorer')
    expect(container.textContent).toContain('DATA-MOCK00001')
    const b = deferred<InstrumentMembershipResponse>()
    vi.mocked(api.memberships).mockReturnValueOnce(b.promise)
    await click(priceRow(1))
    expect(find('.instrument-explorer')).toBe(panel)
    expect(find('#instrument-explorer-title').textContent).toContain('MOCK00002')
    expect(priceRow(1).getAttribute('aria-selected')).toBe('true')
    expect(priceRow().getAttribute('aria-selected')).toBe('false')
    expect(panel.getAttribute('aria-busy')).toBe('true')
    expect(container.textContent).toContain('Loading instrument detail')
    expect(container.textContent).not.toContain('DATA-MOCK00001')
    expect(close().disabled).toBe(false)
    expect(panel.contains(document.activeElement)).toBe(false)
    await act(() => b.resolve({ ...memberships('MOCK00002'), lastError: 'DATA-MOCK00002' }))
    expect(find('.instrument-explorer')).toBe(panel)
    expect(container.textContent).toContain('DATA-MOCK00002')
    const back = deferred<InstrumentMembershipResponse>()
    vi.mocked(api.memberships).mockReturnValueOnce(back.promise)
    await click(priceRow())
    expect(container.textContent).toContain('Loading instrument detail')
    expect(container.textContent).not.toContain('DATA-MOCK00001')
    expect(container.textContent).not.toContain('DATA-MOCK00002')
    await act(() => back.resolve({ ...memberships(), lastError: 'FRESH-A' }))
    expect(find('.instrument-explorer')).toBe(panel)
    expect(container.textContent).toContain('FRESH-A')
  })

  it('ignores late A/B responses after rapid A to B to C, and Close during C loading stays closed', async () => {
    const extra = { ...rows[0]!, instrumentId: 'MOCK00003' }
    vi.mocked(api.prices).mockImplementation(async query => ({
      serverTimeUtc: now, page: query.page, pageSize: query.pageSize,
      totalCount: 3, totalPages: 1, items: [...rows, extra], sources: [],
    }))
    await tick()
    const pending = ['A', 'B', 'C'].map(() => deferred<InstrumentMembershipResponse>())
    for (const item of pending) vi.mocked(api.memberships).mockReturnValueOnce(item.promise)
    await click(priceRow())
    const panel = find('.instrument-explorer')
    await click(priceRow(1))
    await click(priceRow(2))
    expect(find('.instrument-explorer')).toBe(panel)
    const signals = vi.mocked(api.memberships).mock.calls.map(call => call[3])
    expect(signals.map(signal => signal.aborted)).toEqual([true, true, false])
    await act(() => {
      pending[0]!.resolve({ ...memberships(), lastError: 'LATE-A' })
      pending[1]!.resolve({ ...memberships('MOCK00002'), lastError: 'LATE-B' })
    })
    expect(find('#instrument-explorer-title').textContent).toContain('MOCK00003')
    expect(container.textContent).toContain('Loading instrument detail')
    expect(container.textContent).not.toMatch(/LATE-[AB]/)
    await click(close())
    expect(signals[2]!.aborted).toBe(true)
    await act(() => pending[2]!.resolve({ ...memberships('MOCK00003'), lastError: 'LATE-C' }))
    expect(container.querySelector('.instrument-explorer')).toBeNull()
    expect(container.querySelector('.is-selected')).toBeNull()
    await click(priceRow(2))
    expect(find('#instrument-explorer-title').textContent).toContain('MOCK00003')
    expect(container.textContent).not.toContain('LATE-C')
    expect(close().disabled).toBe(false)
  })

  it('returns focus to the grid when the original trigger is unavailable', async () => {
    await click(priceRow())
    const trigger = priceRow()
    trigger.remove()
    await click(close())
    expect(document.activeElement).toBe(find('[aria-label="Prices grid"]'))
    find('tbody').prepend(trigger)
  })
})

describe('Prices column widths', () => {
  it('resizes sortable and non-sortable columns without sorting, selecting or requesting data', async () => {
    const calls = vi.mocked(api.prices).mock.calls.length
    expect(container.querySelectorAll('.column-resize')).toHaveLength(9)
    const handle = resizeHandle('PRICE')
    await pointer(handle, 'pointerdown', 100)
    await pointer(handle, 'pointermove', 180)
    expect(columnWidth('price')).toBe('calc(200px)')
    await pointer(handle, 'pointerup', 180)
    await click(handle)
    expect(captures.size).toBe(0)
    expect(find('th[data-column-id="sourceId"]').getAttribute('aria-sort')).toBe('ascending')
    expect(container.querySelector('.is-selected')).toBeNull()
    expect(api.prices).toHaveBeenCalledTimes(calls)
    await key(resizeHandle('STATUS'), 'ArrowRight')
    expect(columnWidth('status')).toBe('calc(130px)')
    await click(find('th[data-column-id="price"] .sort-header'))
    expect(vi.mocked(api.prices).mock.lastCall?.[0]).toMatchObject({ sortBy: 'price', sortDirection: 'asc' })
    expect(columnWidth('price')).toBe('calc(200px)')
    await click(find('th[data-column-id="price"] .sort-header'))
    expect(vi.mocked(api.prices).mock.lastCall?.[0].sortDirection).toBe('desc')
  })

  it('retains widths across polling, filters, pages and hide/show; reset only restores widths', async () => {
    await key(resizeHandle('SOURCE TIME'), 'ArrowRight')
    await key(resizeHandle('PRICE'), 'ArrowRight')
    vi.mocked(api.prices).mockResolvedValueOnce({
      serverTimeUtc: now, page: 1, pageSize: 100, totalCount: 250, totalPages: 3,
      items: rows.map(row => ({ ...row, price: 15 })), sources: [],
    })
    await tick()
    expect(find('.grid-prices .price').textContent).toBe('15')
    expect(columnWidth('sourceTime')).toBe('calc(130px)')
    await click(button('Pause updates'))
    await act(() => {
      const select = find<HTMLSelectElement>('#status-filter')
      select.value = 'Live'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await click(find('th[data-column-id="price"] .sort-header'))
    await click(find<HTMLButtonElement>('[aria-label="Next page"]'))
    const checkboxes = [...container.querySelectorAll<HTMLInputElement>('.columns-options input')]
    await click(checkboxes[0]!)
    expect(container.querySelector('col[data-column-id="sourceTime"]')).toBeNull()
    await click(checkboxes[0]!)
    expect(columnWidth('sourceTime')).toBe('calc(130px)')
    await click(checkboxes[1]!)
    await click(priceRow())
    const query = vi.mocked(api.prices).mock.lastCall?.[0]
    const calls = vi.mocked(api.prices).mock.calls.length
    await click(close())
    expect(vi.mocked(api.prices).mock.lastCall?.[0]).toEqual(query)
    expect(columnWidth('price')).toBe('calc(130px)')
    await click(priceRow())
    const detailCalls = vi.mocked(api.instrument).mock.calls.length
    await click(button('RESET COLUMN WIDTHS'))
    expect(columnWidth('price')).toBe('calc(14ch + 16px)')
    expect(columnWidth('sourceTime')).toBe('calc(12ch + 16px)')
    expect(checkboxes[1]!.checked).toBe(false)
    expect(find<HTMLSelectElement>('#status-filter').value).toBe('Live')
    expect(button('Resume').getAttribute('aria-pressed')).toBe('true')
    expect(find('th[data-column-id="price"]').getAttribute('aria-sort')).toBe('ascending')
    expect(query).toMatchObject({ page: 2, sourceStatus: 'Live', sortBy: 'price' })
    expect(api.prices).toHaveBeenCalledTimes(calls)
    expect(api.instrument).toHaveBeenCalledTimes(detailCalls)
    expect(priceRow().getAttribute('aria-selected')).toBe('true')
    expect(close()).toBeTruthy()
  })

  it('clamps at minimum width and cleans up cancellation, lost capture and unmount', async () => {
    const handle = resizeHandle('PRICE')
    await pointer(handle, 'pointerdown', 100)
    await pointer(handle, 'pointermove', -1000)
    expect(columnWidth('price')).toBe('calc(70px)')
    await pointer(handle, 'pointercancel', -1000)
    await pointer(handle, 'pointermove', 800)
    await key(handle, 'ArrowLeft')
    expect(columnWidth('price')).toBe('calc(70px)')
    expect(captures.size).toBe(0)
    expect(handle.classList.contains('is-resizing')).toBe(false)
    await pointer(handle, 'pointerdown', 100)
    await pointer(handle, 'lostpointercapture', 100)
    expect(captures.size).toBe(0)
    await pointer(handle, 'pointerdown', 100)
    await act(() => root.render(null))
    expect(captures.size).toBe(0)
    expect(vi.mocked(api.instrument).mock.calls).toHaveLength(0)
  })
})
