import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { PriceDto } from '../api/types'
import type { PriceSortField } from '../api/client'
import { priceColumns, type ColumnWidths, type GridSort, type PriceColumnId, type TechnicalColumns } from '../lib/grid'
import { rowKey, type Flash } from '../lib/flash'
import { formatPrice, formatUtcTimeMs } from '../lib/format'
import { BACKEND_UNREACHABLE_INFO, statusInfo } from '../lib/status'
import { StatusBadge } from './StatusBadge'

const PAGE_STEP = 10

interface PricesTableProps {
  items: readonly PriceDto[]
  /** sourceId → priceDecimals；未知來源顯示原值。 */
  sourceDecimals: ReadonlyMap<string, number>
  flashes: ReadonlyMap<string, Flash>
  backendDown: boolean
  selectedKey: string | null
  onSelect: (key: string | null, trigger?: HTMLTableRowElement) => void
  /** items 為空時顯示嘅說明（loading／empty／error）。 */
  emptyMessage: ReactNode
  sort: GridSort
  onSort: (field: PriceSortField) => void
  columns: TechnicalColumns
  columnWidths: ColumnWidths
  onColumnWidth: (id: PriceColumnId, width: number) => void
}

export function PricesTable({
  items,
  sourceDecimals,
  flashes,
  backendDown,
  selectedKey,
  onSelect,
  emptyMessage,
  sort,
  onSort,
  columns,
  columnWidths,
  onColumnWidth,
}: PricesTableProps) {
  const bodyRef = useRef<HTMLTableSectionElement>(null)
  const drag = useRef<{ element: HTMLButtonElement; pointerId: number; x: number; width: number } | null>(null)
  const [resizing, setResizing] = useState<PriceColumnId | null>(null)
  const releaseCapture = () => {
    const active = drag.current
    drag.current = null
    if (active?.element.hasPointerCapture(active.pointerId)) {
      active.element.releasePointerCapture(active.pointerId)
    }
  }
  useEffect(() => () => releaseCapture(), [])

  const endResize = () => {
    releaseCapture()
    setResizing(null)
  }
  const visibleColumns = priceColumns.filter(column => !('visibility' in column) || columns[column.visibility])
  const widthStyle = (column: typeof priceColumns[number]) =>
    columnWidths[column.id] === undefined ? `${column.ch}ch + 16px` : `${columnWidths[column.id]}px`
  const keys = items.map((row) => rowKey(row.sourceId, row.instrumentId))
  // roving tabindex：整個 table 只有一個 tab stop（已選取嘅 row，否則第一行）。
  const tabStopKey = selectedKey !== null && keys.includes(selectedKey) ? selectedKey : (keys[0] ?? null)
  const columnCount = visibleColumns.length + 1

  const moveTo = (index: number) => {
    const key = keys[index]
    if (key === undefined) {
      return
    }

    const row = bodyRef.current?.querySelector<HTMLTableRowElement>(`tr[data-index="${index}"]`)
    row?.focus()
    onSelect(key, row ?? undefined)
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, index: number) => {
    const last = keys.length - 1
    switch (event.key) {
      case 'ArrowDown':
        moveTo(Math.min(index + 1, last))
        break
      case 'ArrowUp':
        moveTo(Math.max(index - 1, 0))
        break
      case 'PageDown':
        moveTo(Math.min(index + PAGE_STEP, last))
        break
      case 'PageUp':
        moveTo(Math.max(index - PAGE_STEP, 0))
        break
      case 'Home':
        moveTo(0)
        break
      case 'End':
        moveTo(last)
        break
      case 'Enter':
      case ' ': {
        const key = keys[index]
        if (key !== undefined) {
          onSelect(key, event.currentTarget)
        }
        break
      }
      case 'Escape':
        onSelect(null)
        break
      default:
        return
    }

    event.preventDefault()
  }

  return (
    <table className="grid grid-prices"
      style={{ width: `max(100%, 1000px, calc(${visibleColumns.map(widthStyle).join(' + ')}))` }}>
      <colgroup>
        {visibleColumns.map(column => <col key={column.id} data-column-id={column.id}
          style={{ width: `calc(${widthStyle(column)})` }} />)}
        <col />
      </colgroup>
      <thead>
        <tr>
          {visibleColumns.map(column => {
            const field = 'sort' in column ? column.sort : null
            return (
              <th key={column.id} scope="col" data-column-id={column.id}
                className={'className' in column ? column.className : undefined}
                aria-sort={field ? sort.field === field ? sort.direction === 'asc' ? 'ascending' : 'descending' : 'none' : undefined}>
                {field ? <button type="button" className="sort-header" onClick={() => onSort(field)}>
                  {column.label} <span aria-hidden="true">{sort.field === field ? sort.direction === 'asc' ? '▲' : '▼' : '↕'}</span>
                </button> : column.id === 'change' ? <>
                  <span className="sr-only">Change since the previous screen</span>
                  <span aria-hidden="true">CHG</span>
                </> : column.label}
                <button type="button"
                  className={`column-resize${resizing === column.id ? ' is-resizing' : ''}`}
                  aria-label={`Resize ${column.label} column`}
                  title="Drag or use Left/Right arrow keys to resize"
                  onClick={event => event.stopPropagation()}
                  onPointerDown={event => {
                    if (event.button !== 0 || !event.isPrimary) return
                    event.preventDefault()
                    event.stopPropagation()
                    releaseCapture()
                    const element = event.currentTarget
                    drag.current = { element, pointerId: event.pointerId, x: event.clientX,
                      width: element.closest('th')!.getBoundingClientRect().width }
                    element.setPointerCapture(event.pointerId)
                    setResizing(column.id)
                  }}
                  onPointerMove={event => {
                    const active = drag.current
                    if (active?.element !== event.currentTarget || active.pointerId !== event.pointerId) return
                    onColumnWidth(column.id, Math.max(column.min, Math.round(active.width + event.clientX - active.x)))
                  }}
                  onPointerUp={endResize}
                  onPointerCancel={endResize}
                  onLostPointerCapture={endResize}
                  onKeyDown={event => {
                    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
                    event.preventDefault()
                    event.stopPropagation()
                    const width = columnWidths[column.id] ?? event.currentTarget.closest('th')!.getBoundingClientRect().width
                    onColumnWidth(column.id, Math.max(column.min, Math.round(width + (event.key === 'ArrowRight' ? 10 : -10))))
                  }}
                />
              </th>
            )
          })}
          <th scope="col" aria-hidden="true" />
        </tr>
      </thead>
      <tbody ref={bodyRef}>
        {items.length === 0 ? (
          <tr>
            <td colSpan={columnCount} className="empty">
              {emptyMessage}
            </td>
          </tr>
        ) : (
          items.map((row, index) => {
            const key = keys[index] ?? ''
            const flash = flashes.get(key)
            const selected = key === selectedKey
            const info = statusInfo(row.sourceStatus)
            const price = formatPrice(row.price, sourceDecimals.get(row.sourceId))

            return (
              <tr
                key={key}
                data-index={index}
                tabIndex={key === tabStopKey ? 0 : -1}
                aria-selected={selected}
                className={selected ? 'is-selected' : undefined}
                onClick={event => onSelect(key, event.currentTarget)}
                onKeyDown={(event) => handleKeyDown(event, index)}
              >
                <td>
                  {row.sourceId}
                  {row.isSynthetic ? <span className="badge badge-synthetic badge-inline">SYNTHETIC</span> : null}
                </td>
                <td className="instrument" title={row.instrumentId}>
                  {row.instrumentId}
                </td>
                <td className="num price">
                  {/* key 隨 flash.seq 改變，令連續同方向變動都會重新播放動畫。 */}
                  <span key={flash ? flash.seq : 'idle'} className={flash ? `flash flash-${flash.direction}` : undefined}>
                    {price}
                  </span>
                </td>
                <td className={flash ? `chg chg-${flash.direction}` : 'chg'}>
                  {flash ? (
                    <>
                      <span aria-hidden="true">{flash.direction === 'up' ? '▲' : '▼'}</span>
                      <span className="sr-only">{flash.direction === 'up' ? 'Price up' : 'Price down'}</span>
                    </>
                  ) : null}
                </td>
                <td>{row.currency}</td>
                {columns.sourceTime ? <td className="mono">{formatUtcTimeMs(row.sourceUpdatedAtUtc)}</td> : null}
                {columns.receivedTime ? <td className="mono">{formatUtcTimeMs(row.receivedAtUtc)}</td> : null}
                {columns.revision ? <td className="num">{row.sourceRevision}</td> : null}
                <td>
                  {backendDown ? (
                    <StatusBadge
                      info={BACKEND_UNREACHABLE_INFO}
                      title={`Last known: ${info.label}. ${BACKEND_UNREACHABLE_INFO.hint}`}
                    />
                  ) : (
                    <StatusBadge info={info} />
                  )}
                </td>
                <td aria-hidden="true" />
              </tr>
            )
          })
        )}
      </tbody>
    </table>
  )
}
