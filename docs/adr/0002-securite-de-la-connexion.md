# ADR 0002 — Sécurité de la connexion

Date : 2026-11-27 · Statut : accepté

## Contexte

L'ADR 0001 ferme l'inscription : un compte naît de l'installation ou d'une invitation. Il restait à choisir comment on se connecte, et à garder une trace des événements sensibles. Les PME visées utilisent souvent Google Workspace ou Microsoft 365, parfois un SSO maison (Keycloak, Authentik). Leurs clients et prestataires se connectent rarement et oublient leur mot de passe.

## Décisions

1. **Fournisseurs facultatifs.** Google, Microsoft et un serveur OpenID Connect générique sont activés par variables d'environnement. Sans variable, pas de bouton ni de séparateur « ou » : l'écran reste celui du mot de passe.
2. **Un fournisseur ne crée pas de compte librement.** À la première connexion, l'adresse doit avoir une invitation en attente, ou appartenir à un **domaine autorisé** par une organisation (réglage administrateur). Les messageries publiques (Gmail, Outlook, Orange…) ne peuvent pas être autorisées. La personne rejoint l'organisation avec le rôle de l'invitation, ou comme membre.
3. **Le fournisseur doit garantir l'adresse.** Sans `email_verified`, la connexion est refusée. Exception : Microsoft avec un tenant précis, dont l'administrateur contrôle les adresses. En mode multi-tenant (`organizations`), n'importe qui peut créer un tenant et y déclarer n'importe quelle adresse.
4. **Double authentification par application (TOTP)**, avec dix codes de secours chiffrés en base. Pas de code par SMS ou e-mail : coûteux, et plus faible. Un appareil peut être mémorisé 30 jours.
5. **L'organisation peut exiger la 2FA.** Elle s'applique aux comptes qui ont un mot de passe ; ceux qui passent par un fournisseur relèvent de sa politique. Tant qu'elle n'est pas activée, l'API refuse tout sauf `/api/me` et l'écran « Mon compte ». Un administrateur ne peut l'exiger qu'après l'avoir activée lui-même.
6. **Lien de connexion par e-mail** (15 minutes, usage unique, jeton haché en base), pour les comptes existants seulement. Il ne contourne pas la 2FA : un compte qui l'a activée reçoit un message l'invitant à utiliser son mot de passe. La réponse est la même que le compte existe ou non.
7. **Journal d'audit** (`audit_log`), en ajout seul : connexions réussies et échouées, refus de fournisseur, 2FA activée ou désactivée, codes régénérés, mot de passe changé ou réinitialisé, invitations, arrivées, départs et changements de rôle, réglages de sécurité. Une panne du journal n'empêche pas de se connecter (l'erreur est journalisée) ; elle bloquera en revanche les actions métier sensibles.

## Conséquences

- Pour un fournisseur, il faut déclarer l'URL de retour `<APP_URL>/api/auth/callback/<google|microsoft|oidc>`.
- Une personne retirée d'une organisation qui autorise son domaine peut y revenir par son fournisseur : pour l'exclure, il faut supprimer son compte ou retirer le domaine.
- L'écran « Journal » (lecture du journal par les administrateurs) viendra avec la v0.1.
