# 0012 — Sauvegarder et restaurer

Date : 2026-12-30. Statut : accepté.

## Contexte

Solen s'installe chez ses utilisateurs, qui portent seuls leurs données. Le guide ne donnait qu'une commande `pg_dump` et le nom d'un volume, sans dire comment restaurer. Le cahier des charges vise plus loin (archivage continu, stockage externe immuable, test de restauration automatique) ; la première marche est une restauration qui fonctionne, prouvée par un test.

## Décision

- **Deux scripts à lancer sur le serveur**, `deploy/backup.sh` et `deploy/restore.sh`. Ils ne demandent que Docker, et le service `files` du compose : aucune image de plus, `pg_dump` est toujours à la version du serveur de base.
- **Une archive unique** : la base (format `pg_dump -Fc`), les fichiers du volume, un manifeste (format, date, empreinte de `BETTER_AUTH_SECRET`).
- **Solen s'arrête pendant la copie.** Les fichiers sont rangés par nom de projet et de dossier : un renommage entre la copie de la base et celle des fichiers les ferait diverger. Quelques secondes à quelques minutes, la nuit, pour une petite équipe.
- **`deploy/.env` n'est pas dans l'archive**, qui n'est pas chiffrée : la clé qui ouvre les secrets ne voyage pas avec eux. La restauration signale une clé différente.
- **La restauration ne détruit rien avant d'avoir tout lu** : la base est rechargée à côté de l'actuelle et les fichiers extraits à part ; le remplacement vient ensuite. Solen reste arrêté, `docker compose up -d` applique les migrations avant de le relancer.

## Conséquences

- `.github/scripts/backup.test.sh`, lancé par la CI, sauvegarde et restaure une installation jetable, y compris sur un serveur vide et avec une archive abîmée.
- Les fichiers gardés sur S3 ou WebDAV ne sont pas copiés ; la sauvegarde le dit.
- Restaient à faire : la planification, l'envoi chiffré hors du serveur, l'alerte, puis l'état dans l'administration. L'export des données dans des formats ouverts est un autre besoin.

## Envoi planifié (2027-01-02)

- **Réglé sur le serveur**, dans `deploy/.env`, et lancé par cron : c'est `deploy/backup-offsite.sh`. Un réglage gardé en base serait perdu avec le serveur, au moment où il sert.
- **restic, par SFTP** : chiffrement, envoi des seuls changements, rétention réglable (7 jours, 4 semaines, 6 mois par défaut) et vérification du dépôt. Il tourne dans son propre conteneur (service `backup`), seul à recevoir le mot de passe et la clé SSH : l'application sait que la sauvegarde est réglée, sans pouvoir l'ouvrir ni l'effacer.
- **Pas d'archive intermédiaire** : restic lit les fichiers du volume. Une première passe tourne Solen allumé, puis Solen s'arrête le temps d'exporter la base et d'envoyer ce qui a changé entre-temps. La place libre et la durée de l'arrêt ne croissent plus avec la taille des fichiers. `backup.sh`, qui écrit une archive, reste la voie manuelle.
- **L'état dans l'application** (Paramètres → Sauvegardes, administrateurs) : dernière réussite, destination (la machine seule, ni compte ni mot de passe), conservation, historique avec l'erreur de chaque échec, et un avertissement quand les fichiers sont sur S3 ou WebDAV. En lecture seule : un compte administrateur volé ne peut ni effacer ni récupérer une sauvegarde.
- **Restaurer** se fait par le même script, sans archive non plus : la base est rechargée et les fichiers lus à côté des actuels avant tout remplacement.
- **`deploy/.env` reste hors de la sauvegarde**, même chiffrée : les clés ne voyagent pas avec les données qu'elles ouvrent.
- **Chaque passage est noté** dans `backup_run` (table de l'installation, sans `organization_id`). Un échec envoie un e-mail aux administrateurs ; le worker vérifie chaque matin qu'une sauvegarde a bien été lancée depuis moins de 26 heures, car une tâche qui ne tourne plus ne dit rien.
- `.github/scripts/backup-offsite.test.sh`, lancé par la CI, envoie vers un serveur SFTP jetable, rapporte, restaure, et vérifie les échecs.
- Écarté pour l'instant, à la taille visée : une destination en ajout seul (`rest-server`), la relecture périodique des données. Le guide demande des instantanés sur la destination.
- Restent à faire : l'archivage continu de la base (perte de 15 minutes au plus), des sauvegardes que le serveur ne peut pas effacer, le test de restauration automatique, l'alerte Slack, S3.
