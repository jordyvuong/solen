import { cn } from '@repo/ui/lib/utils'

/** The Ariane mark: a white "A" on the accent tile (sign-in and main mockups). */
export function Logo({ size = 52, className }: { size?: number; className?: string }) {
  return (
    <div
      className={cn('flex flex-none items-center justify-center rounded-[14px] bg-info', className)}
      style={{ width: size, height: size }}
    >
      <svg
        width={Math.round(size * 0.54)}
        height={Math.round(size * 0.54)}
        viewBox="0 0 24 24"
        fill="#FFFFFF"
        aria-hidden="true"
      >
        <path d="M12 2.5 3.5 21h3.6l1.7-4h6.4l1.7 4h3.6zM10.1 14 12 9.4l1.9 4.6z" />
      </svg>
    </div>
  )
}
