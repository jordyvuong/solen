# Installer Solen

Solen s'installe chez vous avec Docker Compose : une adresse web, HTTPS automatique, vos données sur votre serveur.

## Ce qu'il faut

- Un serveur Linux avec **Docker** et le plugin **Compose** (un VPS de 2 vCPU et 4 Go de mémoire suffit pour une petite équipe ; l'antivirus à lui seul prend environ 1 Go).
- Un **nom de domaine** (`projets.exemple.fr`) qui pointe vers ce serveur, et les ports **80 et 443** ouverts : Caddy y obtient son certificat.
- Un **relais SMTP** pour les e-mails (invitations, liens de connexion, validations). Le serveur n'envoie pas de courrier lui-même.

## Installer

```sh
git clone https://github.com/jordyvuong/solen.git && cd solen
cp deploy/.env.example deploy/.env
```

Remplissez `deploy/.env` : le domaine, `BETTER_AUTH_SECRET` (`openssl rand -base64 32`), `POSTGRES_PASSWORD` et le relais SMTP. Les autres réglages sont facultatifs et commentés dans le fichier. Puis :

```sh
docker compose -f deploy/docker-compose.yml up -d
```

Au premier démarrage, l'antivirus télécharge ses signatures (quelques minutes) ; Solen n'est joignable qu'ensuite. Ouvrez `https://<votre domaine>` : la première visite crée l'organisation et son administrateur.

## Ce qui tourne

| Service | Rôle |
| --- | --- |
| `caddy` | HTTPS et passage des requêtes. Le seul à publier des ports (80, 443). |
| `api` | L'interface, l'API et la connexion temps réel. |
| `worker` | Les tâches de fond : e-mails, purge de la corbeille, déplacement des fichiers. |
| `migrate` | Met la base à jour au démarrage, puis s'arrête. |
| `postgres`, `redis` | La base et la file de tâches, sans accès depuis l'extérieur. |
| `clamav` | L'antivirus : chaque fichier déposé y est analysé. Sans lui, les dépôts sont refusés. |

## Mettre à jour

Solen prévient les administrateurs dans l'application (Paramètres → Mises à jour) : une fois par jour au plus, il demande à GitHub les versions publiées, sans rien envoyer de votre installation (GitHub voit l'adresse du serveur). `UPDATE_CHECK=false` dans `deploy/.env` coupe cette vérification ; suivez alors le [flux des versions](https://github.com/jordyvuong/solen/releases.atom).

Lisez les notes, en particulier « BREAKING CHANGES », et [sauvegardez](#sauvegarder-et-restaurer) avant de mettre à jour : avant la 1.0, une nouvelle version mineure peut casser la compatibilité.

Par défaut, `SOLEN_VERSION` vaut `latest`, la dernière version publiée. Rien ne se met à jour tout seul : c'est vous qui téléchargez la nouvelle version. Si vous avez fixé une version dans `deploy/.env`, changez-la, puis :

```sh
docker compose -f deploy/docker-compose.yml pull
docker compose -f deploy/docker-compose.yml up -d
```

Les migrations de la base s'appliquent d'elles-mêmes avant le redémarrage de l'API.

## Sauvegarder et restaurer

```sh
sh deploy/backup.sh
```

La commande écrit une archive `deploy/backups/solen-<date>-<heure>.tar` (heure UTC) avec la **base** et les **fichiers des projets**. Pour l'écrire ailleurs : `sh deploy/backup.sh /mnt/sauvegardes`. Solen s'arrête le temps de la copie, pour que les fichiers correspondent à la base, puis redémarre. Prévoyez une place libre d'au moins deux fois la taille des fichiers.

L'archive ne contient pas :

- **`deploy/.env`**, à copier à part, surtout `BETTER_AUTH_SECRET` : sans lui, les secrets gardés en base (clés S3, mots de passe WebDAV, jetons Slack, double authentification) sont illisibles ;
- les fichiers rangés sur **S3 ou WebDAV** (Paramètres → Stockage) : sauvegardez-les chez ce fournisseur.

Elle n'est **pas chiffrée** et contient toutes vos données : copiez-la hors de ce serveur, à un endroit protégé. Une sauvegarde qui reste sur la même machine disparaît avec elle.

Chaque nuit à 3 h, en gardant 30 jours (`crontab -e`, avec le chemin de votre dossier) :

```cron
0 3 * * * cd /opt/solen && sh deploy/backup.sh >> backup.log 2>&1 && find deploy/backups -name 'solen-*.tar' -mtime +30 -delete
```

Cette tâche garde les archives sur le serveur. Pour qu'elles en partent, chiffrées, et être prévenu d'un échec, utilisez plutôt la suivante.

### Chaque nuit, hors du serveur

Il vous faut une autre machine joignable en SFTP (un NAS, un second serveur). Chaque nuit, Solen y envoie la base et les fichiers, **chiffrés** avec [restic](https://restic.net). Seuls les changements partent : il n'y a pas de grosse archive à écrire sur le serveur, et Solen ne s'arrête que le temps d'exporter la base et d'envoyer les derniers changements. Le premier envoi, lui, transfère tout et peut durer des heures. Mettez d'abord à jour ce dossier (`git pull`) et Solen ([Mettre à jour](#mettre-à-jour)).

1. **Une clé pour ce serveur**, sans phrase secrète puisque la tâche tourne seule :

   ```sh
   mkdir -p deploy/ssh
   ssh-keygen -t ed25519 -N '' -f deploy/ssh/id_ed25519
   ```

   Ajoutez le contenu de `deploy/ssh/id_ed25519.pub` au fichier `~/.ssh/authorized_keys` d'un compte réservé aux sauvegardes sur la machine de destination. Limitez ce compte au SFTP (`restrict,command="internal-sftp"` devant la clé, ou le réglage équivalent de votre NAS).

2. **L'empreinte de la destination**, pour ne jamais envoyer vos données à une autre machine :

   ```sh
   ssh-keyscan -t ed25519 sauvegardes.exemple.fr > deploy/ssh/known_hosts
   ssh-keygen -lf deploy/ssh/known_hosts
   ```

   Comparez avec celle affichée **sur la destination** par `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`. Autre port que 22 : ajoutez `-p 2222` à `ssh-keyscan`.

3. **Dans `deploy/.env`** :

   ```sh
   BACKUP_REPOSITORY=sftp:solen@sauvegardes.exemple.fr:solen
   BACKUP_PASSWORD=<openssl rand -base64 32>
   ```

   Sur un autre port : `sftp://solen@sauvegardes.exemple.fr:2222/solen`. **Rangez dans un gestionnaire de mots de passe `BACKUP_PASSWORD` et une copie de `deploy/.env`** : ni l'un ni l'autre n'est dans la sauvegarde, et sans le mot de passe elle est illisible.

4. **Appliquez le réglage**, puis lancez une première sauvegarde :

   ```sh
   docker compose -f deploy/docker-compose.yml up -d
   ```

   ```sh
   sh deploy/backup-offsite.sh
   ```

5. **Planifiez-la** (`crontab -e`), à la place de la tâche précédente :

   ```cron
   0 2 * * * cd /opt/solen && sh deploy/backup-offsite.sh >> deploy/backups/offsite.log 2>&1
   ```

Par défaut, la destination garde les 7 derniers jours, 4 semaines et 6 mois (`BACKUP_KEEP_DAILY`, `BACKUP_KEEP_WEEKLY`, `BACKUP_KEEP_MONTHLY`). Un élément supprimé de Solen reste dans les sauvegardes pendant cette durée : tenez-en compte pour les données personnelles. La destination doit pouvoir contenir vos fichiers, plus ce qui est modifié ou supprimé pendant ce temps.

L'état et l'historique sont dans **Paramètres → Sauvegardes** (administrateurs). Ils reçoivent un e-mail quand une sauvegarde échoue, et chaque matin tant qu'aucune n'a été lancée depuis plus d'une journée.

Trois limites :

- Vous pouvez perdre jusqu'à **24 heures** de travail : ce qui a été fait depuis la dernière sauvegarde.
- Les fichiers rangés sur **S3 ou WebDAV** ne sont pas envoyés : protégez-les chez ce fournisseur (versions des objets, verrouillage, réplication).
- La clé de ce serveur permet aussi d'**effacer** les sauvegardes : un pirate qui prend le serveur pourrait le faire. Activez sur la destination des instantanés automatiques (NAS, système de fichiers) que ce serveur ne peut pas supprimer.

### Restaurer

La restauration **remplace** la base et les fichiers actuels par ceux de l'archive. Elle demande confirmation (`--yes` pour s'en passer), vérifie l'archive avant de toucher à quoi que ce soit, et laisse Solen arrêté.

```sh
sh deploy/restore.sh /chemin/solen-20270101-030000.tar
docker compose -f deploy/docker-compose.yml up -d
```

Sur un **nouveau serveur** : clonez le dépôt, remettez votre copie de `deploy/.env` (avec la même `SOLEN_VERSION`, ou une plus récente), puis lancez ces deux commandes. Au démarrage, la base est mise à jour si la version installée est plus récente que la sauvegarde. Une archive ne se restaure pas dans une version plus ancienne que la sienne.

Depuis la sauvegarde envoyée par SFTP, une seule commande remplace la base et les fichiers (elle demande confirmation, `--yes` pour s'en passer) :

```sh
sh deploy/backup-offsite.sh restore
```

Sans précision, c'est la plus récente. Pour une autre, listez-les puis donnez son identifiant :

```sh
sh deploy/backup-offsite.sh list
```

Sur un **nouveau serveur** : clonez le dépôt, remettez `deploy/.env`, refaites les étapes 1 et 2 ci-dessus (une nouvelle clé convient), lancez `restore`, puis démarrez Solen avec `docker compose -f deploy/docker-compose.yml up -d`.

Essayez une restauration de temps en temps, sur une autre machine : c'est le seul moyen de savoir que vos sauvegardes servent.

## Derrière Apache ou Nginx

Si vous avez déjà un reverse proxy, gardez-le : retirez le service `caddy` du compose, publiez le port de l'API (`ports: ['127.0.0.1:3000:3000']` sur `api`) et faites suivre vers `127.0.0.1:3000` en transmettant :

- l'en-tête `Host` d'origine ;
- `X-Forwarded-For` et `X-Forwarded-Proto: https` ;
- les WebSocket sur `/ws` (`Upgrade` et `Connection`) ;
- sans limite de taille de corps (c'est l'API qui refuse les fichiers au-delà de `FILE_MAX_MB`).

Les en-têtes de sécurité (politique de contenu, HSTS…) sont posés par l'API elle-même : votre proxy n'a rien à ajouter. Ne publiez le port de l'API que sur `127.0.0.1` : l'API fait confiance aux adresses des réseaux privés pour lire l'adresse du visiteur dans `X-Forwarded-For`, un port ouvert à tous permettrait de la falsifier.

## En cas de souci

- **Rien ne s'ouvre** : `docker compose -f deploy/docker-compose.yml ps` et `… logs caddy api`. Le domaine doit pointer vers le serveur avant le premier démarrage, sinon Caddy n'obtient pas de certificat.
- **Les dépôts de fichiers sont refusés** : l'antivirus n'est pas encore prêt (`… logs clamav`) ; ils reprennent d'eux-mêmes.
- **Les secrets de stockage sont illisibles** : `BETTER_AUTH_SECRET` a changé. Ressaisissez-les dans Paramètres → Stockage.
