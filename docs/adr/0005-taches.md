# ADR 0005 — Tâches

Date : 2026-11-29 · Statut : accepté

## Contexte

Les tâches sont le dernier gros morceau de la v0.1. Le cahier des charges les veut avec un responsable, une échéance, un statut, une priorité, des sous-tâches, des dépendances et des commentaires ; la maquette Tâches montre un tableau en quatre colonnes, des numéros préfixés par le code du projet, des étiquettes, un critère lié et un panneau de détail avec l'activité. Restaient à trancher : qui modifie une tâche, si elle appartient à une phase, ce que deviennent les réserves d'une validation, et le lien avec les critères de sortie.

## Décisions

1. **Numéros** : chaque tâche reçoit le numéro suivant du projet (`project.task_counter`), affiché avec le code court (RSW-12). Un numéro n'est jamais réutilisé, même après une suppression.
2. **Toute l'équipe travaille sur les tâches**, invités mis à part : chef de projet, valideurs et contributeurs créent, déplacent et modifient toutes les tâches du projet (`canEditTasks`). Un administrateur peut intervenir. Les invités et la direction lisent ; quiconque voit le projet commente. Un projet clôturé est en lecture seule.
3. **Statuts** : à faire, en cours, en revue, terminé (les colonnes de la maquette). Priorité : aucune, basse, moyenne, haute, urgente. Le rang d'une carte dans sa colonne est un nombre décimal (`rankBetween`), pour glisser-déposer sans renuméroter les autres.
4. **La phase est facultative** : une nouvelle tâche va dans la phase en cours ; elle peut changer de phase ou rester hors phase (tâche transverse).
5. **Les réserves deviennent des tâches** étiquetées « Réserve » dans la phase suivante (au projet après la dernière), comme le prévoit le cahier des charges. Les réserves existantes ont été converties (migration 0011) ; « lever » une réserve termine sa tâche.
6. **Une tâche peut prouver un critère** de sa phase : quand toutes les tâches liées à un critère sont terminées, il se coche seul (`checked_by_tasks`) ; il se décoche si l'une d'elles rouvre, seulement s'il avait été coché ainsi et jamais une fois la phase terminée. Un critère coché ou levé à la main ne bouge plus. Changer de phase retire le critère d'une tâche.
7. **Sous-tâches** : une liste à cocher dans la tâche, pas des tâches imbriquées. **Dépendances** : « attend telle tâche », dans le même projet, sans boucle (`wouldCycle`) ; une carte qui attend une tâche ouverte est marquée bloquée.
8. **Activité** : chaque changement suivi (statut, responsable, phase, échéance, priorité, titre, critère) est noté dans `task_event`, affiché avec les commentaires. Ce n'est pas le journal d'audit : seule la suppression d'une tâche y est inscrite. Une tâche supprimée est cachée et se restaure (le toast « Annuler ») ; elle disparaît avec son projet à la purge.

## Conséquences

- Règles pures : `packages/core/src/tasks.ts` ; schéma : `packages/db/src/schema/tasks.ts` ; routes : `apps/api/src/routes/tasks.ts` (sous `/api/projects/:id/tasks`), `GET /api/projects/assigned-tasks` pour « Mes tâches ».
- Calendrier (vue d'un projet, `?vue=calendrier`) : les tâches à leur échéance, les réunions, la fin de chaque étape et la livraison, en semaine, mois ou planning (liste du mois). Une tâche et une réunion prévue se déplacent par glisser-déposer (M au clavier) ; une réunion terminée garde sa date. Semaine sans grille horaire : une tâche n'a pas d'heure. Le filtre d'étape y vaut « toutes » par défaut. L'abonnement Google ou Outlook reste à venir.
- Page Calendrier (`/calendrier`, à la place de « Réunions » dans le menu) : la même grille pour tous les projets visibles, par `GET /api/projects/calendar` (un invité ne reçoit aucune réunion). Elle s'ouvre sur « Moi » (mes tâches, les réunions où je suis participant, les étapes et livraisons de mes projets) et retient sur l'appareil le choix « Moi / Tout » ; un filtre par projet. Une tâche s'y crée en choisissant son projet (le dernier utilisé est proposé) et revient à son auteur s'il est dans l'équipe ; un clic sur une tâche l'ouvre dans son projet.
- Plus tard : vue Gantt, mentions (@) dans la description d'une tâche, fichiers joints, tâches types des modèles, PR GitHub liées.
- Mentions (@) dans les commentaires : les membres du projet, invités compris, sont nommables ; le serveur retrouve les noms (`mentionsIn`, `packages/core`), les garde dans `task_comment.mentions` et écrit une fois à chaque personne nommée, jamais à l'auteur ; une modification n'écrit qu'aux noms ajoutés.
