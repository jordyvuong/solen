/** The Ariane mark: a white "A" on the accent tile (sign-in mockup). */
export function Logo({ size = 52 }: { size?: number }) {
  return (
    <div
      className="flex items-center justify-center rounded-[14px] bg-info"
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
