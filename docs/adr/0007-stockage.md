# ADR 0007 — Où vivent les fichiers d'une organisation

Date : 2026-12-01 · Statut : accepté

## Contexte

L'ADR 0006 a posé l'interface `Storage` et ses trois pilotes (disque du serveur, S3, WebDAV). Reste à décider qui choisit le stockage, comment on le règle, et ce qui arrive aux fichiers déjà rangés quand on en change. Le cahier des charges veut un stockage « choisi dans l'administration » ; le mode « hébergé par toi » accueille plusieurs organisations sur un serveur.

## Décisions

1. **Un stockage par organisation.** Sans réglage, c'est le disque du serveur (`STORAGE_DIR`). Une organisation choisit le sien dans Paramètres → Stockage (réservé aux administrateurs) ; en mode hébergé, chaque client garde ses fichiers chez lui. Les clés des fichiers restent uniques sur tout le serveur (`project.files_dir`) : des organisations peuvent donc partager un même disque.
2. **Le `.env` de l'hébergeur l'emporte.** `STORAGE_DRIVER` (`local`, `s3`, `webdav`, avec `S3_*` ou `WEBDAV_*`) impose un stockage à toutes les organisations : la page l'affiche en lecture seule. `STORAGE_PRIVATE_NETWORK=deny` interdit les serveurs de stockage d'un réseau privé (autorisés par défaut : un NAS ou un MinIO local). L'API et le worker lisent les mêmes variables.
3. **Les secrets sont chiffrés en base** (clé secrète S3, mot de passe WebDAV) : AES-256-GCM, clé dérivée de `BETTER_AUTH_SECRET` par HKDF, liée à l'organisation (une valeur copiée ailleurs ne se déchiffre pas). Un secret n'est jamais renvoyé au navigateur, jamais journalisé ; un champ laissé vide garde le secret enregistré. Conséquence : changer `BETTER_AUTH_SECRET` oblige à ressaisir ces secrets, et le worker doit avoir la même valeur que l'API.
4. **On teste avant de changer.** « Tester » écrit un petit fichier sur le vrai serveur, le relit, le supprime ; l'activation refait ce test. Une réponse d'échec donne un code (injoignable, identifiants refusés, bucket absent…), jamais le message brut du serveur : il pourrait révéler le réseau interne.
5. **Changer de stockage = déplacer les fichiers.** Sans fichier, la bascule est immédiate. Sinon le worker copie chaque version de chaque fichier (corbeille comprise), vérifie son SHA-256 contre la base, puis bascule (`version` + 1). Une erreur ou une empreinte différente arrête tout : l'ancien stockage reste en service et la raison est écrite sur la ligne. **L'ancien stockage n'est jamais vidé** : c'est la garantie de retour.
6. **Pendant la copie, plus aucune modification de fichier** : les dépôts, déplacements, suppressions répondent 409 `storage_migrating` ; la lecture continue. Le verrou est celui de la ligne `organization_storage` : toute modification de fichier la prend en partage (dans `lockProject`) et l'activation la prend en exclusif, donc attend les modifications en cours. La purge de nuit saute les organisations en migration. Une migration qui ne donne plus signe de vie depuis cinq minutes peut être reprise depuis la page.
7. **Suivi** (maquette « Stockage ») : la page montre l'espace utilisé, une barre découpée par projet (versions courantes), à part les anciennes versions et, sur le disque du serveur, ce qui n'est pas à Ariane, l'espace libre et le repère d'alerte à 80 % (cahier des charges) ; puis l'emplacement (état, chemin lisible sans Ariane, bouton « Changer d'emplacement »), les règles (taille maximale fixée par l'hébergeur ; versions conservées et seuil d'alerte, grisés tant qu'ils ne sont pas construits) et les cinq fichiers les plus lourds (toutes versions confondues). Pendant une migration, la progression (fichiers et octets, relevée toutes les deux secondes) s'y ajoute. Aucune projection (« plein dans N mois ») : elle ne repose sur aucune mesure.
8. **Journal d'audit** : `storage.updated`, `storage.migration_started`, `storage.migrated`, `storage.migration_failed`, avec l'avant et l'après, sans secret.

## Conséquences

- Les routes de fichiers agissent sur `storages.current`, le stockage de l'organisation de la requête (contexte posé par le routeur des projets) ; la corbeille et la purge passent par `storages.forOrganization`.
- Le worker traite la file `storage-migration`, une migration à la fois.
- Les tests des pilotes S3 et WebDAV et de la migration tournent contre de vrais serveurs (services `s3-test` et `webdav-test`).
- Pas de Range ni de lien signé : les fichiers passent toujours par l'API.
