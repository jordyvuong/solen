import { useId, useState, type ReactNode } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { cn } from '#lib/utils'
import { Button } from './button'
import { Input, type InputProps } from './input'
import { Label } from './label'

interface FieldProps extends Omit<InputProps, 'id'> {
  label: string
  /** Shown under the input while there is no error. */
  hint?: ReactNode
  error?: string
  /** Placed on the label row, right-aligned (e.g. "Mot de passe oublié ?"). */
  aside?: ReactNode
}

/**
 * A labelled input whose hint and error are announced by screen readers.
 * Password fields get a show/hide button.
 */
export function Field({ label, hint, error, aside, className, type, size, ...props }: FieldProps) {
  const id = useId()
  const [revealed, setRevealed] = useState(false)
  const isPassword = type === 'password'
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined

  return (
    <div className={cn('grid gap-1.5', className)}>
      <div className="flex items-baseline justify-between gap-2">
        <Label htmlFor={id}>{label}</Label>
        {aside}
      </div>
      <div className="relative">
        <Input
          id={id}
          type={isPassword && revealed ? 'text' : type}
          size={size}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={isPassword ? 'pr-11' : undefined}
          {...props}
        />
        {isPassword ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setRevealed((value) => !value)}
            aria-label={revealed ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
            className="absolute top-1/2 right-1.5 size-[30px] -translate-y-1/2 rounded-[7px] text-muted-foreground hover:text-foreground [&_svg]:size-[17px]"
          >
            {revealed ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
          </Button>
        ) : null}
      </div>
      {error ? (
        <p id={`${id}-error`} className="text-[13px] text-destructive-soft">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[13px] text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  )
}
