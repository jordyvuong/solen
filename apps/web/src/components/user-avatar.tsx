import { Avatar, AvatarFallback, AvatarImage } from '@repo/ui/components/avatar'
import { initials } from '#lib/projects'

/**
 * A person: their profile photo, or their initials until it loads (or without
 * one). The name is beside it, so the image itself is decorative.
 */
export function UserAvatar({
  name,
  image,
  size,
  className,
}: {
  name: string
  image?: string | null
  size?: 'default' | 'sm' | 'lg'
  className?: string
}) {
  return (
    <Avatar size={size} className={className}>
      {image ? <AvatarImage src={image} alt="" /> : null}
      <AvatarFallback>{initials(name)}</AvatarFallback>
    </Avatar>
  )
}
