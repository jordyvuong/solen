import { Card } from '@repo/ui/components/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import { Link, type LinkProps } from '@tanstack/react-router'
import { TileBody, TILE, TILE_FOCUS } from '#components/home/stat-tile'

export interface CountedItem {
  id: string
  title: string
  detail: string
  target: Pick<LinkProps, 'to' | 'params' | 'search'>
}

/**
 * A counter that leads to what it counts: nowhere at zero, straight there for
 * one, else the list to pick from.
 */
export function CountTile({
  label,
  note,
  alert,
  items,
}: {
  label: string
  note: string
  alert?: boolean
  items: CountedItem[]
}) {
  const body = <TileBody label={label} value={items.length} note={note} alert={alert} />
  const [only] = items

  if (!only) return <Card className={TILE}>{body}</Card>
  if (items.length === 1) {
    return (
      <Link {...only.target} className={`rounded-xl outline-none ${TILE_FOCUS}`}>
        <Card className={`${TILE} h-full hover:bg-secondary`}>{body}</Card>
      </Link>
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        nativeButton={false}
        render={
          <Card
            className={`${TILE} cursor-pointer text-left outline-none hover:bg-secondary ${TILE_FOCUS}`}
          />
        }
      >
        {body}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-80">
        {items.map((item) => (
          <DropdownMenuItem key={item.id} render={<Link {...item.target} />}>
            <span className="min-w-0">
              <span className="block truncate">{item.title}</span>
              <span className="block truncate text-xs text-muted-foreground">{item.detail}</span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
