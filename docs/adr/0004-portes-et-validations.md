# ADR 0004 — Portes et validations

Date : 2026-11-29 · Statut : accepté

## Contexte

Le différenciateur d'Ariane : « une phase ne se ferme que sur preuve ». Le cahier des charges fixe le cycle de vie d'un projet (brouillon, validé, en cours, recette, clôturé), les règles des portes de phase (critères cochés ou levés par le valideur, refus commenté, validation avec réserves) et le mode solo (auto-validation tracée). La maquette Validation montre l'examen d'une demande. Restaient à trancher : si et par qui le lancement est approuvé, comment se clôture un projet, qui peut valider une phase, et si l'on peut demander une validation avant que tout soit coché.

## Décisions

1. **Une porte pour chaque passage** (`gate`) : le lancement (brouillon → validé), chaque phase (en cours → terminée), la recette. Une seule demande en attente par projet à la fois (index unique partiel). Le cycle :
   `brouillon` —porte de lancement, si l'organisation la demande→ `validé` —« Démarrer »→ `en cours` (portes de phase, une par une) —dernière phase validée→ `recette` —porte de recette, puis « Clôturer »→ `clôturé`.
2. **L'approbation du lancement est un réglage de l'organisation, désactivé par défaut** (`organization_settings.launch_approval`, Paramètres, administrateurs seulement, journalisé). Le cahier des charges rend les règles de validation configurables ; imposer une approbation à chaque projet retarderait le démarrage (« Rapide à démarrer ») et n'a pas de sens en mode solo. Désactivé, le chef de projet démarre son projet directement depuis le brouillon (le journal note `launchApproved: false`). Activé, une personne de la direction ou un administrateur approuve le lancement, puis le chef de projet démarre. Tant que le cahier des charges n'existe pas (v0.2), la direction approuve le projet lui-même (fiche, phases, équipe) ; plus tard, elle figera aussi la version 1 du cahier des charges. Une demande de lancement faite avant la désactivation doit être retirée avant de démarrer.
3. **Les valideurs d'une phase** sont choisis dans l'équipe parmi les valideurs et chefs de projet (`phase_approver`). Tous doivent approuver ; un seul refus suffit à refuser. Sans valideur désigné, le chef de projet (ou un administrateur) valide seul : c'est une auto-validation, tracée (`selfValidation` dans le journal), comme le mode solo du cahier des charges. La recette est validée par les valideurs du projet (rôle Valideur), à défaut par le chef de projet.
4. **On peut demander la validation d'une phase dès qu'elle a au moins un critère**, même non coché : le valideur tranche. La validation reste bloquée (`evaluatePhaseGate`, 409 `gate_blocked`) tant qu'un critère n'est ni coché ni levé ; seul un valideur de la phase en cours d'examen peut lever un critère, avec une raison (journalisé). Une preuve est un lien saisi (http ou https) ; les preuves automatiques (PR fusionnée, fichier déposé) viendront avec les connecteurs et les fichiers.
5. **Trois décisions** : valider, valider avec réserves, refuser. Un refus exige un commentaire et renvoie la phase en cours. Les réserves deviennent des lignes `reservation` rattachées à la phase suivante (au projet après la dernière) ; elles deviendront des tâches quand les tâches existeront.
6. **La validation est générique** (`validation` : `subject_type`, `subject_id`) : elle porte aujourd'hui sur une porte, demain sur une demande d'achat, sans migration. Une personne décide une fois par porte (index unique) ; une décision n'est jamais modifiée.
7. **Une phase en examen ou terminée est figée** : ses critères, ses valideurs et son existence. Une phase commencée ne se supprime plus, et les phases commencées gardent leur place quand on réordonne (`canReorderPhases`). Les dates réelles (`started_at`, `completed_at`) servent au bilan.
8. **Le chef de projet clôture** après une recette validée : le projet passe en lecture seule (`closed_at`). Le bilan (dates prévues et réelles) s'affiche à ce moment.
9. **Journal et notifications** : demande, retrait, chaque décision, décision finale, levée d'un critère, changement de valideurs, démarrage et clôture sont journalisés dans la même transaction. Les valideurs reçoivent un e-mail à la demande (la direction pour un lancement), le demandeur un e-mail à la décision ; une panne de la file n'annule jamais une décision déjà écrite.

## Révision du 29 novembre 2026 : qui demande, qui décide

À l'usage, le chef de projet demandait la validation puis la décidait lui-même dès que la phase n'avait pas d'autre valideur : il se demandait l'autorisation à lui-même. Trois règles remplacent les points 3 et 4 sur ces questions (règles dans `packages/core/src/gates.ts`) :

1. **On ne décide jamais sur sa propre demande** (`decidingApprovers`) : les valideurs désignés décident, sauf le demandeur. S'il en reste, eux seuls décident, et tous doivent approuver ; un chef de projet valideur de sa phase ne valide donc pas sa propre demande.
2. **Sans personne d'autre pour décider, pas de demande** (`canValidateDirectly`) : le chef de projet (ou un administrateur) valide directement la phase ou la recette, en une étape (« Valider la phase »), toujours sur preuve ; il peut lever lui-même un critère, avec une raison. La demande et sa décision s'écrivent ensemble (`POST /gates` avec `decision`), tracées comme auto-validation (`selfValidation`). Une demande simple dans ce cas est refusée (409 `validate_directly`), et une validation directe par quelqu'un d'autre aussi (403).
3. **Toute l'équipe demande** (`canRequestGate`) : pour une phase ou la recette, chef de projet, valideurs et contributeurs (pas les invités) ; ceux qui ont fait le travail savent quand il est fini. Sans valideur, le chef de projet est prévenu et décide. Le lancement reste demandé par le chef de projet. Le demandeur ou le chef de projet retire une demande.

## Conséquences

- Les règles pures sont dans `packages/core/src/gates.ts` et `phase-gate.ts`, les routes dans `apps/api/src/routes/project-gates.ts`, le schéma dans `packages/db/src/schema/gates.ts`.
- Plus tard, comme le prévoit le cahier des charges : relance après 48 h et remontée après 5 jours ouvrés, délégation d'un valideur absent, décision depuis Slack ou par un lien dans le mail, validation par un invité externe sans compte, blocage par les achats (module achats).
