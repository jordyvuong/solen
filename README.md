<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/solen-logo-fond-sombre.svg" />
    <img src="docs/brand/solen-logo-fond-clair.svg" alt="Solen" height="48" />
  </picture>
</h1>

Plateforme open source de gestion de projets de A à Z, pour les PME et les indépendants. Un espace par projet, qui en couvre tout le cycle de vie : cahier des charges, comptes rendus, tâches, validations, fichiers et, en option, budget et achats. Elle s'installe chez vous, et vos fichiers restent sur le stockage de votre choix.

**Ce qui la distingue : une phase ne se ferme que sur preuve.** Chaque phase a ses critères, ses livrables et ses valideurs, et ne passe à la suivante qu'une fois validée et tracée. L'interface vise la rapidité : mises à jour immédiates, raccourcis clavier, palette de commandes (Ctrl K).

## Où en est le projet

Solen est encore avant la 1.0 : la dernière version et ses notes sont dans les [releases](https://github.com/jordyvuong/solen/releases). Disponible aujourd'hui :

- **Comptes et organisation** : inscription sur invitation, double authentification, connexion par lien, Google, Microsoft ou SSO (OpenID Connect), rôles, actions sensibles inscrites au journal d'audit.
- **Accueil selon le rôle** : ce qui vous attend et votre semaine ; les décisions, les retards de l'équipe et la santé des projets pour les chefs de projet ; le portefeuille et les échéances pour la direction.
- **Projets** : créés depuis un modèle, par copie ou à partir de zéro ; phases, équipes et rôles par projet ; corbeille restaurable pendant 30 jours.
- **Validations** : une porte par passage de phase, des critères prouvés par un fichier ou un lien, des valideurs, des réserves qui deviennent des tâches.
- **Tâches** : tableau, liste et calendrier, sous-tâches, dépendances, commentaires avec mentions ; « Mes tâches » pour traiter les siennes sur place, tous projets confondus, et un calendrier commun.
- **Cahier des charges** : édité à plusieurs en direct, commenté, validé et conservé en versions que l'on peut comparer.
- **Comptes rendus** : réunions avec ordre du jour, notes en direct, décisions et actions qui deviennent des tâches, compte rendu envoyé par e-mail ; réunions récurrentes et page des décisions du projet.
- **Fichiers** : dossiers, versions, aperçu, antivirus (ClamAV) à chaque dépôt, rangés sur le disque du serveur, un stockage compatible S3 ou un partage WebDAV, au choix de chaque organisation.
- **Slack** : un canal par projet où les étapes sont annoncées, les comptes rendus publiés dans le canal de votre choix, et un message gardé dans Solen comme décision, tâche, preuve ou point de la prochaine réunion. Sans adresse publique à ouvrir.
- **Mises à jour** : les administrateurs sont prévenus des nouvelles versions, et chacun voit les nouveautés de la sienne.
- **Sauvegarde** : une commande réunit la base et les fichiers dans une archive, une autre la [restaure](docs/installation.md#sauvegarder-et-restaurer), y compris sur un serveur neuf. Chaque nuit, elle peut partir chiffrée vers une autre machine, avec un e-mail en cas d'échec.
- **Export d'un projet** : une archive lisible sans Solen (fichiers, documents et comptes rendus en Markdown, tâches et décisions en CSV).

À venir : GitHub et Pennylane, budget et achats, invités externes, import depuis Notion, Trello, Asana ou un CSV.

## Installation

Solen s'installe avec Docker Compose, HTTPS automatique compris : voir [docs/installation.md](docs/installation.md), qui explique aussi comment [mettre à jour](docs/installation.md#mettre-à-jour).

Votre serveur demande à GitHub, au plus une fois par jour, si une nouvelle version existe, sans rien envoyer de votre installation. `UPDATE_CHECK=false` coupe cette vérification.

## Développement

Prérequis : Node 22 (`nvm use`), pnpm (`corepack enable`), Docker.

```sh
cp .env.example .env
docker compose up -d --wait
pnpm install
pnpm db:migrate
pnpm dev
```

Interface sur http://localhost:5173, API sur http://localhost:3000. Les mails de développement arrivent dans Mailpit (http://localhost:8025).

```sh
pnpm lint && pnpm typecheck && pnpm format:check
pnpm test                                  # les tests de l'API demandent docker compose
pnpm --filter @repo/web build && pnpm e2e  # parcours complet dans un navigateur (Playwright)
```

Le dépôt est un monorepo pnpm : `apps/web` (React), `apps/api` (Express), `apps/worker` (tâches de fond), et `packages/` pour les règles métier (`core`), la base (`db`), le stockage (`storage`), les files de tâches (`queue`) et les composants (`ui`). [docs/architecture.md](docs/architecture.md) en donne la vue d'ensemble.

## Documentation

- [Architecture](docs/architecture.md) : les paquets, le chemin d'une requête, le temps réel, les tests.
- [Décisions d'architecture](docs/adr/) : un fichier par décision (comptes, sécurité, projets, validations, tâches, fichiers, stockage, documents, comptes rendus, Slack, mises à jour, sauvegardes).
- [Installation](docs/installation.md) et [publication des versions](docs/publication.md).
- [DESIGN.md](DESIGN.md) : le style visuel.
- [CONTRIBUTING.md](CONTRIBUTING.md) : branches, commits, versions, notes de version en français.

## Licence

[GNU AGPL v3](LICENSE). Vous pouvez utiliser, modifier et vendre un service fondé sur Solen ; si vous le proposez en ligne à des tiers, vous devez publier vos modifications sous la même licence.
