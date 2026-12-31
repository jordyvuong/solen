# 0013 — Exporter un projet

Date : 2026-12-30. Statut : accepté.

## Contexte

Le cahier des charges demande qu'un client puisse partir avec ses données, dans des formats ouverts et lisibles sans l'application, et qu'un projet terminé s'archive avec un export complet. La sauvegarde ([ADR 0012](0012-sauvegardes.md)) ne répond pas à ce besoin : elle sert à remettre Solen en marche, pas à lire un projet.

## Décision

- **Une archive `.zip` par projet**, depuis le menu « … » de sa page ou la palette Ctrl K.
- **Des formats qu'on ouvre partout** : Markdown pour la fiche du projet, le cahier des charges (texte actuel, versions validées, commentaires), les documents et un fichier par réunion ; CSV pour les tâches, leurs commentaires, les décisions et les validations ; les fichiers tels quels, dans leurs dossiers, anciennes versions à part.
- **Les tableaux s'ouvrent dans un tableur français** (points-virgules, marque d'ordre des octets), et une valeur saisie ne s'exécute jamais comme une formule.
- **Réservé à qui gère le projet** (chef de projet, administrateur) : l'archive réunit les documents de travail, tous les dossiers et tous les commentaires. Un projet clôturé s'exporte aussi.
- **Ce qui est à la corbeille n'y est pas.**
- **Chaque export est inscrit au journal d'audit** (`project.exported`), avant le premier octet envoyé.
- **L'archive part en flux** : un seul fichier du stockage est ouvert à la fois, rien n'est écrit sur le serveur. Un fichier introuvable sur le stockage est signalé dans `README.md` ; une lecture qui échoue en route coupe le téléchargement, pour ne jamais livrer une archive incomplète qui ait l'air entière.

## Conséquences

- L'API construit l'archive dans la requête, sans passer par le worker : un très gros projet tient la connexion le temps du téléchargement, et un téléchargement coupé se recommence du début.
- Restent à faire : PDF, export de tous les projets d'un coup, export du journal d'audit, export et suppression des données d'une personne (RGPD).
