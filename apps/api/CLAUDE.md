# API — consignes

Express sous `/api`, WebSocket de notification sous `/ws`, édition en direct sous `/ws/documents/<id>`. Une route charge, demande à `@repo/core` si l'action est permise, puis écrit. Vue d'ensemble : `docs/architecture.md`.

## Accès et sécurité

- Refus par défaut : dans `src/app.ts`, tout ce qui est monté après `requireSession` exige une session (les chemins inconnus répondent 401). Une route publique s'ajoute au-dessus, explicitement, et dans `test/access.test.ts`. Le JSON d'erreur est `{ "error": "<code>" }`.
- Toute modification sous `/api` venue d'une autre origine répond 403 `bad_origin` (`sameOrigin`, `http/session.ts`).
- Les en-têtes de sécurité (politique de contenu, `nosniff`, HSTS sous https…) sont posés par l'API (`http/security-headers.ts`, monté en premier), pas par Caddy ; `serve()` les remplace par la politique stricte d'un fichier.
- Toute route métier charge le projet par `loadProject` / `loadEditableProject` (`http/projects.ts`) : filtre sur l'organisation active, 404 pour un projet invisible, d'une autre organisation ou à la corbeille.
- Une action sensible écrit son entrée d'audit dans la même transaction (`createAudited`, `http/audited.ts` ; actions listées dans `packages/core/src/audit.ts`), puis `notify()` publie `project.changed`. Les e-mails partent ensuite, par la file `email` (`packages/queue`) : l'API dépose, le worker envoie.
- `realtime.publish(organizationId, message)` (`src/realtime.ts`) n'envoie qu'aux connexions de cette organisation ; session et origine vérifiées à l'ouverture, session revérifiée chaque minute.

## Authentification (Better Auth, `src/auth`, ADR 0001 et 0002)

- Inscription fermée. Un compte ne se crée que par `auth.api.provisionUser`, depuis l'installation ou l'acceptation d'une invitation. Ne jamais créer d'utilisateur autrement.
- Rôles d'organisation (admin, direction, membre) : plugin organisation, `auth/permissions.ts`. Rôles de projet : tables métier, logique dans `packages/core`.
- Membres : toujours par `/api/members` (`routes/members.ts`, règles `packages/core/src/members.ts`), jamais par `update-member-role`, `remove-member` ou `leave` de Better Auth (fermées dans `app.ts`). Un changement publie `members.changed`.
- Une organisation peut exiger la 2FA : `requireSession` répond 403 `two_factor_setup_required` tant qu'elle n'est pas activée (sauf `/api/me`, avec `allowPendingTwoFactor`).
- Un fournisseur de connexion (Google, Microsoft, OIDC) n'est actif que si ses variables sont renseignées (`.env.example`). Les événements de connexion sont journalisés par le plugin `auditTrail` (`auth/audit-trail.ts`).
- Photo de profil : stockée en base (`user_avatar`), type lu dans ses premiers octets (`sniffAvatarType`) ; `user.image` passe par `auth.api.updateUser` pour que le cache de session Redis suive.

## Projets, portes, tâches

- Un projet a toujours au moins un chef de projet ; le responsable d'une phase est membre du projet. Son auteur peut annuler sa création pendant dix minutes (`DELETE /api/projects/:id`).
- Une seule demande de validation en attente par projet ; on ne décide jamais sur sa propre demande ; sans personne d'autre pour décider, le chef de projet valide directement (auto-validation tracée). Une décision (`validation`) est écrite une fois et jamais modifiée. Une phase en examen ou terminée est figée.
- Une décision et ses effets (phase suivante, réserves, statut du projet) s'écrivent dans la même transaction que leurs entrées d'audit.
- Les numéros de tâche (RSW-12) sont donnés par `insertTasks` (`http/tasks.ts`), jamais réutilisés. Appeler `syncCriterion` après tout changement de statut, de critère ou de suppression d'une tâche. L'activité d'une tâche (`task_event`) n'est pas le journal d'audit.
- Les mentions `@` des commentaires sont trouvées côté serveur (`mentionsIn`) ; le mail part une seule fois, jamais à l'auteur.

## Fichiers et stockage (ADR 0006 et 0007)

- Le stockage est par organisation : `storages.current` dans une requête, `storages.forOrganization(id)` dans la corbeille ou la purge (`packages/db/src/storages.ts`). Pendant une migration, `lockProject` répond 409 `storage_migrating`.
- La clé d'un fichier sur le stockage ne s'écrit jamais en base : elle se calcule (`storageKey`). Toute route qui touche le stockage verrouille le projet (`lockProject`) et passe par `withMoves`, qui défait les déplacements si la transaction échoue.
- Un dépôt envoie les octets bruts en `application/octet-stream` (nom, dossier et type dans la requête ; autres types refusés en 415), puis passe l'antivirus (refus si ClamAV est injoignable), le refus des exécutables (`isBlockedFileName`) et la lecture du vrai type (`storedContentType`). `FILE_SCAN=off` est réservé aux tests.
- Un fichier qu'une version de document retient ne s'efface pas de la corbeille (`heldInTrash`). Les secrets d'un stockage sont chiffrés par `encryptSecret`.
- `POST /api/links/preview` (`http/link-preview.ts`) ne joint jamais une adresse interne.

## Documents en direct (ADR 0008)

- Yjs + Hocuspocus (`src/document-sync.ts`), poignée de main authentifiée dans `ws-auth.ts`. L'état Yjs est dans `document.ydoc` ; `content` (blocs JSON) en est l'instantané réécrit à chaque enregistrement. Le texte ne s'écrit jamais par REST.
- Droits : l'équipe écrit, la direction lit (connexion en lecture seule), les invités reçoivent 404. Revérifiés à la connexion, chaque minute et à chaque `project.changed` ou `members.changed`.
- Rien venant du client n'est cru : document illisible ou trop gros ramené au dernier enregistrement, état trop lourd compacté (`DOCUMENT_RESET_CODE`), présence réécrite depuis la session, budget de messages par connexion.
- Les commentaires d'un document sont en base (`document_thread`, `document_comment`), ni dans le texte ni dans Yjs.

## Comptes rendus (ADR 0009)

- Une réunion est un document `minutes` plus une ligne `meeting`. Une réunion terminée ne change plus qu'entre les mains de son auteur, du chef de projet ou d'un administrateur (`canEditMeeting`). Toute lecture de réunions filtre sur `deletedAt`.
- Décisions et actions s'écrivent dans les notes (blocs `decision` et `action`) ; le serveur tient leurs lignes à jour à chaque enregistrement (`syncNoteItems`, `src/meeting-notes.ts`, appelé par `document-sync.ts`).
- Une action devenue tâche (`meeting_action.task_id`) : la tâche fait foi ; cocher l'une change l'autre.

## Tests

Les tests de l'API tournent sur la vraie base (docker compose), fichier par fichier (`vitest.config.ts`) ; ils ouvrent de vrais WebSocket (`HocuspocusProvider`). Attendre un événement (`expect.poll`), jamais un délai fixe. Le harnais (`test/harness.ts`) remplace scrypt par un hachage rapide ; la production garde celui de Better Auth.
