/** The Solen mark: three stepped bars on a dark tile (docs/brand/solen-icone.svg). */
export function Logo({ size = 52, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      className={className}
      role="img"
      aria-label="Solen"
    >
      <rect width="48" height="48" rx="12.5" fill="#232327" />
      <rect
        x=".5"
        y=".5"
        width="47"
        height="47"
        rx="12"
        fill="none"
        stroke="#FFFFFF"
        strokeOpacity=".1"
      />
      <g transform="translate(24 24) scale(.72) translate(-24 -24)" fill="#FAFAFA">
        <rect x="7" y="9" width="20" height="8" rx="4" fillOpacity=".42" />
        <rect x="14" y="20" width="20" height="8" rx="4" fillOpacity=".75" />
        <rect x="21" y="31" width="20" height="8" rx="4" />
      </g>
    </svg>
  )
}
