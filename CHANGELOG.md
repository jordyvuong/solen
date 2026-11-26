# Changelog

Toutes les évolutions notables de ce projet sont décrites ici.
Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/). Versions : [SemVer](https://semver.org/lang/fr/), voir `CONTRIBUTING.md`.

## [Non publié]

### Ajouté

- Squelette du monorepo pnpm : `apps/web`, `apps/api`, `apps/worker`, `packages/core`, `packages/db`, `packages/ui`.
- Thème sombre Ariane branché sur shadcn/ui, composants Bouton, Pastille, Carte et Raccourci.
- Règle métier des portes de phase (`evaluatePhaseGate`) et ses tests.
- Route `/health` de l'API (Postgres, Redis), WebSocket `/ws`, worker BullMQ (file `system`).
- Docker Compose de développement (Postgres 18, Redis 8).
- CI GitHub Actions : formatage, lint, typage, Vitest, Playwright.
