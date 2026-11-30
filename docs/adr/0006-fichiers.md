# ADR 0006 — Fichiers

Date : 2026-11-29 · Statut : accepté

## Contexte

Les fichiers ouvrent la v0.2. Le cahier des charges veut une arborescence par projet avec des dossiers par défaut, un stockage chez le client (disque du serveur, S3, WebDAV), des versions, un aperçu des PDF et des images, des fichiers lisibles sans l'application (`/projets/<nom-du-projet>/livrables/…`) et des écritures atomiques. Il laisse ouverts : le nom du dossier d'un projet sur le disque, ce qui arrive quand on dépose un fichier déjà présent, ce que voient les invités et la taille maximale.

## Décisions

1. **Une interface de stockage, des pilotes** (`packages/storage`) : écrire, lire, déplacer, supprimer. Le premier pilote est le disque du serveur ; S3 et WebDAV suivront derrière la même interface. Une écriture passe par un fichier temporaire, renommé une fois complet : une coupure ne laisse jamais un fichier à moitié écrit sous son vrai nom.
2. **Arborescence lisible** : `projets/<code> <nom>/<dossiers>/<fichier>`. Le dossier d'un projet est fixé par son premier fichier (`project.files_dir`) et ne bouge plus : renommer le projet ne déplace rien. La base ne stocke pas la clé d'un fichier, elle la calcule à partir de ses dossiers et de son nom (`storageKey`, `@repo/core`) : déplacer ou renommer un dossier est un seul déplacement sur le stockage.
3. **Hors de l'arborescence**, dans le dossier du projet : `.versions/<fichier>/` (anciennes versions), `.corbeille/<élément>/` (ce qui est à la corbeille, un dossier avec son contenu) et `.envois/` (dépôts en cours). Restaurer un élément ne heurte donc jamais un fichier du même nom ; s'il y en a un, l'élément restauré est renommé (« notes (2).txt »).
4. **Un nom par emplacement**, sans tenir compte de la casse (les disques de Windows et macOS l'ignorent), fichiers et dossiers confondus. Les caractères refusés par un disque deviennent « - » (`cleanFileName`).
5. **Déposer un fichier du même nom crée une nouvelle version** ; l'ancienne est conservée sous `.versions`. Chaque version garde sa taille et son empreinte SHA-256.
6. **Droits** : l'équipe (chef de projet, valideurs, contributeurs) dépose et range ; un administrateur peut intervenir ; la direction lit ; les invités ne voient que le dossier Livrables et ce qu'il contient, en lecture (« consulter les livrables partagés »). Un projet clôturé est en lecture seule.
7. **Taille maximale** : 500 Mo par fichier, réglable par l'hébergeur (`FILE_MAX_MB`). Les fichiers lourds (rendus, vidéos, projets Unreal) restent sur le NAS ou dans GitHub.
8. **Affichage** : les images et les PDF s'ouvrent dans le navigateur, tout le reste se télécharge ; jamais de SVG ni de HTML affiché, et une politique de sécurité qui interdit tout script dans un fichier servi.
9. **Corbeille** : un fichier ou un dossier y reste 30 jours, puis le travail de nuit le supprime, de la base et du stockage, avec une entrée au journal d'audit. Les dossiers par défaut (Cahier des charges, Livrables, Factures, Comptes rendus) ne vont pas à la corbeille.
10. **Cohérence** : toute modification d'un projet qui touche le stockage se fait dans une transaction qui verrouille la ligne du projet ; les déplacements faits sur le stockage sont défaits si la transaction échoue. Une suppression définitive retire d'abord les lignes, puis les fichiers : au pire, il reste des octets inaccessibles, jamais une ligne sans son fichier.
11. **Aucun fichier n'entre sans contrôle.** Chaque dépôt est écrit à part (`.envois/`), puis :
    - son nom est nettoyé (caractères refusés par un disque, caractères invisibles qui déguisent un nom comme un renversement de sens qui affiche « facture‹exe.pdf› » pour un « .exe », longueur en octets) ;
    - les programmes et scripts (.exe, .msi, .bat, .ps1, .vbs, .lnk, .dmg…) sont refusés d'office ;
    - ClamAV l'analyse (protocole INSTREAM de clamd) : un fichier infecté est refusé et inscrit au journal (`file.rejected`, avec la signature) ; si l'antivirus ne répond pas, le dépôt est refusé plutôt qu'accepté sans analyse. `FILE_SCAN=off` n'existe que pour les tests automatisés et l'API le signale au démarrage ;
    - son type est lu dans ses premiers octets : seule une vraie image ou un vrai PDF s'affiche dans la page ; un fichier qui se dit « image/png » sans en être une est gardé comme octets bruts et toujours téléchargé.
12. **Un fichier servi ne peut rien exécuter** : `nosniff`, politique de sécurité sans script (`default-src 'none'`, `sandbox` pour les images), affichable seulement dans les pages d'Ariane (`frame-ancestors 'self'`), pas intégrable par un autre site (`Cross-Origin-Resource-Policy: same-origin`), téléchargement forcé pour tout ce qui n'est pas image ou PDF.
13. **Toute l'API refuse une modification venue d'un autre site** (en-tête `Origin` ou `Sec-Fetch-Site`), en plus des cookies `SameSite`. Le dépôt n'accepte que `application/octet-stream`, qu'un autre site ne peut pas envoyer sans demander la permission au navigateur.
14. **Droits vérifiés à chaque route** : un projet invisible, d'un autre projet ou d'une autre organisation répond 404, que l'on donne un identifiant de fichier ou de dossier ; un invité ne reçoit ni la liste ni le contenu de ce qui n'est pas dans Livrables, ni la corbeille. Les dossiers s'imbriquent sur 12 niveaux au plus, pour que tout chemin reste sous les limites des disques.

15. **Aperçu et versions** (ajoutés le 2026-11-30) : ouvrir un fichier l'affiche dans Ariane (images et PDF ; les autres se téléchargent), avec ses versions à côté. Une nouvelle version s'ajoute de deux façons : en déposant un fichier du même nom au même endroit, ou par « Déposer une nouvelle version… » (menu du fichier, aperçu, touche V), qui accepte un fichier de n'importe quel nom ; le fichier garde son nom et sa place, et le nom envoyé est contrôlé comme tout dépôt (programmes refusés, antivirus). Restaurer une ancienne version en fait une nouvelle version au-dessus : rien n'est jamais écrasé, et l'action est inscrite au journal (`file.version_restored`). L'historique est réservé à ceux qui voient tous les fichiers ; les invités ne voient que la version actuelle d'un livrable.

16. **Une corbeille commune, et la suppression immédiate** (ajoutées le 2026-11-30, maquette « Corbeille ») : une seule page Corbeille rassemble les projets, tâches, fichiers et dossiers que la personne peut restaurer, groupés par jour, filtrés par type et par projet, avec sélection multiple (Maj + clic, Ctrl A). On y restaure, ou on supprime définitivement sans attendre les 30 jours, élément par élément, par sélection ou en vidant la corbeille, après confirmation. Toute l'équipe d'un projet peut supprimer définitivement ses tâches et ses fichiers ; un projet, son chef ou un administrateur. Chaque suppression immédiate est inscrite au journal avec la personne (`*.erased`), la purge automatique reste `*.purged`. Les tâches supprimées y arrivent aussi (avec qui les a supprimées) et sont purgées après 30 jours. La page Fichiers n'a plus de corbeille à elle : son bouton ouvre la corbeille commune filtrée sur le projet ; elle gagne la sélection multiple (déplacer, télécharger, mettre à la corbeille).

## Conséquences

- L'hébergeur fait tourner ClamAV à côté d'Ariane (service `clamav` du docker compose, image `clamav/clamav-debian`, signatures mises à jour chaque jour par freshclam) et règle sa taille maximale d'analyse sur `FILE_MAX_MB`.
- L'hébergeur sauvegarde le dossier `STORAGE_DIR` (volume `/data/storage` dans l'image) avec la base.
- S3 et WebDAV n'auront qu'à implémenter l'interface ; le déplacement d'un dossier y coûtera une copie par fichier.
- À venir : fichiers liés à une tâche et preuve choisie parmi les fichiers du projet, page Paramètres → Stockage.
