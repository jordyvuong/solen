import { Badge } from '@repo/ui/components/badge'
import { Button } from '@repo/ui/components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card'
import { Kbd } from '@repo/ui/components/kbd'
import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/')({
  component: Home,
})

// Temporary screen: checks that the theme and the shared components are wired.
function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center gap-8 px-4 py-16">
      <header className="grid gap-2">
        <p className="text-[11px] font-medium tracking-[0.06em] text-muted-foreground uppercase">
          Squelette
        </p>
        <h1 className="text-2xl font-semibold tracking-[-0.02em]">Ariane</h1>
        <p className="text-muted-foreground">
          Un espace par projet, de la première ligne du cahier des charges à la clôture.
        </p>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Aucun projet pour l'instant</CardTitle>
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

      <section aria-label="États" className="flex flex-wrap gap-2">
        <Badge tone="info">En cours</Badge>
        <Badge tone="success">Validé</Badge>
        <Badge tone="warning">En revue</Badge>
        <Badge tone="destructive">En retard</Badge>
        <Badge>À venir</Badge>
      </section>
    </main>
  )
}
