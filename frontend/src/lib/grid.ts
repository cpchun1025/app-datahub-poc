import type { PriceSortField, SortDirection } from '../api/client'
import type { SourceStatus } from '../api/types'

export interface GridFilters {
  currency: string
  sourceStatus: SourceStatus | ''
  minPrice: string
  maxPrice: string
}

export interface GridSort { field: PriceSortField; direction: SortDirection }
export interface TechnicalColumns { sourceTime: boolean; receivedTime: boolean; revision: boolean }

export const defaultFilters: GridFilters = { currency: '', sourceStatus: '', minPrice: '', maxPrice: '' }
export const defaultSort: GridSort = { field: 'sourceId', direction: 'asc' }
export const defaultColumns: TechnicalColumns = { sourceTime: true, receivedTime: true, revision: true }

export const priceColumns = [
  { id: 'sourceId', label: 'SOURCE', ch: 15, min: 80, sort: 'sourceId' },
  { id: 'instrumentId', label: 'INSTRUMENT', ch: 12, min: 90, sort: 'instrumentId' },
  { id: 'price', label: 'PRICE', ch: 14, min: 70, sort: 'price', className: 'num' },
  { id: 'change', label: 'CHG', ch: 4, min: 36, className: 'chg' },
  { id: 'currency', label: 'CCY', ch: 4, min: 40, sort: 'currency' },
  { id: 'sourceTime', label: 'SOURCE TIME', ch: 12, min: 80, sort: 'sourceUpdatedAtUtc', visibility: 'sourceTime' },
  { id: 'receivedTime', label: 'RECEIVED', ch: 12, min: 80, sort: 'receivedAtUtc', visibility: 'receivedTime' },
  { id: 'revision', label: 'REV', ch: 10, min: 50, className: 'num', visibility: 'revision' },
  { id: 'status', label: 'STATUS', ch: 14, min: 90 },
] as const satisfies readonly {
  id: string; label: string; ch: number; min: number; sort?: PriceSortField
  className?: string; visibility?: keyof TechnicalColumns
}[]

export type PriceColumnId = typeof priceColumns[number]['id']
export type ColumnWidths = Partial<Record<PriceColumnId, number>>

export function toggleSort(current: GridSort, field: PriceSortField): GridSort {
  return { field, direction: current.field === field && current.direction === 'asc' ? 'desc' : 'asc' }
}
