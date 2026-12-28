# 0011 — Mises à jour et notes de version

Date : 2026-12-28. Statut : accepté.

## Contexte

Solen s'installe chez ses utilisateurs : nous ne savons pas qui l'héberge, et ne pouvons prévenir personne. Sans signal, une instance reste sur une version ancienne, failles comprises. Le cahier des charges interdit la télémétrie par défaut.

## Décision

- **Les notes viennent de release-please**, en français (voir `CONTRIBUTING.md`). La version installée les lit dans le `CHANGELOG.md` livré dans l'image : « Quoi de neuf » marche sans réseau.
- **L'API demande à GitHub les releases publiées**, au plus une fois par jour et seulement quand un administrateur utilise Solen. Rien sur l'instance n'est envoyé ; GitHub voit l'adresse du serveur. Activée par défaut, coupée par `UPDATE_CHECK=false`.
- **Signaler sans interrompre** : une ligne au-dessus du profil (« Solen X disponible » pour les administrateurs, « Quoi de neuf » pour tous), une entrée dans Ctrl K et une page Paramètres → Mises à jour. Aucune fenêtre ne s'ouvre seule.
- **Solen ne se met pas à jour tout seul** : la page donne les commandes, l'administrateur les lance après sa sauvegarde.
- Les ruptures (« Avant de mettre à jour ») ne sont envoyées qu'aux administrateurs. En sautant des versions, celles de toutes les versions intermédiaires sont réunies.

## Conséquences

- Aucune table : la réponse de GitHub est gardée en mémoire par l'API, redemandée après un redémarrage. Une seule instance de l'API est supposée.
- La version dont les notes ont été lues est retenue par le navigateur : un autre appareil la signale à nouveau.
- « Quoi de neuf » n'est proposé qu'aux personnes déjà membres à la sortie de la version.
- Une instance antérieure à cette fonction n'est jamais prévenue : le flux des releases GitHub reste le moyen de suivre les versions.
