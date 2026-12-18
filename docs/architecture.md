# Architecture

Ce document donne une vue d'ensemble du code, pour s'y retrouver avant d'y contribuer. Les choix eux-mêmes, et leurs raisons, sont dans les [décisions d'architecture](adr/).

## Vue d'ensemble

```mermaid
flowchart LR
  browser[Navigateur<br/>apps/web]
  subgraph server[Serveur]
    caddy[Caddy<br/>HTTPS]
    api[API<br/>apps/api]
    worker[Worker<br/>apps/worker]
  end
  pg[(PostgreSQL)]
  redis[(Redis)]
  storage[(Stockage<br/>disque, S3, WebDAV)]
  clamav[ClamAV]
  smtp[SMTP]

  browser -- "HTTP /api, WebSocket /ws" --> caddy --> api
  api --> pg
  api -- "files BullMQ, sessions" --> redis
  api --> storage
  api --> clamav
  redis --> worker
  worker --> pg
  worker --> storage
  worker --> smtp
```

- **`apps/web`** : l'interface React, compilée en fichiers statiques. En production, l'API la sert sur la même origine.
- **`apps/api`** : l'API Express sous `/api`, le WebSocket de notification sous `/ws`, et l'édition en direct des documents (Hocuspocus) sous `/ws/documents/<id>`.
- **`apps/worker`** : les tâches de fond BullMQ, à savoir l'envoi des e-mails, la migration d'un stockage et la purge nocturne de la corbeille.

Une seule image Docker contient les trois rôles (`api`, `worker`, `migrate`) : voir le `Dockerfile` et [l'installation](installation.md).

## Paquets

| Paquet | Rôle | Dépend de |
| --- | --- | --- |
| `packages/core` | Règles métier pures : droits, cycle de vie des phases, validations, noms de fichiers, comparaison de documents. Sans base de données ni réseau, entièrement testé unitairement. | rien |
| `packages/db` | Schéma Drizzle, migrations, et les traitements qui touchent la base hors requête HTTP (purge, migration de stockage). | `core`, `storage` |
| `packages/storage` | Interface `Storage` et ses trois pilotes (disque, S3, WebDAV), antivirus. | rien |
| `packages/queue` | Noms des files et schémas Zod des tâches échangées entre l'API et le worker. | rien |
| `packages/ui` | Composants shadcn/ui (Base UI), adaptés au thème par les variables CSS. | rien |

Les paquets internes s'appellent `@repo/*` et ne sont jamais publiés.

La règle qui structure le dépôt : **une décision métier vit dans `packages/core`**. L'API charge les données, appelle une fonction de `core` pour savoir si l'action est permise et ce qu'elle produit, puis écrit. L'interface appelle les mêmes fonctions pour griser un bouton ou masquer une action, sans jamais faire foi : l'API revérifie toujours.

## Une requête, de bout en bout

Prenons le passage d'une tâche à « Terminé ».

1. **Interface.** `useTaskChange` (`apps/web/src/lib/tasks.ts`) applique le changement au cache TanStack Query avant d'appeler l'API : la carte bouge immédiatement. Si l'API refuse, le cache revient en arrière et un toast donne la raison.
2. **Middlewares** (`apps/api/src/app.ts`). En-têtes de sécurité, refus des modifications venues d'une autre origine, puis `requireSession` : tout ce qui est monté après exige une session, y compris les chemins inconnus (401).
3. **Route** (`apps/api/src/routes/tasks.ts`). Le corps est validé par Zod (`parseBody`). Le projet est chargé par `loadProject` (`http/projects.ts`), qui filtre sur l'organisation de la session et répond 404 pour un projet invisible, de sorte qu'un identifiant ne révèle jamais l'existence d'un projet.
4. **Règle.** Une fonction de `@repo/core` (ici `canEditTasks`) dit si la personne peut modifier la tâche.
5. **Écriture.** Une action sensible écrit son entrée du journal d'audit dans la même transaction (`createAudited`, `http/audited.ts`).
6. **Diffusion.** `notify()` publie `project.changed` aux onglets ouverts de l'organisation (`realtime.ts`). Le message dit ce qui a changé, jamais le contenu : chaque onglet relit par l'API, qui applique les droits de son utilisateur (`apps/web/src/lib/realtime.ts`).

Les erreurs sont des `HttpError` (`http/errors.ts`) ; le JSON renvoyé est toujours `{ "error": "<code>" }`, et l'interface traduit le code en français (`apps/web/src/lib/messages.ts`).

## Données

- **Organisations.** Toute table métier porte `organization_id`, et toute requête filtre sur l'organisation active de la session ([ADR 0001](adr/0001-organisations-et-comptes.md)).
- **Droits à deux niveaux.** Rôle dans l'organisation (administrateur, direction, membre), puis rôle dans le projet (chef de projet, valideur, contributeur, invité). Ce qu'un rôle ne voit pas n'est pas envoyé au client.
- **Corbeille.** Projets, tâches, fichiers, dossiers et réunions sont d'abord marqués `deleted_at` ; le worker les supprime définitivement après 30 jours.
- **Migrations.** `pnpm db:generate` après un changement de `packages/db/src/schema/`. Une migration fusionnée n'est jamais modifiée.

## Documents en direct

Le cahier des charges et les notes de réunion sont des documents Yjs synchronisés par Hocuspocus (`apps/api/src/document-sync.ts`). L'état Yjs est stocké en base ; une copie en blocs JSON est réécrite à chaque enregistrement pour la lecture, la recherche et les versions. Les droits sont revérifiés à la connexion, chaque minute et à chaque changement d'équipe. Le serveur ne fait confiance à rien de ce que le client envoie : taille, forme et présence sont contrôlées ([ADR 0008](adr/0008-documents.md)).

## Fichiers

Chaque organisation choisit son stockage ([ADR 0007](adr/0007-stockage.md)). Les fichiers y sont rangés dans une arborescence lisible (`projets/<code> <nom>/…`), dont la clé se calcule et ne s'écrit jamais en base. Un dépôt passe par l'antivirus, le refus des exécutables et la lecture du type réel avant de rejoindre le projet ([ADR 0006](adr/0006-fichiers.md)).

## Tests

| Où | Outil | Ce qui est testé |
| --- | --- | --- |
| `packages/*/src/*.test.ts` | Vitest | Règles métier et pilotes de stockage (S3 et WebDAV contre de vrais serveurs) |
| `apps/api/test` | Vitest, Supertest | L'API contre de vrais PostgreSQL et Redis, droits compris |
| `e2e/` | Playwright | Les parcours clés dans un navigateur, sur le build de production |

`apps/api/test/access.test.ts` vérifie que chaque route exige une session, sauf celles déclarées publiques.

## Ajouter une fonctionnalité

1. Écrire la décision dans un ADR si elle engage le modèle de données ou les droits.
2. Les règles dans `packages/core`, avec leurs tests.
3. Le schéma dans `packages/db`, puis `pnpm db:generate`.
4. Les routes dans `apps/api/src/routes`, chargées par `loadProject`, avec leurs tests d'accès.
5. L'interface : requêtes et mutations optimistes dans `apps/web/src/lib`, composants dans `components`, page dans `routes`. Un raccourci clavier et une entrée dans la palette Ctrl K pour chaque action courante.
