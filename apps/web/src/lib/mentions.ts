import { mentionsIn } from '@repo/core'

/** Someone a comment can name with `@`. */
export interface Person {
  id: string
  name: string
  image: string | null
}

/** The names a text mentions, as the page shows them before the server answers. */
export function mentionedNames(text: string, people: Person[]) {
  const ids = new Set(mentionsIn(text, people))
  return people.filter((person) => ids.has(person.id)).map((person) => person.name)
}
