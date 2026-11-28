import { Button } from '@repo/ui/components/button'
import type { QueryClient } from '@tanstack/react-query'
import { createRootRouteWithContext, HeadContent, Link, Outlet } from '@tanstack/react-router'

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({ meta: [{ title: 'Ariane' }] }),
  component: () => (
    <>
      {/* React 19 hoists the route titles into <head>. */}
      <HeadContent />
      <Outlet />
    </>
  ),
  notFoundComponent: NotFound,
})

function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
      <title>Page introuvable · Ariane</title>
      <h1 className="text-lg font-semibold tracking-[-0.02em]">Page introuvable</h1>
      <p className="max-w-sm text-sm text-muted-foreground">
        Cette adresse ne mène nulle part. Le lien est peut-être incomplet, ou la page a été
        déplacée.
      </p>
      <Button variant="outline" nativeButton={false} render={<Link to="/" />}>
        Revenir à l’accueil
      </Button>
    </main>
  )
}
