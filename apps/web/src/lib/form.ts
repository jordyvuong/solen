import type { z } from 'zod'

export type FieldErrors = Partial<Record<string, string>>

/** Validates a submitted form; returns the data or the first error of each field. */
export function readForm<S extends z.ZodType>(
  schema: S,
  form: HTMLFormElement,
): { data: z.infer<S>; errors?: undefined } | { data?: undefined; errors: FieldErrors } {
  const result = schema.safeParse(Object.fromEntries(new FormData(form)))
  if (result.success) return { data: result.data }
  const errors: FieldErrors = {}
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? 'form')
    errors[key] ??= issue.message
  }
  return { errors }
}
