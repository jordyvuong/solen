import { Card } from '@repo/ui/components/card'
import { cn } from '@repo/ui/lib/utils'
import { Link, type LinkProps } from '@tanstack/react-router'
import type { ReactNode } from 'react'

export const TILE = 'flex-row items-end gap-3.5 px-[18px] py-4'
export const TILE_FOCUS = 'focus-visible:ring-[3px] focus-visible:ring-ring/50'

interface TileContent {
  label: string
  value: ReactNode
  note: string
  alert?: boolean
  visual?: ReactNode
}

export function TileBody({ label, value, note, alert, visual }: TileContent) {
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] text-muted-foreground">{label}</span>
        <span
          className={cn(
            'num block text-4xl leading-[44px] font-semibold tracking-[-0.03em]',
            alert && 'text-destructive-soft',
          )}
        >
          {value}
        </span>
        <span className="block truncate text-xs text-muted-foreground">{note}</span>
      </span>
      {visual ? <span className="hidden sm:block">{visual}</span> : null}
    </>
  )
}

/** A counter of the home page; it leads to the page of what it counts. */
export function StatTile({ to, ...content }: TileContent & Pick<LinkProps, 'to'>) {
  return (
    <Link to={to} className={`rounded-xl outline-none ${TILE_FOCUS}`}>
      <Card className={`${TILE} h-full hover:bg-secondary`}>
        <TileBody {...content} />
      </Card>
    </Link>
  )
}

/** Done out of all, as a ring. */
export function Ring({ done, total }: { done: number; total: number }) {
  const length = 2 * Math.PI * 21
  return (
    <svg
      viewBox="0 0 52 52"
      role="img"
      aria-label={`${done} sur ${total} terminées`}
      className="size-13 flex-none -rotate-90"
    >
      <circle cx="26" cy="26" r="21" fill="none" strokeWidth="7" className="stroke-foreground/10" />
      {done > 0 ? (
        <circle
          cx="26"
          cy="26"
          r="21"
          fill="none"
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={`${(done / total) * length} ${length}`}
          className="stroke-success"
        />
      ) : null}
    </svg>
  )
}

/** A few days side by side, the last one brightest. */
export function Spark({ values }: { values: number[] }) {
  const max = Math.max(...values, 1)
  return (
    <span aria-hidden className="flex h-11 flex-none items-end gap-1">
      {values.map((value, index) => (
        <span
          key={index}
          className="w-[7px] rounded-[3px] bg-success"
          style={{
            height: 4 + (value / max) * 40,
            opacity: 0.4 + (0.6 * index) / Math.max(values.length - 1, 1),
          }}
        />
      ))}
    </span>
  )
}
