import { encode } from 'uqr'

/** QR code as SVG, dark on white whatever the theme (scanners expect it). */
export function QrCode({
  value,
  label,
  size = 176,
}: {
  value: string
  label: string
  size?: number
}) {
  const { data, size: modules } = encode(value, { ecc: 'M', border: 2 })
  let path = ''
  data.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) path += `M${x} ${y}h1v1h-1z`
    }),
  )
  return (
    <svg
      role="img"
      aria-label={label}
      width={size}
      height={size}
      viewBox={`0 0 ${modules} ${modules}`}
      shapeRendering="crispEdges"
      className="rounded-lg bg-white"
    >
      <path d={path} fill="#111113" />
    </svg>
  )
}
