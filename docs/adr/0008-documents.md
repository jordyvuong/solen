# ADR 0008 — Les documents d'un projet

Date : 2026-12-02 · Statut : accepté

## Contexte

La v0.2 ajoute les documents : le cahier des charges d'abord, puis les comptes rendus, avec édition à plusieurs en temps réel, versions et exigences liées. Le cahier des charges prescrit BlockNote tel quel, sans personnalisation lourde, parce qu'un éditeur riche peut coûter des semaines. Le travail est découpé en PR utilisables chacune seule ; celle-ci pose la base : un document, un éditeur, un enregistrement fiable, une personne à la fois.

## Décisions

1. **Une table `document` générique** (`packages/db/src/schema/documents.ts`) avec un type : `spec` (cahier des charges, un seul par projet : index unique partiel), `minutes` (comptes rendus) et `note`. Un seul éditeur, un seul jeu de droits, un seul stockage pour tous.
2. **Le contenu est la liste de blocs de BlockNote, en JSON** (`content`, jsonb). Le serveur ne l'interprète pas : il vérifie la forme (liste de blocs avec `id` et `type`, imbrication bornée à 12 niveaux) et la taille (800 Ko, sous la limite de 1 Mo du corps des requêtes), puis le garde. Quand Yjs tiendra le document (PR suivante), `content` deviendra un instantané dérivé de l'état Yjs (recherche, export, versions) : son format ne change pas pour ceux qui le lisent.
3. **Un enregistrement ne s'écrase jamais.** Chaque document porte une `revision`, augmentée à chaque enregistrement ; une écriture n'aboutit que si elle part de la révision courante (comparer et échanger). Sinon le serveur répond 409 `document_changed` avec la version actuelle, et la page propose « Voir sa version » ou « Garder mon texte » : rien n'est perdu sans que la personne l'ait choisi. Ce verrou disparaîtra avec la fusion automatique du temps réel.
4. **Enregistrement automatique** : une seconde après la dernière frappe, à la perte du focus, à la fermeture de la page (`pagehide`, requête `keepalive`) et en quittant la page. Une erreur réseau relance toutes les cinq secondes. L'état (« Enregistré », « Enregistrement… », « Hors ligne… ») est affiché et annoncé aux lecteurs d'écran.
5. **Un collègue enregistre pendant que la page est ouverte** : le serveur publie `document.changed` ; si rien n'est en cours de frappe, la page prend aussitôt sa version, sinon elle prévient avant que l'enregistrement n'échoue.
6. **Droits** : l'équipe (chef de projet, valideurs, contributeurs) et un administrateur écrivent ; la direction lit ; **les invités ne voient pas les documents de travail** (ils ont les livrables) et la route leur répond 404, sans révéler que le document existe. Un projet clôturé est en lecture seule. Tout est vérifié par l'API (`packages/core/src/documents.ts`).
7. **Le cahier des charges démarre de ses sections types** (contexte, objectifs, périmètre, exigences, contraintes, livrables, critères d'acceptation), un titre et un paragraphe à remplir chacune. Tant que personne ne l'a démarré, la page propose les sections et un bouton ; le démarrage est idempotent.
8. **Pas de maquette dédiée** : l'écran suit Notion (cité par le cahier des charges) et le style des pages existantes. Une maquette pourra le refaire.
9. **Sécurité** : le contenu n'est jamais du HTML interprété par le serveur ; l'éditeur tourne sous la politique de contenu de l'application (aucun script en ligne ; l'e2e échoue à la moindre violation). Les documents sont bien dans la base, donc sauvegardés avec le reste.

## À venir

Temps réel (Yjs, Hocuspocus, présence), versions figées et comparaison avec la porte « cahier des charges validé en version 1 », exigences liées aux tâches et aux critères, comptes rendus, notifications.
