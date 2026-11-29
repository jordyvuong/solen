import { Eye, EyeOff } from 'lucide-react'
import { useId, useState, type ComponentProps, type ReactNode } from 'react'
import { Field, FieldDescription, FieldError, FieldLabel } from './field'
import { Input } from './input'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from './input-group'

interface TextFieldProps extends Omit<ComponentProps<'input'>, 'id'> {
  label: string
  /** Shown under the input while there is no error. */
  hint?: ReactNode
  error?: string
  /** Placed on the label row, right-aligned (e.g. "Mot de passe oublié ?"). */
  aside?: ReactNode
  /** Classes of the input itself (className goes to the field). */
  inputClassName?: string
}

/**
 * A labelled input built from shadcn's Field and InputGroup: the hint and the
 * error are announced by screen readers, and password inputs get a show/hide button.
 */
export function TextField({
  label,
  hint,
  error,
  aside,
  className,
  inputClassName,
  type,
  ...props
}: TextFieldProps) {
  const id = useId()
  const [revealed, setRevealed] = useState(false)
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined
  const inputProps = {
    id,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy,
    ...props,
  }

  return (
    <Field data-invalid={error ? true : undefined} className={className}>
      <div className="flex items-baseline justify-between gap-2">
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        {aside}
      </div>
      {type === 'password' ? (
        <InputGroup>
          <InputGroupInput
            type={revealed ? 'text' : 'password'}
            className={inputClassName}
            {...inputProps}
          />
          <InputGroupAddon align="inline-end">
            <InputGroupButton
              size="icon-xs"
              onClick={() => setRevealed((value) => !value)}
              aria-label={revealed ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
            >
              {revealed ? <EyeOff /> : <Eye />}
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      ) : (
        <Input type={type} className={inputClassName} {...inputProps} />
      )}
      {error ? (
        <FieldError id={`${id}-error`}>{error}</FieldError>
      ) : hint ? (
        <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>
      ) : null}
    </Field>
  )
}
