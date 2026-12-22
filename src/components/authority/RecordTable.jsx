import { cn } from '../../lib/utils'
import { Card, FormField, Input, Select } from '../ui'

export const TableFilters = ({ searchHint, filters, statuses }) => (
  <div className="mb-4 grid grid-cols-[minmax(0,1fr)_8.5rem] gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
    <FormField label="Search" htmlFor="table-search">
      <Input
        id="table-search"
        type="search"
        placeholder={searchHint}
        value={filters.query}
        onChange={(event) => filters.set('q', event.target.value)}
      />
    </FormField>
    <FormField label="Status" htmlFor="table-status">
      <Select
        id="table-status"
        value={filters.status}
        onChange={(event) => filters.set('status', event.target.value)}
      >
        <option value="">All</option>
        {Object.entries(statuses).map(([value, { label }]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </Select>
    </FormField>
  </div>
)

/**
 * A table of records. A column is { header, cell, wide, numeric, isActions }: a `wide` one shows
 * only where there is room, so its content also belongs in the first column's `md:hidden` line.
 * On a phone each row folds: record and status on top, buttons below. The roles are written out
 * because a folded table loses its built-in ones.
 */
export const RecordTable = ({ caption, columns, rows }) => (
  <Card padding="none" className="overflow-hidden">
    <table role="table" aria-label={caption} className="w-full text-left text-sm max-md:block">
      <thead
        role="rowgroup"
        className="border-b border-salvus-border bg-salvus-muted/50 text-salvus-text-secondary max-md:sr-only"
      >
        <tr role="row">
          {columns.map(({ header, wide, numeric, isActions }) => (
            <th
              key={header}
              role="columnheader"
              scope="col"
              className={cn(
                'px-4 py-2.5 font-medium',
                wide && 'max-md:hidden',
                numeric && 'text-right'
              )}
            >
              {isActions ? <span className="sr-only">{header}</span> : header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup" className="divide-y divide-salvus-border max-md:block">
        {rows.map((row) => (
          <tr
            key={row.id}
            role="row"
            className="max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:gap-x-3 max-md:gap-y-2 max-md:p-4"
          >
            {columns.map(({ header, cell, wide, numeric, isActions }, index) => {
              const Cell = index === 0 ? 'th' : 'td'
              return (
                <Cell
                  key={header}
                  role={index === 0 ? 'rowheader' : 'cell'}
                  scope={index === 0 ? 'row' : undefined}
                  className={cn(
                    'font-normal md:px-4 md:py-3 md:align-middle',
                    wide && 'max-md:hidden',
                    numeric && 'text-right tabular-nums',
                    isActions && 'max-md:col-span-2'
                  )}
                >
                  {isActions ? (
                    <div className="flex items-center gap-2 whitespace-nowrap max-md:flex-row-reverse max-md:justify-end md:justify-end md:gap-1">
                      {cell(row)}
                    </div>
                  ) : (
                    cell(row)
                  )}
                </Cell>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  </Card>
)
