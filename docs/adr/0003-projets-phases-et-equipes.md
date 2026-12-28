# ADR 0003 — Projets, phases et équipes

Date : 2026-11-28 · Statut : accepté

## Contexte

La v0.1 doit mener un projet de la création à la clôture. Il faut d'abord le modèle : le projet, ses phases ordonnées et les personnes qui y travaillent, avec des droits par projet (cahier des charges, « Utilisateurs et rôles »). Les maquettes Création et Projet fixent ce qu'on affiche : nom, client, dates, chef de projet, phases datées avec un responsable, équipe avec un rôle chacun, modules budget et achats en option.

## Décisions

1. **Trois tables** : `project`, `project_phase` (ordonnée par `position`, 0, 1, 2… sans trou) et `project_member` (une ligne par personne et par projet). Chacune porte `organization_id`. Les portes de phase, les tâches et le cycle de vie viendront dans les PR suivantes ; le statut existe déjà (`draft` par défaut).
2. **Un rôle de projet par personne** : chef de projet, valideur, contributeur ou invité. Seuls les membres de l'organisation peuvent rejoindre un projet ; un client ou un prestataire y entre par une invitation dans l'organisation (ADR 0001).
3. **Toujours un chef de projet.** À la création, celui qui crée devient chef de projet, sauf s'il en désigne un autre (il rejoint alors l'équipe comme contributeur). On ne peut ni retirer ni rétrograder le dernier chef de projet.
4. **Qui voit, qui modifie.** L'équipe voit son projet ; l'administrateur et la direction voient tous ceux de l'organisation. Le chef de projet modifie la fiche, les phases et l'équipe ; l'administrateur aussi, pour qu'un projet ne reste pas bloqué au départ de son chef. La direction lit sans modifier. Les règles sont dans `packages/core/src/projects.ts`.
5. **Isolation par organisation dans une seule fonction** : `loadProject` (`apps/api/src/http/projects.ts`) filtre toujours sur l'organisation active de la session. Un projet inconnu, d'une autre organisation ou invisible pour la personne répond **404** : un identifiant ne révèle jamais qu'un projet existe. La liste n'envoie que les projets visibles.
6. **Le responsable d'une phase fait partie de l'équipe.** Quand il quitte le projet, ses phases n'ont plus de responsable.
7. **Journal d'audit dans la même transaction** que la modification, pour la création et la modification d'un projet, les changements d'équipe et la suppression d'une phase : si l'entrée ne peut pas s'écrire, la modification est annulée. Les autres changements de phase (nom, dates, ordre) ne sont pas journalisés.
8. **Un projet clôturé est en lecture seule** : toute modification répond 409 `project_closed`.
9. **Identité d'un projet** : un **code court** (2 à 6 majuscules ou chiffres, commençant par une lettre), préfixe des numéros de tâche (LYO-1), unique dans l'organisation (409 `code_taken`). Sans code fourni, l'API en propose un à partir du nom (`suggestProjectCode`). Sa marque, l'**Orbite**, ne se choisit pas : son initiale, entourée d'un arc par phase, allumé une fois la phase validée (au-delà de huit phases, un arc continu). La liste des projets envoie pour cela le nombre de phases et de phases validées. Le projet garde aussi l'indice de sa **couverture** pastel, choisie à la création pour que l'aperçu corresponde au résultat, et le **modèle** d'origine, s'il y en a un.
10. **Annuler une création** : son auteur peut supprimer le projet dans les dix minutes (`DELETE /api/projects/:id`, sinon 409 `undo_expired`), pour le bouton « Annuler » qui suit « Créer le projet ». L'action est journalisée (`project.creation_undone`).
11. **Corbeille** : supprimer un projet le met à la corbeille (`POST /api/projects/:id/trash`, chef de projet ou administrateur, même clôturé), conformément au principe « une suppression passe par une corbeille ». Il disparaît partout (liste, page, modifications : 404), garde son code, et se restaure pendant 30 jours (`TRASH_RETENTION_DAYS`, `POST …/restore`, `GET /api/projects/trash`). Le worker le supprime ensuite définitivement chaque nuit (`purgeTrashedProjects`, `@repo/db`), avec ses phases et son équipe. Mise à la corbeille, restauration et suppression définitive sont journalisées (`project.trashed`, `project.restored`, `project.purged`, ce dernier sans acteur).
12. **Temps réel** : chaque modification publie `{ type: "project.changed", projectId }` à l'organisation, sans contenu. Les onglets ouverts relisent le projet par l'API, qui applique les droits.

## Conséquences

- Une personne retirée de l'organisation garde ses lignes `project_member` mais perd l'accès (la session n'a plus d'organisation active). Le nettoyage viendra avec l'écran de gestion des membres.
- Le code d'un projet à la corbeille reste pris jusqu'à sa suppression définitive : le restaurer ne crée jamais de conflit.
- Le worker accède désormais à la base (`DATABASE_URL`) pour ses tâches de maintenance.
- Les projets créés avant les codes ont reçu PRJ1, PRJ2… dans leur organisation (migration 0005).
- Les dates sont des dates calendaires (`YYYY-MM-DD`), sans fuseau horaire.
