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

Lisez les notes, en particulier « BREAKING CHANGES », et [sauvegardez](#sauvegarder) avant de mettre à jour. Avant la 1.0, une nouvelle version mineure peut casser la compatibilité : fixez-en une (`SOLEN_VERSION=0.4`) plutôt que `latest`, pour ne changer que quand vous le décidez.

Choisissez la version dans `deploy/.env` (`SOLEN_VERSION`), puis :

```sh
docker compose -f deploy/docker-compose.yml pull
docker compose -f deploy/docker-compose.yml up -d
```

Les migrations de la base s'appliquent d'elles-mêmes avant le redémarrage de l'API.

## Sauvegarder

Trois choses, à copier ailleurs que sur ce serveur :

1. La **base Postgres** : `docker compose -f deploy/docker-compose.yml exec -T postgres pg_dump -U solen solen > solen.sql`.
2. Le volume **`solen_storage`**, qui contient les fichiers des projets (arborescence lisible : `projets/<code> <nom>/…`). Inutile si vous les rangez sur S3 ou WebDAV (Paramètres → Stockage).
3. Le fichier **`deploy/.env`**, surtout `BETTER_AUTH_SECRET` : sans lui, les secrets chiffrés en base (clés S3, mots de passe WebDAV) deviennent illisibles et il faut les ressaisir.

Les sauvegardes automatiques et l'alerte en cas d'échec sont prévues plus tard (cahier des charges, « Sauvegardes »).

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
