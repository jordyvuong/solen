import { REGEXP_ONLY_DIGITS } from 'input-otp'
import { useId } from 'react'
import { cn } from '#lib/utils'
import { Field, FieldError, FieldLabel } from './field'
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from './input-otp'

interface CodeFieldProps {
  label: string
  /** Name of the underlying input, read by the form. */
  name: string
  error?: string
  autoFocus?: boolean
  disabled?: boolean
  /** Called once the six digits are typed or pasted, e.g. to submit the form. */
  onComplete?: (code: string) => void
  /**
   * Centered boxes, label kept for screen readers only: for a screen whose title
   * already asks for the code (sign-in verification).
   */
  centered?: boolean
  className?: string
}

/**
 * A six-digit one-time code (authenticator app), built from shadcn's Field and
 * InputOTP: one box per digit, paste and SMS/password-manager autofill supported.
 */
export function CodeField({
  label,
  name,
  error,
  autoFocus,
  disabled,
  onComplete,
  centered = false,
  className,
}: CodeFieldProps) {
  const id = useId()
  const invalid = error ? true : undefined

  return (
    <Field data-invalid={invalid} className={className}>
      <FieldLabel htmlFor={id} className={cn(centered && 'sr-only')}>
        {label}
      </FieldLabel>
      <InputOTP
        id={id}
        name={name}
        maxLength={6}
        pattern={REGEXP_ONLY_DIGITS}
        inputMode="numeric"
        autoComplete="one-time-code"
        autoFocus={autoFocus}
        disabled={disabled}
        onComplete={onComplete}
        containerClassName={cn(centered && 'justify-center')}
        aria-invalid={invalid}
        aria-describedby={error ? `${id}-error` : undefined}
      >
        <InputOTPGroup>
          {[0, 1, 2].map((index) => (
            <InputOTPSlot key={index} index={index} aria-invalid={invalid} />
          ))}
        </InputOTPGroup>
        <InputOTPSeparator />
        <InputOTPGroup>
          {[3, 4, 5].map((index) => (
            <InputOTPSlot key={index} index={index} aria-invalid={invalid} />
          ))}
        </InputOTPGroup>
      </InputOTP>
      {error ? (
        <FieldError id={`${id}-error`} className={cn(centered && 'text-center')}>
          {error}
        </FieldError>
      ) : null}
    </Field>
  )
}
