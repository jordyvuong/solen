# ADR 0008 — Les documents d'un projet

Date : 2026-12-02 · Statut : accepté

## Contexte

La v0.2 ajoute les documents : le cahier des charges d'abord, puis les comptes rendus, avec édition à plusieurs en temps réel, versions et exigences liées. Le cahier des charges prescrit BlockNote tel quel, sans personnalisation lourde, parce qu'un éditeur riche peut coûter des semaines. Le travail est découpé en PR utilisables chacune seule : la première a posé un document, un éditeur et un enregistrement fiable, une personne à la fois ; la deuxième (révision de cet ADR, 2026-12-02) passe à l'édition à plusieurs en temps réel.

## Décisions

1. **Une table `document` générique** (`packages/db/src/schema/documents.ts`) avec un type : `spec` (cahier des charges, un seul par projet : index unique partiel), `minutes` (comptes rendus) et `note`. Un seul éditeur, un seul jeu de droits, un seul stockage pour tous.
2. **Le contenu est la liste de blocs de BlockNote, en JSON** (`content`, jsonb), et, depuis la PR 2, **l'état Yjs du document** (`ydoc`, bytea) sur lequel l'éditeur travaille. `content` est un instantané réécrit à chaque enregistrement depuis l'état Yjs : tout ce qui lit un document sans Yjs (recherche, export, versions figées) continue de lire des blocs. Le serveur vérifie la forme (liste de blocs avec `id` et `type`, imbrication bornée à 32 niveaux) et la taille (800 Ko) de cet instantané ; un document qui les dépasse est ramené à son dernier enregistrement (point 10). Un document encore sans `ydoc` (écrit avant la PR 2) est converti de `content` une seule fois, à sa première ouverture.
3. **Temps réel : Yjs et Hocuspocus dans l'API.** Un WebSocket par document ouvert, `/ws/documents/<id>`, sur le même serveur HTTP que l'API (aucun service de plus, aucun réglage de Caddy). Les modifications de deux personnes fusionnent (CRDT) : le verrou par `revision` de la PR 1 et la fenêtre « Voir sa version / Garder mon texte » disparaissent, il n'y a plus de conflit à trancher. `revision` reste, comme compteur : +1 à chaque enregistrement, il dit à une page que le document a bougé. L'écriture du texte ne passe plus par REST (`PATCH …/documents/:id` supprimé) ; le démarrage du cahier des charges (`POST …/spec`) et la lecture (`GET …/spec`) restent.
4. **Enregistrement** : le client envoie chaque frappe au serveur tout de suite ; le serveur écrit en base une seconde après la dernière modification (au plus cinq secondes pendant une longue saisie) et à la fermeture du dernier onglet. Hors ligne, les frappes restent dans le navigateur et partent à la reconnexion ; la barre du document l'affiche (« Connexion… », « Enregistrement… », « Enregistré », « Hors ligne… »). Un arrêt du serveur écrit d'abord les documents ouverts.
5. **Présence** : la barre montre qui d'autre a le document ouvert (« modifient aussi », avatars colorés) et les curseurs des collègues portent leur nom (BlockNote, awareness de Yjs). La couleur d'une personne est la même dans toutes les fenêtres (calculée depuis son identifiant). Le nom affiché est celui que la page annonce : il sert à s'y retrouver entre collègues, pas à prouver qui écrit (l'auteur enregistré est celui de la session).
6. **Droits** : l'équipe (chef de projet, valideurs, contributeurs) et un administrateur écrivent ; la direction lit ; **les invités ne voient pas les documents de travail** (ils ont les livrables) et la route leur répond 404, sans révéler que le document existe. Un projet clôturé est en lecture seule. Tout est vérifié par l'API (`packages/core/src/documents.ts`), y compris sur le WebSocket : origine de l'application et session exigées à l'ouverture, droits du projet vérifiés à la connexion (un lecteur reçoit une connexion en lecture seule, le serveur ignore ses modifications), puis revérifiés chaque minute : une session terminée ou un rôle changé ferme la connexion, la page se reconnecte avec les droits qu'elle a alors.
7. **Le cahier des charges démarre de ses sections types** (contexte, objectifs, périmètre, exigences, contraintes, livrables, critères d'acceptation), un titre et un paragraphe à remplir chacune. Tant que personne ne l'a démarré, la page propose les sections et un bouton ; le démarrage est idempotent.
8. **Maquette** : la page suit la maquette « Documents » pour la barre du document, le titre, le Plan et la présence ; la liste des documents, les versions, la comparaison, les commentaires et le bloc « Exigence » viendront avec leurs PR.
9. **Sécurité** : le contenu n'est jamais du HTML interprété par le serveur ; l'éditeur tourne sous la politique de contenu de l'application (aucun script en ligne ; l'e2e échoue à la moindre violation) ; un message WebSocket est limité à 2 Mo. Les documents sont bien dans la base, donc sauvegardés avec le reste.

10. **Rien de ce qu'un client envoie n'est cru sur parole** (audit du 2026-12-02). Un CRDT fusionne tout ce qu'il reçoit, le serveur juge donc au moment d'écrire :
    - **Document illisible ou trop gros** (structure que la conversion en blocs refuse, plus de 800 Ko de blocs) : le serveur ferme les connexions du document (code 4409, `rejected`), oublie sa copie sans l'écrire et repart du dernier enregistrement ; chaque page jette la sienne, rouvre et prévient la personne. Avant cela, un tel document n'était plus jamais enregistré alors que la page affichait « Enregistré ».
    - **Données hors du texte** (autre type Yjs à la racine) ou **historique de plus de 4 Mo** : l'état est reconstruit depuis les blocs (compactage), le texte est gardé, les pages rouvrent (`compacted`).
    - **Présence** : le serveur remplace le nom et la couleur annoncés par ceux de la session (la couleur finit dans un attribut `style` chez les collègues : une valeur libre permettait de recouvrir leur page), ne relaie que `user` et `cursor`, et refuse qu'une connexion parle à la place d'une autre.
    - **Abus** : 2 000 messages et 8 Mo par connexion et par tranche de 10 s (sinon fermeture 1008), 30 documents ouverts par personne, 100 connexions par document (sinon 429), 2 Mo par message.
    - **Droits** : revérifiés chaque minute, et aussitôt qu'un projet ou les membres changent.
    - **Trafic** : `document.changed` porte l'auteur et la date ; les pages mettent leur cache à jour sans redemander le document à chaque enregistrement.

## Limites connues

- Hocuspocus tient les documents ouverts en mémoire du processus de l'API : une seule instance de l'API. Plusieurs instances demanderont l'extension Redis de Hocuspocus (Redis est déjà là).
- « Enregistré » veut dire que le serveur a reçu les frappes ; l'écriture en base suit en une à cinq secondes. Un retour au dernier enregistrement perd donc jusqu'à cinq secondes de frappes de tous ceux qui ont le document ouvert. Si la base est injoignable, le document reste en mémoire et n'est réécrit qu'au changement suivant.
- Une session fermée (déconnexion) garde sa connexion jusqu'à la revérification, une minute au plus.
- Les ouvertures de connexion ne sont pas limitées en débit par adresse (chacune exige une session).
- Une image insérée par adresse externe est chargée par les navigateurs des lecteurs : son hébergeur voit leur adresse IP (la politique de contenu autorise `https:` pour les images).
- Un historique fin (qui a écrit quoi) n'est pas gardé : seul le dernier auteur l'est. Les versions figées sont l'étape suivante.

## À venir

Versions figées et comparaison avec la porte « cahier des charges validé en version 1 », exigences liées aux tâches et aux critères, comptes rendus, commentaires, notifications.
