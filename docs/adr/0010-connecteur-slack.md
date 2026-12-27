# ADR 0010 — Le connecteur Slack

Date : 2026-12-27 · Statut : accepté

## Contexte

Les équipes parlent dans Slack : une demande de validation envoyée par e-mail attend, la même dans le canal du projet se traite. Le cahier des charges prévoit des notifications par projet et la validation d'une étape par boutons ; les notifications sont retenues, pas les boutons (point 7). Surtout, des décisions se prennent dans les fils et se perdent : le registre du projet ne se remplit que depuis les réunions. Slack reste l'endroit où l'équipe parle ; Solen ne cherche pas à le remplacer, il garde ce qui compte. Solen s'héberge chez le client, souvent sans adresse joignable depuis Internet.

Le travail est découpé en deux PR, chacune utilisable seule : la connexion et « Garder dans Solen », puis les annonces d'étapes.

## Décisions

1. **Chaque organisation crée sa propre application Slack**, à partir d'un manifeste fourni par Solen, et colle deux jetons : celui du bot (`xoxb-`) et celui de l'application (`xapp-`). Ils sont chiffrés (`encryptSecret`), jamais renvoyés au navigateur ni journalisés. Seul un administrateur connecte ou déconnecte.
2. **Socket Mode** : c'est Solen qui ouvre la connexion vers Slack, aucune adresse publique ni webhook. En contrepartie, pas d'installation en un clic.
3. **Un canal par projet**, choisi par le chef de projet ou un administrateur. Un canal privé n'apparaît qu'une fois Solen invité dedans. Sans canal, rien n'est publié.
4. **Seules les étapes sont publiées** : validation demandée, retirée ou décidée, phase démarrée, projet clôturé. Ni tâches ni comptes rendus. Les e-mails de l'ADR 0004 continuent de partir.
5. **Un message par demande, mis à jour** à chaque réponse et au retrait : le canal montre l'état, pas l'historique. Il dit l'étape, le demandeur, les valideurs attendus, l'avancement des critères, puis le résultat, avec un bouton « Ouvrir dans Solen ». Ni message de demande, ni commentaire de refus, ni réserves : tout le canal le lit, et le détail est dans Solen.
6. **Les annonces passent par le worker** (file `slack`, avec reprises) ; la réponse à un geste fait dans Slack part aussitôt de l'API. Une panne de Slack n'annule ni ne retarde jamais une décision écrite. La dernière erreur est montrée dans les paramètres.
7. **On valide uniquement dans Solen.** Décider d'une étape engage le projet : il faut avoir sous les yeux les critères, les preuves, les fichiers et les réserves. Un bouton « Approuver » dans Slack ferait valider sur un résumé.
8. **La connexion qui reçoit les gestes vit dans l'API**, là où se trouvent les droits.
9. **La personne qui agit dans Slack est retrouvée par son adresse e-mail**, parmi les membres actifs de l'organisation dont l'adresse est vérifiée. Être dans le canal ne donne aucun droit : sans droit d'écrire, la réponse n'est visible que par elle.

10. **« Garder dans Solen »** (raccourci de message) : un message devient une **décision**, une **tâche** ou une **preuve** d'un critère. Le projet est proposé d'après le canal, le texte est repris et reste modifiable. Solen répond dans le fil. C'est un geste volontaire : aucune lecture automatique des canaux, aucune détection par IA.
11. **Ce qui est gardé est une copie** (texte, auteur, date, lien vers le message) : modifier ou effacer le message dans Slack ne change rien dans Solen. La corbeille et les droits de Solen s'appliquent.
12. **Une décision peut naître hors d'une réunion** : elle appartient au projet et porte son origine (réunion ou Slack).
13. **Qui peut garder** : les mêmes droits que dans l'application, appliqués à la personne retrouvée par son e-mail (point 9).

## Ce qui a été écarté

Synchroniser les conversations, publier chaque tâche dans un canal et détecter les décisions automatiquement : les deux premiers ajoutent du bruit ou font de Solen un second Slack, le troisième lit des échanges que personne n'a choisi de confier au projet.

## Conséquences

- Règles pures (texte des messages) dans `packages/core/src/slack.ts` ; schéma dans `packages/db/src/schema/slack.ts` ; routes dans `apps/api/src/routes/slack.ts` ; envoi dans `packages/db/src/slack-announce.ts`, lancé par `apps/worker` ; il lit l'état au moment d'envoyer, une reprise ne publie donc rien de périmé.
- Droits demandés à Slack : `chat:write`, `chat:write.public`, `channels:read`, `groups:read`, `users:read`, `users:read.email`, `commands` (le raccourci de message).
- Un canal Slack peut compter des personnes extérieures au projet : le choisir revient à leur montrer les messages d'étape. L'écran le dit.
- Plusieurs instances de l'API se partageraient les gestes entre leurs connexions ; chaque geste n'est livré qu'à une seule.
- `meeting_decision` exige aujourd'hui une réunion : le schéma change pour accepter une décision de projet sans réunion.
- À mesurer après quelques semaines : le nombre de captures par projet. Si le geste n'est pas pris, on le repense.
- Plus tard : messages privés, comptes rendus, demandes de maintenance (maquette « SlackMaintenance »), Microsoft Teams sur le même découpage.
