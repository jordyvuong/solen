# CLAUDE.md — Ariane

Ariane (nom de code) : plateforme open source (AGPL v3) de gestion de projets de A à Z pour PME et indépendants. Un espace par projet : cahier des charges, comptes rendus, tâches, validation par étapes, fichiers chez le client, budget et achats en option, connecteurs (Slack, GitHub, Pennylane).

Le différenciateur est l'UX : une fonctionnalité qui viole un principe UX de `docs/cahier-des-charges.md` (fichier local, non versionné) n'est pas terminée. Le style visuel est décrit dans `DESIGN.md`, le thème shadcn dans `apps/web/src/index.css` (à garder lors de l'initialisation de shadcn). Maquettes de référence : https://claude.ai/artifact/P2nWqc7pDThuBZnKwx8zRz

## Langue

- Interface, documentation : français.
- Code, noms de variables, tables, API et messages de commit : anglais.

## Stack

- Front : React, Vite, TanStack Router, TanStack Query, Tailwind v4, shadcn/ui (Radix), cmdk, BlockNote.
- API : Express, WebSocket, Zod pour la validation des entrées.
- Données : PostgreSQL et Drizzle ; Redis et BullMQ pour les tâches de fond.
- Collaboration : Yjs et Hocuspocus. Authentification : Better Auth (OIDC).
- Stockage des fichiers : abstraction local, S3 et WebDAV.
- Tests : Vitest (règles métier), Playwright (parcours clés).
- Déploiement : Docker Compose et Caddy.

## Monorepo (pnpm workspaces)

```
apps/web       interface React
apps/api       API Express + WebSocket
apps/worker    tâches BullMQ (notifications, synchronisations, sauvegardes, purge de la corbeille)
packages/core  règles métier pures, sans I/O (portes de phase, seuils d'achat, droits)
packages/db    schéma Drizzle et migrations
packages/storage  abstraction du stockage de fichiers
packages/connectors/*  un paquet par connecteur
packages/ui    composants shadcn adaptés au thème Ariane
```

## Règles

- Les règles métier vivent dans `packages/core`, testées unitairement, et ne dépendent ni de la base ni du réseau.
- Toute mutation côté client est optimiste (TanStack Query) et se resynchronise par WebSocket.
- Aucune interaction courante ne doit afficher de chargement de plus de 300 ms.
- Chaque action courante a un raccourci clavier et une entrée dans la palette Ctrl+K.
- Les droits se vérifient côté API par projet et par rôle (administrateur, direction, chef de projet, valideur, contributeur, invité). Ce qu'un rôle ne voit pas n'est pas envoyé au client.
- Chaque action sensible (validation, refus, budget, suppression) écrit dans le journal d'audit.
- Un module désactivé est invisible dans l'interface.

Les paquets internes s'appellent `@repo/*` (préfixe neutre, indépendant du nom final du produit).

## Commandes

Node 22 (`nvm use`) et pnpm via corepack. Copier `.env.example` en `.env` au premier lancement.

```
docker compose up -d --wait   Postgres (5433), Redis (6380), Mailpit (mails de dev : http://localhost:8025), ClamAV (3310 ; premier démarrage : quelques minutes)
pnpm install
pnpm db:migrate               applique les migrations Drizzle
pnpm dev                      web (5173, proxy /api et /ws vers 3000), api (3000), worker
docker compose -f deploy/docker-compose.yml up -d   Ariane en production (Caddy, API, worker, Postgres, Redis, ClamAV) : `deploy/`, guide `docs/installation.md`
pnpm lint | pnpm typecheck | pnpm test | pnpm format   (les tests de l'API exigent docker compose)
pnpm --filter @repo/web build && pnpm e2e   Playwright : l'API sert le build, le worker envoie à Mailpit (base ariane_e2e)
pnpm db:generate              génère une migration après un changement de packages/db/src/schema/
pnpm --filter @repo/api auth:generate   régénère le schéma Better Auth après un changement de plugins
```

Les variantes `data-horizontal` et `data-vertical` des composants base-nova sont définies dans `index.css` (Base UI pose `data-orientation`). Ajouter un composant shadcn : `pnpm --filter @repo/ui component <composant>` (style base-nova, sur Base UI ; le script corrige l'import de `cn` que le CLI écrit mal). **Ne pas retoucher les classes des composants shadcn** (seuls les textes anglais lus par les lecteurs d'écran sont traduits, « Close » devient « Fermer ») : Ariane s'adapte par les variables du thème (`index.css`) ; shadcn fait foi sur les dimensions, rayons et animations (voir DESIGN.md). Base UI : `render={<Link … />}` au lieu de `asChild` (avec `nativeButton={false}` sur un `Button` rendu en lien), `onClick` sur les éléments de menu, `data-open` / `data-closed` pour les états. Champ de formulaire complet : `TextField` (`packages/ui`), bâti sur `Field` et `InputGroup`. Code à 6 chiffres (application d'authentification) : `CodeField`, bâti sur `InputOTP`, qui envoie le formulaire dès le sixième chiffre. Date : `DateField` (Calendar dans un Popover). Heure : `TimeField` (le `Select` de shadcn, au quart d'heure ; `from` pour une heure de fin, avec la durée), pas le champ natif `type="time"`. Texte libre avec suggestions : `SuggestField` (Autocomplete de Base UI, que shadcn n'a pas). Notifications brèves : Sonner (`toast`), monté dans la coque. Fichier en étiquette (fichiers d'une tâche, preuve d'un critère) : `Attachment` (shadcn) ; ses utilitaires `shimmer`, `scroll-fade-x` et `scrollbar-none` sont définis dans `index.css`. Si la CLI veut écraser un composant déjà présent (`button`…), elle s'arrête sans rien écrire : récupérer le fichier par `shadcn view` et n'adapter que ses imports. Un raccourci dans une ligne de `Command` va dans `CommandShortcut` (sinon la coche invisible de shadcn le décale). Composants propres à Ariane (mise en page, logo, QR code, frise des phases) : écrits à la main. Icônes génériques : `lucide-react` (version épinglée).

## Authentification

Better Auth, monté sur `/api/auth` (`apps/api/src/auth`). Décisions : `docs/adr/0001-organisations-et-comptes.md`.

- Inscription fermée. Un compte ne se crée que par `auth.api.provisionUser` (endpoint serveur), depuis l'installation ou l'acceptation d'une invitation. Ne jamais créer d'utilisateur autrement.
- Rôles d'organisation (admin, direction, membre) : plugin organisation, `apps/api/src/auth/permissions.ts`. Rôles de projet : tables métier, logique dans `packages/core`.
- Toute table métier porte `organization_id` ; toute requête filtre sur l'organisation active de la session.
- Refus par défaut : dans `apps/api/src/app.ts`, tout ce qui est monté après `requireSession` exige une session (les chemins inconnus répondent 401). Une route publique s'ajoute au-dessus, explicitement, et dans `test/access.test.ts`. Le JSON d'erreur est `{ "error": "<code>" }`.
- WebSocket (`apps/api/src/realtime.ts`) : session et origine vérifiées à l'ouverture, session revérifiée chaque minute ; `realtime.publish(organizationId, message)` n'envoie qu'aux connexions de cette organisation.
- Les mails passent par la file `email` (`packages/queue`) : l'API dépose, le worker envoie.
- Double authentification (TOTP, codes de secours), lien de connexion par e-mail, Google, Microsoft et OIDC : décisions dans `docs/adr/0002-securite-de-la-connexion.md`. Un fournisseur n'est actif que si ses variables sont renseignées (`.env.example`).
- Une organisation peut exiger la 2FA : `requireSession` répond 403 `two_factor_setup_required` tant qu'elle n'est pas activée (sauf `/api/me`, avec `allowPendingTwoFactor`).
- Membres : page `routes/_app/parametres_.membres.tsx` (invitations à plusieurs, rôle par personne, retrait avec reprise des projets : `components/invite-members.tsx`, `components/remove-member-dialog.tsx`), API `/api/members` (`apps/api/src/routes/members.ts`), règles `packages/core/src/members.ts`, décision 5 de l'ADR 0001. Ne jamais passer par `update-member-role`, `remove-member` ou `leave` de Better Auth (fermées dans `app.ts`). Un changement publie `members.changed`, qui rafraîchit `['organization']`, les projets et `['me']`.
- Journal d'audit : table `audit_log`, actions listées dans `packages/core/src/audit.ts`. Les événements de connexion sont écrits par le plugin `auditTrail` (`apps/api/src/auth/audit-trail.ts`) ; les autres actions sensibles appellent `audit()` dans leur route.
- Interface connectée : `apps/web/src/components/app-shell` (menu latéral unique repliable en icônes avec Ctrl B, barre du haut, palette Ctrl K, menu du profil). Une page déclare son nom pour le fil d'Ariane avec `staticData: { title }` et se compose de `PageHeader`, `PageTabs` et `PageBody` (`components/page.tsx`). Les entrées pas encore construites restent visibles et grisées : dans le menu latéral sans étiquette (une infobulle dit « bientôt »), ailleurs (boutons, onglets, sections) marquées « Bientôt ».
- Pages de réglages (Mon compte, Paramètres) : `components/settings.tsx` (`SettingsLayout` : menu de 220 px groupé Mon compte / Organisation / Serveur, colonne centrée de 1 120 px). Un réglage est une `SettingsRow` (titre et description à gauche, commande à droite) dans une seule carte par `SettingsSection`. Pas d'encadré gris dans une carte : un avertissement est une `Alert` `warning` sous la carte, une liste vide un `Empty` (shadcn).
- Photo de profil : recadrée et réduite à 256 px dans le navigateur (`components/profile-photo.tsx`), stockée en base (`user_avatar`), type lu dans ses premiers octets (`sniffAvatarType`, `@repo/core`). `PUT`/`DELETE /api/users/me/avatar` met à jour `user.image` par `auth.api.updateUser` (le cache de session Redis suit) ; `GET /api/users/:id/avatar` ne sert qu'aux membres de la même organisation. Toute personne s'affiche avec `UserAvatar` (photo, ou initiales).
- Côté web : `apps/web/src/lib/session.ts` (`meQuery`, `setupQuery`). La zone `_app` exige une session, la zone `_auth` regroupe les écrans hors connexion. Les messages d'erreur en français sont dans `lib/messages.ts`.

## Projets

Décisions : `docs/adr/0003-projets-phases-et-equipes.md`. Tables `project`, `project_phase`, `project_member` (`packages/db/src/schema/projects.ts`) ; droits et règles dans `packages/core/src/projects.ts` ; API sous `/api/projects` (`apps/api/src/routes/projects.ts`).

- Toute route métier charge le projet par `loadProject` / `loadEditableProject` (`apps/api/src/http/projects.ts`) : filtre sur l'organisation active, 404 pour un projet invisible ou d'une autre organisation.
- Une action sensible écrit son entrée d'audit dans la même transaction (`audited()` dans la route, `audit(entry, tx)`) ; ensuite `notify()` publie `project.changed` par WebSocket.
- Un projet a toujours au moins un chef de projet ; le responsable d'une phase est membre du projet.
- Un projet a un code court unique dans l'organisation (préfixe des tâches), une icône, une couverture et son modèle d'origine. Son auteur peut annuler sa création pendant dix minutes (`DELETE /api/projects/:id`). Supprimer un projet le met à la corbeille (restaurable 30 jours), puis le worker le supprime définitivement chaque nuit ; la corbeille est commune aux projets, tâches, fichiers, dossiers et réunions (page `/projets/corbeille`, `routes/_app/projets/corbeille.tsx`, données `lib/trash.ts` ; API `apps/api/src/routes/trash.ts` : `GET /api/trash`, `POST /api/trash/delete` pour supprimer définitivement maintenant, journalisé `*.erased` avec la personne ; restauration par la route de chaque type) ; un projet à la corbeille répond 404 partout (`loadProject`).
- Côté web : `lib/projects.ts` (requêtes sous la clé `['projects']`, libellés, dates), `lib/realtime.ts` (WebSocket : `project.changed` invalide `['projects']`). « Nouveau projet » ouvre une fenêtre de départ (`components/new-project-dialog.tsx`, ouverte par `useNewProject()` de `lib/new-project.ts`) : modèle, copie d'un projet ou page vierge. Création en trois écrans : `routes/_app/projets/nouveau.tsx` (`staticData.focus` : plein écran sans menu, fermé par Échap) ; le toast « Projet créé » propose d'annuler (Ctrl Z, `components/undo-creation.tsx`) ; page projet : `routes/_app/projets/$projectId.tsx` (son loader renvoie `{ crumb }` pour le fil d'Ariane). Le chef de projet et l'administrateur modifient le projet et ses phases dans des panneaux latéraux (`project-details-sheet.tsx`, `phases-sheet.tsx`), ouverts par `?modifier=projet|phases` depuis le menu « Plus d'actions », Ctrl K ou le clic droit sur le projet dans le menu latéral ; chaque changement passe par `useProjectChange` (`lib/project-change.ts`, optimiste, annulé avec la raison si l'API refuse). Glisser-déposer : dnd-kit, au clavier aussi.

## Portes et validations

Décisions : `docs/adr/0004-portes-et-validations.md`. Règles pures : `packages/core/src/gates.ts` (qui décide, issue d'une porte, cycle de vie) et `phase-gate.ts` (une phase se valide sur preuve) ; schéma : `packages/db/src/schema/gates.ts` ; routes : `apps/api/src/routes/project-gates.ts`.

- Une porte par passage (lancement, phase, recette), une seule demande en attente par projet. Toute l'équipe (pas les invités) demande la validation d'une phase ou de la recette, le chef de projet celle du lancement ; on ne décide jamais sur sa propre demande ; sans personne d'autre pour décider, le chef de projet valide directement (« Valider la phase », `POST /gates` avec `decision`, auto-validation tracée). L'approbation du lancement par la direction est un réglage de l'organisation (`organization_settings`, désactivé par défaut : le chef de projet démarre directement). Une décision (`validation`) est écrite une fois et jamais modifiée ; elle est générique pour servir aussi aux achats.
- Une phase en examen ou terminée est figée ; une phase commencée ne se supprime plus et garde sa place.
- Côté web : `lib/gates.ts` (porte en attente, phase en cours, qui décide), `lib/gate-actions.ts` (actions optimistes) ; carte « Pour sortir de… » et cycle de vie sur la page projet (`components/project-progress.tsx`) ; écran Validation : `routes/_app/projets/$projectId_.validations.$gateId.tsx` (V valide, R refuse) ; critères et valideurs dans le panneau des phases (`phase-gate-editor.tsx`) et à la création ; réglage : `routes/_app/parametres_.validations.tsx`.
- Chaque décision et son effet (phase suivante ouverte, réserves, statut du projet) s'écrivent avec leurs entrées d'audit dans la même transaction (`createAudited`, `apps/api/src/http/audited.ts`) ; les e-mails partent ensuite, sans bloquer.

## Tâches

Décisions : `docs/adr/0005-taches.md`. Règles : `packages/core/src/tasks.ts` ; schéma : `packages/db/src/schema/tasks.ts` ; routes : `apps/api/src/routes/tasks.ts`.

- Numéros par projet (RSW-12) donnés par `insertTasks` (`apps/api/src/http/tasks.ts`), jamais réutilisés. Toute l'équipe hors invités modifie les tâches.
- Les réserves d'une validation sont des tâches « Réserve » de la phase suivante. Une tâche liée à un critère le coche quand toutes ses tâches sont terminées (`syncCriterion`, à appeler après tout changement de statut, de critère ou de suppression).
- L'activité d'une tâche (`task_event`) n'est pas le journal d'audit ; seule la suppression y est inscrite.
- Côté web : `lib/tasks.ts` (requêtes sous la clé du projet, `useTaskChange` optimiste sur le tableau et le détail) ; tableau : `routes/_app/projets/$projectId_.taches.tsx` (filtres et tâche ouverte dans l'URL, `?tache=RSW-12`), `components/task-board.tsx` (dnd-kit : M saisit une carte au clavier, Espace l'ouvre), menu au clic droit d'une carte ou d'une ligne `components/task-menu.tsx` (ouvrir, en grand, copier le lien, statut, responsable, supprimer), vue Liste `components/task-list.tsx` (`?vue=liste`, un groupe par statut, Terminé replié, colonnes selon la largeur de la liste), vue Calendrier `components/task-calendar.tsx` (`?vue=calendrier&periode=semaine|planning&jour=`, ← → naviguent, A aujourd'hui, S M P changent de période ; calcul des jours dans `packages/core/src/calendar.ts` ; la grille est commune (`components/calendar-view.tsx`) avec la page `/calendrier` de tous les projets : `routes/_app/calendrier.tsx`, données `lib/calendar.ts`, API `apps/api/src/routes/calendar.ts`, création `components/calendar-task-dialog.tsx`), `components/task-detail.tsx` (panneau de détail `TaskDetail`, et grande fenêtre `TaskWindow` ouverte par Espace ou « Agrandir », `?agrandie=true`, K et J pour la tâche précédente ou suivante de la colonne). Une page place son action principale dans la barre du haut avec `TopBarAction`. Dans le menu latéral, le projet affiché déplie ses parties (`ProjectSubmenu`, `components/app-shell/sidebar.tsx`) : Vue d'ensemble, Tâches avec le nombre à terminer, puis les modules à venir, grisés ; un module que le projet n'utilise pas (budget) n'y figure pas. Les tâches de l'utilisateur, tous projets confondus : page `/mes-taches` (le menu porte les listes, l'accueil les résume et y mène), `components/my-tasks.tsx`, données `assignedTasksQuery` (avec les tâches terminées cette semaine) ; une tâche en liste est une `TaskRow` (`components/task-row.tsx`), terminée d'un clic par `useCompleteTask` (toast pour annuler). Page projet : bloc « Tâches de l'étape » (`components/phase-tasks.tsx`) ; chaque critère montre ses tâches liées. Les commentaires d'une tâche nomment des membres du projet avec `@` (`mentions` en base, trouvées côté serveur par `mentionsIn`, mail `task-mention` une seule fois, jamais à l'auteur) ; la zone de saisie et le menu `@` sont communs avec le cahier des charges (`components/comment-box.tsx`). Ctrl K cherche les tâches de l'utilisateur et celles du projet affiché, et propose « Nouvelle tâche » (`?nouvelle=true` sur le tableau).

## Fichiers

Décisions : `docs/adr/0006-fichiers.md`. Stockage : `packages/storage` (interface `Storage`, pilotes local, S3 et WebDAV choisis par `STORAGE_DRIVER` ; `describeStorage` (`contract.ts`) est la suite de tests commune aux trois, S3 et WebDAV tournent sur les services `s3-test` et `webdav-test` du docker compose ; écriture atomique) ; règles : `packages/core/src/files.ts` (noms, clés lisibles `projets/<code> <nom>/…`, droits, aperçu) ; schéma : `packages/db/src/schema/files.ts` ; routes : `apps/api/src/routes/files.ts` (sous `/api/projects/:id/files` et `/folders` ; versions sous `/files/:fileId/versions`, une restauration crée une version, `newVersion`) ; purge de la corbeille : `purgeTrashedFiles` (`packages/db/src/maintenance.ts`), lancée chaque nuit par le worker.

- Le stockage est par organisation (`docs/adr/0007-stockage.md`) : `StorageResolver` (`packages/db/src/storages.ts`) ; les routes de fichiers utilisent `storages.current` (l'organisation de la requête, posée par le routeur des projets) et la corbeille ou la purge `storages.forOrganization(organizationId)`. `lockProject` appelle `assertWritable` : 409 `storage_migrating` pendant une migration. Changer de stockage : `POST /api/organization/storage` (`routes/storage.ts`, page `routes/_app/parametres_.stockage.tsx`), le worker copie et vérifie chaque fichier (`migrateOrganizationStorage`, file `storage-migration`). Secrets chiffrés par `encryptSecret` (`BETTER_AUTH_SECRET`, aussi dans l'env du worker). `STORAGE_DRIVER` dans le `.env` impose un stockage à toutes les organisations.
- La clé d'un fichier sur le stockage ne s'écrit jamais en base : elle se calcule (`storageKey`). Toute route qui touche le stockage verrouille le projet (`lockProject`) et passe par `withMoves`, qui défait les déplacements si la transaction échoue.
- Un dépôt envoie les octets bruts en `application/octet-stream` (nom, dossier et type dans la requête) : aucun analyseur de corps ne les lit, et les autres types sont refusés (415). Il passe par l'antivirus (`Scanner` de `@repo/storage`, ClamAV ; refus si injoignable), le refus des exécutables (`isBlockedFileName`) et la lecture du vrai type (`storedContentType`). Variables : `STORAGE_DIR`, `FILE_MAX_MB`, `FILE_SCAN` (`off` pour les tests seulement), `CLAMAV_URL`.
- Les en-têtes de sécurité de toute réponse (politique de contenu, `nosniff`, HSTS sous https…) sont posés par l'API (`apps/api/src/http/security-headers.ts`, monté en premier dans `app.ts`), pas par Caddy ; `serve()` les remplace par la politique stricte d'un fichier. Un écran qui a besoin d'une ressource interdite par la politique fait échouer l'e2e (violations lues dans la console).
- Toute modification sous `/api` venue d'une autre origine répond 403 `bad_origin` (`sameOrigin`, `http/session.ts`).
- Côté web : `lib/files.ts` (requêtes sous la clé du projet, `uploadFile` avec progression, `useFilesChange` optimiste), page `routes/_app/projets/$projectId_.fichiers.tsx` (`?dossier=`, `?fichier=` ouvre l'aperçu `components/file-preview.tsx` avec les versions, ← et → passent au fichier voisin, V dépose une nouvelle version (`POST /files/:fileId/versions`, quel que soit le nom envoyé) ; D dépose, N crée un dossier, F2 renomme, Suppr met à la corbeille, Ctrl Z annule ; sélection multiple par cases, Maj + clic, Ctrl A, barre « N sélectionnés » ; un dépôt refusé ouvre `components/upload-refusals.tsx`, chaque fichier avec sa raison ; fichiers d'une tâche : `components/task-files.tsx` (`/api/projects/:id/tasks/:taskId/files`, dépôt rangé sous « Tâches ») ; sélecteur `components/project-file-picker.tsx`, aussi pour la preuve d'un critère (`EvidencePopover` et `EvidenceChip`, `components/evidence.tsx` : fichier cherché ou déposé sous « Preuves », ou lien vérifié par `POST /api/links/preview`, `apps/api/src/http/link-preview.ts`, qui ne joint jamais une adresse interne) ; le bouton Corbeille ouvre la corbeille commune filtrée), rangées et menus `components/project-files.tsx`.

## Documents

Décisions : `docs/adr/0008-documents.md`. Règles : `packages/core/src/documents.ts` (types, sections du cahier des charges, droits, forme des blocs) ; schéma : `packages/db/src/schema/documents.ts` ; routes : `apps/api/src/routes/documents.ts` (`GET`/`POST /api/projects/:id/spec` seulement : le texte ne s'écrit pas par REST). Documents de référence (appel d'offres, cahier des charges du client ; table `document_file`) : routes `/spec/files` dans `routes/files.ts` (`registerLinkedFiles`, commun avec les fichiers d'une tâche), côté web `components/spec-references.tsx` sur `components/linked-files.tsx`. Validation et versions (ADR 0008, point 12) : `routes/document-versions.ts` et `http/spec-versions.ts` (photo du texte et des fichiers, règles de la recette, gel au lancement approuvé) ; un fichier qu'une version retient ne s'efface pas de la corbeille (`heldInTrash`, `@repo/db`) ; côté web `lib/document-versions.ts`, `components/spec-version-bar.tsx` et `spec-version-view.tsx` (`?version=`). Comparaison avec une version (ADR 0008, point 13) : règle pure `packages/core/src/document-diff.ts`, route `GET /spec/compare` (`routes/document-versions.ts`), côté web `lib/document-compare.ts` (requêtes, raccourci C), `components/spec-compare.tsx` et `diff-article.tsx` (`?comparer=<id>`, `derniere` pour la version en vigueur). Commentaires (ADR 0008, point 14) : en base (`document_thread`, `document_comment`), ni dans le texte ni dans Yjs ; règles pures `packages/core/src/document-comments.ts` (ancre, droits, mentions), routes `routes/document-comments.ts` (`/spec/comments`), côté web `lib/document-comments.ts` (requêtes, changements optimistes), `lib/comment-marks.ts` (surlignage par décorations ProseMirror, ancres relatives Yjs), `components/spec-comments.tsx` ; `document.comments` rafraîchit les onglets, `@nom` écrit au membre cité (`document-mention`).

- Un document est édité en direct : Yjs + Hocuspocus dans l'API (`apps/api/src/document-sync.ts`, un WebSocket par document sur `/ws/documents/<id>`, branché sur le serveur HTTP dans `index.ts` ; authentification de la poignée de main partagée avec `/ws` dans `ws-auth.ts`). L'état Yjs est dans `document.ydoc`, `content` (blocs JSON) en est l'instantané réécrit à chaque enregistrement ; `revision` est un simple compteur. Les droits (équipe écrit, direction lit en connexion lecture seule, invités 404) sont vérifiés à la connexion, chaque minute et à chaque `project.changed` ou `members.changed` (`documents.onPublished`). Rien venant du client n'est cru (ADR 0008, point 10) : document illisible ou trop gros ramené au dernier enregistrement et état trop lourd compacté (code `DOCUMENT_RESET_CODE`, la page jette sa copie), présence réécrite depuis la session (`presenceColor`, `@repo/core`), budget de messages par connexion. Fragment Yjs : `prosemirror` (celui de `@blocknote/server-util`, qui convertit les blocs d'un document encore sans `ydoc`).
- Côté web : `lib/documents.ts` (`specQuery`, état d'enregistrement), `lib/live-document.ts` (`useLiveDocument` : copie Yjs, état de connexion, collègues présents), page `routes/_app/projets/$projectId_.cahier-des-charges.tsx` (barre du document, titre, Plan des titres, « modifient aussi »), éditeur `components/document-editor.tsx` (`@blocknote/shadcn` avec `withCollaboration`, curseurs nommés). Les couleurs de BlockNote suivent le thème (`index.css`, bloc `.bn-container`), sans toucher aux composants shadcn ; la barre de mise en forme est composée dans `SelectionToolbar` (`document-editor.tsx`) et réglée en CSS (`.bn-formatting-toolbar` ; BlockNote apporte ses propres composants shadcn et son CSS arrive après le nôtre : un sélecteur doit être plus précis que le sien). Les tests de l'API ouvrent de vrais WebSocket (`HocuspocusProvider` de `@hocuspocus/provider`) ; `document.changed` rafraîchit « Modifié par… ».

## Comptes rendus

Décisions : `docs/adr/0009-comptes-rendus.md` (PR 1 : réunions, notes, décisions, actions ; PR 2 en deux temps : séries, réunion suivante et actions reportées, puis page des décisions et corbeille (la page des décisions est faite) ; PR 3 : envoi par e-mail (fait : `POST …/minutes` dans `routes/meetings.ts`, modèle `meeting-minutes` du worker, relecture `components/meeting-minutes-dialog.tsx` ouverte par « Terminer la réunion » ou « Renvoyer le compte rendu »), puis export et Calendrier). Règles pures : `packages/core/src/meetings.ts` ; schéma : `packages/db/src/schema/meetings.ts` ; routes : `apps/api/src/routes/meetings.ts` (`/api/projects/:id/meetings`).

- Une réunion est un document `minutes` (notes en direct, comme le cahier des charges) plus une ligne `meeting` ; l'ordre du jour, les décisions et les actions sont des lignes, pas du texte. Droits des documents (équipe écrit, direction lit, invités 404) ; une réunion terminée ne change plus qu'entre les mains de son auteur, du chef de projet ou d'un administrateur (`canEditMeeting`). Supprimer une réunion la met à la corbeille commune (`meeting.deleted_at` : elle disparaît partout, ses notes en direct comprises ; « Annuler » dans le toast, restauration `POST …/restore`, purge de nuit après 30 jours ; toute nouvelle lecture de réunions filtre sur `deletedAt`) ; les tâches créées restent.
- Séries (`meeting_series`, ADR point 7) : seul le rythme est gardé ; « Préparer la suivante » (`POST …/next`, `components/meeting-next.tsx`, touche S) reprend titre, lieu, participants et points non traités de la dernière réunion, à la date de `nextOccurrence` calculée par le navigateur. `detail.carried` donne les actions non terminées de toutes les réunions précédentes de la série.
- Décisions du projet (ADR point 9) : `GET /api/projects/:id/decisions` (toutes les décisions, réunion la plus récente d'abord), page `routes/_app/projets/$projectId_.decisions.tsx` (`/projets/:id/decisions`, d'après la maquette Décisions : par mois puis par réunion, recherche côté navigateur sans accents (touche `/`), filtres « Proposée par » et « Réunion » ; sans la barre Réunions / Décisions ni la colonne de réunions de la maquette) ; lien en bas de la liste des réunions et entrée Ctrl K.
- Une action devient une vraie tâche par « Créer la tâche » (`meeting_action.task_id`) : ensuite la tâche fait foi (titre, responsable, échéance, statut), cocher l'action change la tâche et inversement.
- Côté web : `lib/meetings.ts` (requêtes sous la clé du projet, `useMeetingChange` optimiste), page `routes/_app/projets/$projectId_.comptes-rendus.tsx` (`?reunion=`, `?nouvelle=true`), `components/meeting-view.tsx` (les notes sont la page ; ordre du jour, décisions et actions dans un panneau à droite, dessous quand la vue est étroite), `meeting-sections.tsx`, `meeting-dialog.tsx` ; touches N (réunion), O (point), D (décision), A (action) via `useKeyShortcut` (`lib/key-shortcut.ts`) ; `meeting.changed` rafraîchit les onglets.

## Branches et versions

Voir `CONTRIBUTING.md`. En bref : on ne commite jamais sur `main` ; une branche courte par changement (`feat/…`, `fix/…`, `chore/…`), PR, CI verte, squash merge. Titres de PR et commits au format Conventional Commits, en anglais : le titre de PR devient le commit sur `main`. Une seule version SemVer pour le dépôt. Publication automatisée par release-please (`docs/publication.md`) : ne jamais éditer `CHANGELOG.md` ni la version à la main.

L'API interne vit sous `/api` sans numéro de version ; l'API publique future sera sous `/api/v1`. Image de production unique (`Dockerfile`) : `api` (sert aussi l'interface compilée), `worker`, `migrate`.

## Feuille de route

v0.1 cœur (projets, phases, tâches, validation d'étape) → v0.2 documents et édition à plusieurs → v0.3 intégrations → v0.4 budget et achats → v0.5 quotidien (accueil, Ctrl+K, import) → v1.0.
