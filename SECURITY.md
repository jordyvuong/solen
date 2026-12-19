# Sécurité

## Signaler une faille

Merci de **ne pas ouvrir d'issue publique** pour une faille de sécurité.

Signalez-la en privé depuis l'onglet **Security** du dépôt, bouton **Report a vulnerability** ([signalement privé de GitHub](https://docs.github.com/fr/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability)). Indiquez la version concernée, les étapes pour reproduire et l'effet obtenu.

Nous accusons réception sous 3 jours ouvrés, puis nous vous tenons informé jusqu'au correctif. Une fois celui-ci publié, l'avis de sécurité est rendu public et vous y êtes cité, si vous le souhaitez.

## Versions suivies

Avant la 1.0, seule la dernière version publiée reçoit les correctifs de sécurité. Mettez à jour avec l'étiquette d'image `X.Y` pour les recevoir sans changer de fonctionnalités (voir [CONTRIBUTING.md](CONTRIBUTING.md#publication)).

## Ce que vérifie chaque pull request

- **CodeQL** : analyse statique du code (injections, XSS, chemins de fichiers, requêtes vers des adresses internes).
- **`pnpm audit`** : dépendances qui ont une faille connue de gravité haute ou critique.
- **Trivy** : failles corrigées dans l'image Docker (paquets du système et bibliothèques Node).
- **zizmor** : sécurité des workflows GitHub Actions.
- **Dependabot** : mises à jour de sécurité dès la publication d'un avis, et mises à jour de version chaque semaine après sept jours de délai.

Les actions GitHub sont épinglées par empreinte de commit, et pnpm refuse les paquets publiés depuis moins d'un jour.
