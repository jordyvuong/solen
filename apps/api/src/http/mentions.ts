import { mentionsIn } from '@repo/core'
import type { EmailJob } from '@repo/queue'

interface Mentionable {
  id: string
  name: string
  email: string
}

/** The people a text names with `@`, the author excepted. */
export function namedIn(text: string, people: Mentionable[], authorId: string) {
  return mentionsIn(text, people).filter((id) => id !== authorId)
}

/**
 * Writes to some of the people a comment names (`only`: the names an edit adds,
 * the others were written to when it was first sent). A courtesy, never
 * blocking: a mail that cannot be queued is logged and the others still go.
 */
export async function tellMentioned<P extends Mentionable>(params: {
  people: P[]
  named: string[]
  enqueueEmail: (job: EmailJob) => Promise<void>
  build: (person: P) => EmailJob
}) {
  const { people, named, enqueueEmail, build } = params
  await Promise.allSettled(
    people
      .filter((person) => named.includes(person.id))
      .map(async (person) => {
        try {
          await enqueueEmail(build(person))
        } catch (error) {
          console.error('mention email not queued', error)
        }
      }),
  )
}
