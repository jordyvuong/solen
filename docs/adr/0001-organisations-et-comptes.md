# ADR 0001 — Organisations et création des comptes

Date : 2026-11-26 · Statut : accepté

## Contexte

Le cahier des charges laissait ouverte la question « Multi-organisation dès la v0.1, ou une instance par client seulement ? ». Le mode par défaut est une installation par PME, mais le mode « Hébergé par toi » suppose d'accueillir plusieurs clients sur un même serveur.

Une **organisation** est l'entreprise ou l'indépendant qui utilise Ariane : ses membres, ses projets, ses droits. Le client d'un projet (par exemple le commanditaire d'une vidéo) n'est pas une organisation : ses interlocuteurs sont des invités sur le projet. Une équipe interne n'en est pas une non plus.

## Décisions

1. **Plusieurs organisations dans le modèle, une seule visible dans l'interface.** Toute donnée métier porte un `organizationId` et l'API filtre toujours dessus. Tant qu'un utilisateur n'appartient qu'à une organisation, l'interface ne mentionne pas la notion (pas de sélecteur).
2. **Comptes sur invitation uniquement.** L'inscription libre est fermée. Un compte naît de deux façons seulement : la première installation (le premier compte devient administrateur et crée l'organisation) et l'acceptation d'une invitation. Techniquement : un endpoint Better Auth réservé au serveur (`provisionUser`) et le contrôle `user.validateUserInfo`, qui refuse toute autre création, y compris par Google, Microsoft ou OIDC.
3. **Rôles à deux niveaux.** Organisation : administrateur, direction, membre (plugin organisation de Better Auth). Projet : chef de projet, valideur, contributeur, invité (tables propres, avec les projets).
4. **Lien invité sans compte reporté** aux portes de phase : c'est un lien signé pour une validation précise, pas un compte.
5. **Gestion des membres par les administrateurs** (page Paramètres → Membres, ajoutée en novembre 2026). On invite plusieurs personnes d'un coup, chacune avec son rôle ; réinviter une adresse renvoie un lien neuf et annule le précédent. L'organisation garde toujours un administrateur, et personne ne change son propre rôle ni ne se retire soi-même : un autre administrateur s'en charge. Retirer quelqu'un est refusé tant qu'il est le seul chef d'un projet (corbeille comprise) : la fenêtre de retrait demande qui reprend chacun de ces projets. Le retrait, dans une seule transaction avec ses entrées d'audit, sort la personne de toutes les équipes et des valideurs, libère ses phases et ses tâches non terminées (les tâches terminées gardent leur responsable), puis ferme ses sessions si elle n'appartient à aucune autre organisation. Les routes de Better Auth qui contourneraient ces règles (`update-member-role`, `remove-member`, `leave`) sont fermées.

## Conséquences

- Proposer l'hébergement de plusieurs clients ne demandera ni migration ni réécriture des requêtes.
- Chaque nouvelle table métier doit porter `organization_id`, et chaque requête doit le filtrer : c'est vérifié en revue (modèle de PR) et par les tests de droits.
- Créer un compte par un autre chemin que `provisionUser` est refusé par conception.
- Plus tard : domaine autorisé par organisation (par exemple `@ariane.com`) pour l'entrée par Google ou Microsoft sans invitation.
