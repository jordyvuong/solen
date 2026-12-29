# ADR 0010 — Le connecteur Slack

Date : 2026-12-27 · Statut : accepté

## Contexte

Les équipes parlent dans Slack : une demande de validation envoyée par e-mail attend, la même dans le canal du projet se traite. Le cahier des charges prévoit des notifications par projet et la validation d'une étape par boutons ; les notifications sont retenues, pas les boutons (point 7). Surtout, des décisions se prennent dans les fils et se perdent : le registre du projet ne se remplit que depuis les réunions. Slack reste l'endroit où l'équipe parle ; Solen ne cherche pas à le remplacer, il garde ce qui compte. Solen s'héberge chez le client, souvent sans adresse joignable depuis Internet.

Le travail est découpé en PR utilisables seules : la connexion et « Garder dans Solen », les annonces d'étapes, puis les réunions (le compte rendu dans un canal, puis l'ordre du jour depuis Slack).

## Décisions

1. **Chaque organisation crée sa propre application Slack**, à partir d'un manifeste fourni par Solen, et colle deux jetons : celui du bot (`xoxb-`) et celui de l'application (`xapp-`). Ils sont chiffrés (`encryptSecret`), jamais renvoyés au navigateur ni journalisés. Seul un administrateur connecte ou déconnecte.
2. **Socket Mode** : c'est Solen qui ouvre la connexion vers Slack, aucune adresse publique ni webhook. En contrepartie, pas d'installation en un clic.
3. **Un canal par projet**, choisi par le chef de projet ou un administrateur. Un canal privé n'apparaît qu'une fois Solen invité dedans. Sans canal, rien n'est publié.
4. **D'elles-mêmes, seules les étapes sont publiées** : validation demandée, retirée ou décidée, phase démarrée, projet clôturé. Jamais les tâches ; un compte rendu seulement quand quelqu'un l'envoie (point 14). Les e-mails de l'ADR 0004 continuent de partir.
5. **Un message par demande, mis à jour** à chaque réponse et au retrait : le canal montre l'état, pas l'historique. Il dit l'étape, le demandeur, les valideurs attendus, l'avancement des critères, puis le résultat, avec un bouton « Ouvrir dans Solen ». Ni message de demande, ni commentaire de refus, ni réserves : tout le canal le lit, et le détail est dans Solen.
6. **Les annonces passent par le worker** (file `slack`, avec reprises) ; la réponse à un geste fait dans Slack part aussitôt de l'API. Une panne de Slack n'annule ni ne retarde jamais une décision écrite. La dernière erreur est montrée dans les paramètres.
7. **On valide uniquement dans Solen.** Décider d'une étape engage le projet : il faut avoir sous les yeux les critères, les preuves, les fichiers et les réserves. Un bouton « Approuver » dans Slack ferait valider sur un résumé.
8. **La connexion qui reçoit les gestes vit dans l'API**, là où se trouvent les droits.
9. **La personne qui agit dans Slack est retrouvée par son adresse e-mail**, parmi les membres actifs de l'organisation dont l'adresse est vérifiée. Être dans le canal ne donne aucun droit : sans droit d'écrire, la réponse n'est visible que par elle.

10. **« Garder dans Solen »** (raccourci de message) : un message devient une **décision**, une **tâche**, une **preuve** d'un critère ou un **point à l'ordre du jour** (point 16). Le projet est proposé d'après le canal, le texte est repris et reste modifiable. Solen répond dans le fil. C'est un geste volontaire : aucune lecture automatique des canaux, aucune détection par IA.
11. **Ce qui est gardé est une copie** (texte, auteur, date, lien vers le message) : modifier ou effacer le message dans Slack ne change rien dans Solen. La corbeille et les droits de Solen s'appliquent.
12. **Une décision peut naître hors d'une réunion** : elle appartient au projet et porte son origine (réunion ou Slack).
13. **Qui peut garder** : les mêmes droits que dans l'application, appliqués à la personne retrouvée par son e-mail (point 9).

14. **Le compte rendu part aussi dans un canal** (2026-12-29), au moment de l'envoi (ADR 0009, point 8) : une case « Publier aussi dans Slack », cochée quand un canal est proposé. Le message porte les décisions et les actions restant à faire, avec responsable et échéance, et un lien vers la réunion ; jamais les notes. Au-delà de dix lignes par liste, le reste est compté. Un message par réunion, réécrit au renvoi ; changer de canal en poste un nouveau et laisse l'ancien. Contrairement aux étapes, le message est celui que l'expéditeur a relu, comme pour l'e-mail : le worker ne relit pas la réunion. La réunion dit si la publication a réussi (`slack_minutes_message`).
15. **Le canal se choisit à l'envoi**, pas dans un réglage : celui du projet par défaut. Un autre canal choisi est reproposé aux réunions suivantes de la même série (un point hebdo et un comité de pilotage n'ont pas le même public). Comme pour le canal du projet (point 3), seuls le chef de projet et un administrateur en choisissent un autre ; qui peut envoyer le compte rendu publie dans le canal proposé.

16. **Un message prépare la prochaine réunion** (2026-12-29). « Point à l'ordre du jour » propose les réunions en cours ou à venir du projet, la prochaine d'abord ; une réunion planifiée restée dans le passé n'en est pas une. Sans réunion à venir, Solen dit d'en planifier une : il n'en crée pas. Le point garde le lien vers le message (copie, point 11), y compris quand il est reporté à la réunion suivante de la série (ADR 0009, point 7). Les heures sont dites dans le fuseau du profil Slack de la personne.

## Ce qui a été écarté

Synchroniser les conversations, publier chaque tâche dans un canal et détecter les décisions automatiquement : les deux premiers ajoutent du bruit ou font de Solen un second Slack, le troisième lit des échanges que personne n'a choisi de confier au projet.

## Conséquences

- Règles pures (texte des messages) dans `packages/core/src/slack.ts` ; schéma dans `packages/db/src/schema/slack.ts` ; routes dans `apps/api/src/routes/slack.ts` ; envoi dans `packages/db/src/slack-announce.ts`, lancé par `apps/worker` ; il lit l'état au moment d'envoyer, une reprise ne publie donc rien de périmé.
- Droits demandés à Slack : `chat:write`, `chat:write.public`, `channels:read`, `groups:read`, `users:read`, `users:read.email`, `commands` (le raccourci de message).
- Un canal Slack peut compter des personnes extérieures au projet : le choisir revient à leur montrer les messages d'étape, et les comptes rendus qu'on y publie. L'écran le dit.
- Un second canal fixe par projet, pour les comptes rendus, a été écarté : toutes les réunions du projet iraient au même endroit.
- Plusieurs instances de l'API se partageraient les gestes entre leurs connexions ; chaque geste n'est livré qu'à une seule.
- `meeting_decision` exige aujourd'hui une réunion : le schéma change pour accepter une décision de projet sans réunion.
- À mesurer après quelques semaines : le nombre de captures par projet. Si le geste n'est pas pris, on le repense.
- Un compte rendu mis à la corbeille ne retire pas le message déjà publié, pas plus qu'un e-mail déjà parti.
- Plus tard : messages privés, rappels de réunion, demandes de maintenance (maquette « SlackMaintenance »), Microsoft Teams sur le même découpage.
