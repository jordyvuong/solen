import { Button } from '@repo/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card'
import { Kbd } from '@repo/ui/components/kbd'
import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/_app/')({
  head: () => ({ meta: [{ title: 'Accueil · Ariane' }] }),
  component: Home,
})

// Placeholder home until projects exist (v0.1).
function Home() {
  const { me } = Route.useRouteContext()
  const firstName = me.user.name.split(' ')[0]

  return (
    <main className="mx-auto grid w-full max-w-2xl content-start gap-8 px-4 py-16">
      <h1 className="text-lg font-semibold tracking-[-0.02em]">Bonjour {firstName}</h1>
      <Card>
        <CardHeader>
          <CardTitle>Aucun projet pour l’instant</CardTitle>
          <CardDescription>
            Créez un projet depuis un modèle : phases, critères et valideurs sont déjà en place.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2">
          <Button aria-keyshortcuts="N">
            Nouveau projet <Kbd aria-hidden>N</Kbd>
          </Button>
          <Button variant="outline" aria-keyshortcuts="I">
            Importer <Kbd aria-hidden>I</Kbd>
          </Button>
        </CardContent>
      </Card>
    </main>
  )
}
