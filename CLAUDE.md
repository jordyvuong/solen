# CLAUDE.md — Solen

Solen : plateforme open source (AGPL v3) de gestion de projets de A à Z pour PME et indépendants. Un espace par projet : cahier des charges, comptes rendus, tâches, validation par étapes, fichiers chez le client, budget et achats en option, connecteurs (Slack, GitHub, Pennylane).

Le différenciateur est l'UX. Style visuel : `DESIGN.md`. Vue d'ensemble du code : `docs/architecture.md`. Décisions et leurs raisons : `docs/adr/`.

Consignes propres à un dossier : `apps/web/CLAUDE.md` (interface) et `apps/api/CLAUDE.md` (API, temps réel, documents).

## Langue

- Interface, documentation, descriptions de PR : français.
- Code, noms de variables, tables, API, titres de PR et messages de commit : anglais.

## Stack

- Front : React, Vite, TanStack Router, TanStack Query, Tailwind v4, shadcn/ui (style base-nova, sur Base UI), cmdk, BlockNote.
- API : Express, WebSocket, Zod pour la validation des entrées.
- Données : PostgreSQL et Drizzle ; Redis et BullMQ pour les tâches de fond.
- Collaboration : Yjs et Hocuspocus.
- Authentification : Better Auth (OIDC).
- Stockage des fichiers : abstraction local, S3 et WebDAV.
- Tests : Vitest (règles métier, API), Playwright (parcours clés).
- Déploiement : Docker Compose et Caddy.

## Monorepo (pnpm workspaces)

```
apps/web          interface React
apps/api          API Express + WebSocket + édition en direct
apps/worker       tâches BullMQ (e-mails, migration de stockage, purge de la corbeille)
packages/core     règles métier pures, sans I/O (droits, portes de phase, noms de fichiers…)
packages/db       schéma Drizzle, migrations, traitements hors requête
packages/storage  abstraction du stockage de fichiers, antivirus
packages/queue    noms des files et schémas des tâches échangées API → worker
packages/ui       composants shadcn adaptés au thème Solen
```

Les paquets internes s'appellent `@repo/*` (préfixe neutre, indépendant du nom final du produit).

## Règles

- Les règles métier vivent dans `packages/core`, testées unitairement, sans base ni réseau. L'API les applique et fait foi ; l'interface les réutilise pour griser ou masquer.
- Les droits se vérifient côté API par projet et par rôle (administrateur, direction, chef de projet, valideur, contributeur, invité). Ce qu'un rôle ne voit pas n'est pas envoyé au client.
- Toute table métier porte `organization_id` ; toute requête filtre sur l'organisation active de la session.
- Chaque action sensible (validation, refus, budget, suppression) écrit dans le journal d'audit, dans la même transaction.
- Toute mutation côté client est optimiste (TanStack Query) et se resynchronise par WebSocket.
- Aucune interaction courante ne doit afficher de chargement de plus de 300 ms.
- Chaque action courante a un raccourci clavier et une entrée dans la palette Ctrl K.
- Un module désactivé est invisible dans l'interface.
- Supprimer met à la corbeille commune (projets, tâches, fichiers, dossiers, réunions), restaurable 30 jours, purgée chaque nuit par le worker. Un élément à la corbeille disparaît de toute lecture.

## Où vit un module

Chaque module suit le même chemin : décision dans `docs/adr/`, règles dans `packages/core/src/<module>.ts`, schéma dans `packages/db/src/schema/<module>.ts`, routes dans `apps/api/src/routes/<module>.ts`, données côté web dans `apps/web/src/lib/<module>.ts`.

| Module | ADR | Noms dans le code |
| --- | --- | --- |
| Organisations, comptes, membres | 0001, 0002 | `auth`, `members` |
| Projets, phases, équipes | 0003 | `projects` |
| Portes et validations | 0004 | `gates`, `phase-gate`, `project-gates` |
| Tâches | 0005 | `tasks`, `calendar` |
| Fichiers, stockage | 0006, 0007 | `files`, `storage` |
| Documents (cahier des charges) | 0008 | `documents`, `document-versions`, `document-diff`, `document-comments` |
| Comptes rendus | 0009 | `meetings`, `meeting-notes` |
| Connecteur Slack | 0010 | `slack` |
| Mises à jour et notes de version | 0011 | `updates`, `releases` |
| Export d'un projet | 0013 | `export`, `project-export` |
| Sauvegardes | 0012 | `backup`, `backups`, `deploy/` |

## Commandes

Node 22 (`nvm use`) et pnpm via corepack. Copier `.env.example` en `.env` au premier lancement.

```
docker compose up -d --wait   Postgres (5433), Redis (6380), Mailpit (http://localhost:8025), ClamAV (3310 ; premier démarrage : quelques minutes)
pnpm install
pnpm db:migrate               applique les migrations Drizzle
pnpm dev                      web (5173, proxy /api et /ws vers 3000), api (3000), worker
pnpm lint | pnpm typecheck | pnpm test | pnpm format   (les tests de l'API exigent docker compose)
pnpm --filter @repo/web build && pnpm e2e   Playwright : l'API sert le build, le worker envoie à Mailpit (base solen_e2e)
pnpm db:generate              génère une migration après un changement de packages/db/src/schema/
pnpm --filter @repo/api auth:generate   régénère le schéma Better Auth après un changement de plugins
docker compose -f deploy/docker-compose.yml up -d   Solen en production : `deploy/`, guide `docs/installation.md`
```

## Branches et versions

Voir `CONTRIBUTING.md`. En bref : on ne commite jamais sur `main` ; une branche courte par changement (`feat/…`, `fix/…`, `chore/…`), PR, CI verte, squash merge. Titres de PR et commits au format Conventional Commits, en anglais : le titre de PR devient le commit sur `main`. Une seule version SemVer pour le dépôt. Publication automatisée par release-please (`docs/publication.md`) : ne jamais éditer `CHANGELOG.md` ni la version à la main.

L'API interne vit sous `/api` sans numéro de version ; l'API publique future sera sous `/api/v1`. Image de production unique (`Dockerfile`) : `api` (sert aussi l'interface compilée), `worker`, `migrate`.

## Feuille de route

v0.1 cœur (projets, phases, tâches, validation d'étape) → v0.2 documents et édition à plusieurs → v0.3 intégrations → v0.4 budget et achats → v0.5 quotidien (accueil, Ctrl K, import) → v1.0.
