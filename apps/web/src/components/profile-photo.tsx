import { AVATAR_MAX_BYTES, AVATAR_SIZE } from '@repo/core'
import { Badge } from '@repo/ui/components/badge'
import { Button } from '@repo/ui/components/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@repo/ui/components/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@repo/ui/components/dropdown-menu'
import { Slider } from '@repo/ui/components/slider'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Camera, Trash2, Upload, ZoomIn, ZoomOut } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { toast } from 'sonner'
import { UserAvatar } from '#components/user-avatar'
import { api, ApiError } from '#lib/api'
import { errorMessage, ROLE_LABELS } from '#lib/messages'
import { meQuery, type Me } from '#lib/session'

/** Square crop of the picture: the zoom, and where its centre sits (0 to 1). */
interface Crop {
  zoom: number
  x: number
  y: number
}

/**
 * Draws the visible square of the picture at AVATAR_SIZE px. WebP when the browser
 * can write it, JPEG otherwise; both are small enough (well under AVATAR_MAX_BYTES).
 */
async function render(image: HTMLImageElement, crop: Crop): Promise<Blob> {
  const side = Math.min(image.naturalWidth, image.naturalHeight) / crop.zoom
  const sx = (image.naturalWidth - side) * crop.x
  const sy = (image.naturalHeight - side) * crop.y
  const canvas = document.createElement('canvas')
  canvas.width = AVATAR_SIZE
  canvas.height = AVATAR_SIZE
  const context = canvas.getContext('2d')
  if (!context) throw new Error('no canvas')
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE)
  const encode = (type: string) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9))
  const webp = await encode('image/webp')
  // Some browsers silently write PNG instead of WebP: fall back to JPEG.
  if (webp && webp.type === 'image/webp') return webp
  const jpeg = await encode('image/jpeg')
  if (!jpeg) throw new Error('no image')
  return jpeg
}

const monthFormat = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' })

/**
 * Top of the profile (Profil mockup): the photo, which opens its menu, the name,
 * the role and since when one is a member.
 * The photo is picked, framed in a square (zoom and drag) and sent; it shows
 * everywhere at once.
 */
export function ProfileHero({ me }: { me: Me }) {
  const queryClient = useQueryClient()
  const input = useRef<HTMLInputElement>(null)
  const [picked, setPicked] = useState<{ url: string; image: HTMLImageElement } | null>(null)
  const [crop, setCrop] = useState<Crop>({ zoom: 1, x: 0.5, y: 0.5 })

  const save = useMutation({
    mutationFn: async (blob: Blob) => {
      if (blob.size > AVATAR_MAX_BYTES) throw new ApiError(413, 'too_large')
      const res = await fetch('/api/users/me/avatar', {
        method: 'PUT',
        headers: { 'Content-Type': blob.type },
        body: blob,
        credentials: 'same-origin',
      })
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string }
        throw new ApiError(res.status, body.error ?? 'unknown')
      }
      return (await res.json()) as { image: string }
    },
    onSuccess: ({ image }) => {
      queryClient.setQueryData(meQuery.queryKey, (old) =>
        old ? { ...old, user: { ...old.user, image } } : old,
      )
      // Team lists and validations carry the photo too.
      void queryClient.invalidateQueries()
      close()
    },
    onError: (error) => toast.error(errorMessage(error)),
  })

  const remove = useMutation({
    mutationFn: () => api('/users/me/avatar', { method: 'DELETE' }),
    onMutate: () => {
      const previous = queryClient.getQueryData(meQuery.queryKey)
      queryClient.setQueryData(meQuery.queryKey, (old) =>
        old ? { ...old, user: { ...old.user, image: null } } : old,
      )
      return { previous }
    },
    onError: (error, _v, context) => {
      if (context?.previous) queryClient.setQueryData(meQuery.queryKey, context.previous)
      toast.error(errorMessage(error))
    },
    onSettled: () => queryClient.invalidateQueries(),
  })

  function close() {
    if (picked) URL.revokeObjectURL(picked.url)
    setPicked(null)
  }

  function pick(file: File | undefined) {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      toast.error('Choisissez une image (JPEG, PNG ou WebP).')
      return
    }
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      setCrop({ zoom: 1, x: 0.5, y: 0.5 })
      setPicked({ url, image })
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      toast.error('Cette image ne peut pas être lue. Essayez un JPEG ou un PNG.')
    }
    image.src = url
  }

  const since = me.organization ? monthFormat.format(new Date(me.organization.memberSince)) : null

  return (
    <header className="flex items-center gap-5">
      <DropdownMenu>
        {/* The photo opens its menu (Profil mockup): a ring when open, a camera on hover. */}
        <DropdownMenuTrigger
          aria-label="Changer la photo de profil"
          className="group relative flex-none rounded-full ring-2 ring-transparent ring-offset-2 ring-offset-panel outline-none hover:ring-info/60 focus-visible:ring-info data-popup-open:ring-info"
        >
          {/* No size variant: its data-size class would win over size-20. */}
          <UserAvatar
            name={me.user.name}
            image={me.user.image}
            className="size-20 after:hidden [&_[data-slot=avatar-fallback]]:bg-[linear-gradient(135deg,#FBCFE8,#BAE6FD_55%,#FED7AA)] [&_[data-slot=avatar-fallback]]:text-[26px] [&_[data-slot=avatar-fallback]]:font-semibold [&_[data-slot=avatar-fallback]]:text-[#111113]"
          />
          <span className="absolute inset-0 flex items-center justify-center rounded-full bg-black/45 text-white opacity-0 transition-opacity duration-(--duration-fast) group-hover:opacity-100 group-focus-visible:opacity-100 group-data-popup-open:opacity-100">
            <Camera aria-hidden className="size-5" />
          </span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-60">
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={() => input.current?.click()}>
              <Upload aria-hidden />
              Importer une photo…
            </DropdownMenuItem>
          </DropdownMenuGroup>
          {me.user.image ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => remove.mutate()}>
                <Trash2 aria-hidden />
                Retirer la photo
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <div className="min-w-0">
        <h1 className="truncate text-[22px] font-semibold tracking-[-0.02em]">{me.user.name}</h1>
        {me.organization ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            {me.role ? (
              <Badge variant="secondary" className="bg-info/14 text-info-soft">
                {ROLE_LABELS[me.role]}
              </Badge>
            ) : null}
            <span className="text-sm text-muted-foreground">
              {me.organization.name}
              {since ? ` · membre depuis ${since}` : ''}
            </span>
          </div>
        ) : null}
      </div>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-label="Choisir une photo"
        className="sr-only"
        onChange={(event) => {
          pick(event.target.files?.[0])
          // The same file can be picked again after cancelling.
          event.target.value = ''
        }}
      />

      <Dialog open={picked !== null} onOpenChange={(open) => !open && close()}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Cadrer votre photo</DialogTitle>
            <DialogDescription>Glissez pour la placer, zoomez si besoin.</DialogDescription>
          </DialogHeader>
          {picked ? <Framer picked={picked} crop={crop} onChange={setCrop} /> : null}
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Annuler</DialogClose>
            <Button
              disabled={save.isPending}
              onClick={async () => {
                if (!picked) return
                try {
                  save.mutate(await render(picked.image, crop))
                } catch {
                  toast.error('Cette image ne peut pas être préparée. Essayez-en une autre.')
                }
              }}
            >
              {save.isPending ? 'Enregistrement…' : 'Enregistrer'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </header>
  )
}

const FRAME = 240

/** The picture in a round window: drag to move it, the slider zooms. */
function Framer({
  picked,
  crop,
  onChange,
}: {
  picked: { url: string; image: HTMLImageElement }
  crop: Crop
  onChange: (crop: Crop) => void
}) {
  const { naturalWidth: w, naturalHeight: h } = picked.image
  // The picture's size on screen: its short side fills the window at zoom 1.
  const scale = (FRAME / Math.min(w, h)) * crop.zoom
  const shownW = w * scale
  const shownH = h * scale
  const left = -(shownW - FRAME) * crop.x
  const top = -(shownH - FRAME) * crop.y
  const drag = useRef<{ x: number; y: number; crop: Crop } | null>(null)
  const latest = useRef(crop)
  useEffect(() => {
    latest.current = crop
  }, [crop])

  const clamp = (value: number) => Math.min(1, Math.max(0, value))
  const zoomId = useId()

  return (
    <div className="grid justify-items-center gap-4">
      <div
        className="relative cursor-grab touch-none overflow-hidden rounded-full bg-muted active:cursor-grabbing"
        style={{ width: FRAME, height: FRAME }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          drag.current = { x: event.clientX, y: event.clientY, crop: latest.current }
        }}
        onPointerMove={(event) => {
          const start = drag.current
          if (!start) return
          const spareX = shownW - FRAME
          const spareY = shownH - FRAME
          onChange({
            ...start.crop,
            x: spareX > 0 ? clamp(start.crop.x - (event.clientX - start.x) / spareX) : 0.5,
            y: spareY > 0 ? clamp(start.crop.y - (event.clientY - start.y) / spareY) : 0.5,
          })
        }}
        onPointerUp={() => {
          drag.current = null
        }}
      >
        <img
          src={picked.url}
          alt="Aperçu de votre photo"
          draggable={false}
          className="absolute max-w-none select-none"
          style={{ width: shownW, height: shownH, left, top }}
        />
      </div>
      <div className="flex items-center gap-3 text-muted-foreground">
        <ZoomOut aria-hidden className="size-4" />
        <span id={zoomId} className="sr-only">
          Zoom
        </span>
        <Slider
          // Base UI passes the root's aria-labelledby to the slider's input, not aria-label.
          aria-labelledby={zoomId}
          // The theme's muted track disappears on the dialog: lighter here.
          className="data-horizontal:w-[180px] [&_[data-slot=slider-track]]:bg-foreground/15"
          min={1}
          max={3}
          step={0.01}
          // shadcn's Slider takes an array (one thumb per value).
          value={[crop.zoom]}
          onValueChange={(value) => {
            const zoom = Array.isArray(value) ? value[0] : value
            if (typeof zoom === 'number') onChange({ ...crop, zoom })
          }}
        />
        <ZoomIn aria-hidden className="size-4" />
      </div>
    </div>
  )
}
