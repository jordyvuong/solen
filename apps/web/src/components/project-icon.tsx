import type { ProjectIcon as Icon } from '@repo/core'
import type { SVGProps } from 'react'

const SHAPES: Record<Icon, React.ReactNode> = {
  triangle: <path fillRule="evenodd" d="M12 3 2 20h20zm0 5.5L17.3 18H6.7z" />,
  hexagon: <path d="M12 2 21 7v10l-9 5-9-5V7z" />,
  square: <rect x="3" y="3" width="18" height="18" rx="5" />,
  circle: <circle cx="12" cy="12" r="9" />,
  diamond: <path d="M12 2 22 12 12 22 2 12z" />,
  star: <path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.3 5.8 20.9l1.6-7L2 9.2l7.1-.6z" />,
}

/** The shape a project picked as its icon (Création mockup): in the menu and on its page. */
export function ProjectIcon({ icon, ...props }: { icon: Icon } & SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden {...props}>
      {SHAPES[icon] ?? SHAPES.square}
    </svg>
  )
}
