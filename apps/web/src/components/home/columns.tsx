import type { ReactNode } from 'react'

/**
 * The lists of the home page in two columns, each block as tall as its content:
 * a short list never stretches to match its neighbour. On one column, they
 * alternate (first of the main one, first of the side one, and so on).
 */
export function Columns({ main, side }: { main: ReactNode[]; side: ReactNode[] }) {
  const column = (blocks: ReactNode[], from: number) => (
    <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-7">
      {blocks.map((block, index) =>
        block ? (
          <div
            key={from + index * 2}
            className="grid min-w-0 grid-cols-[minmax(0,1fr)]"
            style={{ order: from + index * 2 }}
          >
            {block}
          </div>
        ) : null,
      )}
    </div>
  )
  return (
    <div className="flex flex-col gap-7 lg:grid lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start lg:gap-x-3.5">
      {column(main, 0)}
      {column(side, 1)}
    </div>
  )
}
