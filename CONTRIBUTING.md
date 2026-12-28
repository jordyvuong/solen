# Contribuer

## Branches

Développement « trunk-based » : une seule branche durable, `main`, et des branches courtes.

- `main` est protégée : on n'y pousse jamais directement, elle passe toujours la CI et reste démontrable.
- Une branche par changement, créée depuis `main`, nommée `type/description-courte` en anglais :
  `feat/phase-gate`, `fix/task-due-date`, `chore/ci-cache`, `docs/install-guide`.
- Une branche vit quelques jours au plus. Au-delà, découper le travail.
- Pas de branche `develop` : avec des versions courtes et une CI complète, elle ne ferait que retarder l'intégration.

Types de branches : `feat`, `fix`, `chore`, `docs`, `refactor`, `test`, `perf`.

## Commits et pull requests

- Messages au format [Conventional Commits](https://www.conventionalcommits.org/), **en anglais** :
  `feat(core): add phase gate evaluation`, `fix(web): keep focus after closing the sheet`.
- Portée (`scope`, facultative) : `web`, `api`, `worker`, `core`, `db`, `ui`, `docker`, `ci`, `deps` (`deps-dev` pour les dépendances de développement, mis par Dependabot).
- Un changement incompatible porte un `!` : `feat(api)!: rename /projects payload fields`.
- Fusion en **squash merge** uniquement : le titre de la PR devient le commit sur `main`. La CI vérifie donc que ce titre respecte le format (workflow `PR title`).
- Chaque PR passe la CI (formatage, lint, typage, tests unitaires, Playwright, build de l'image Docker), puis la branche est supprimée.
- Seuls `feat`, `fix`, `perf` et `revert` apparaissent dans le CHANGELOG : choisir le type en pensant à celui qui lira les notes de version.
- Le CHANGELOG est en français, les titres de PR en anglais. La description d'une PR de l'un de ces quatre types se termine par sa ligne en français, que release-please lit à la place du titre (la CI, workflow `PR title`, refuse une PR qui l'oublie) :

  ```
  BEGIN_COMMIT_OVERRIDE
  feat: les étapes d'un projet sont annoncées dans son canal Slack (#15)
  END_COMMIT_OVERRIDE
  ```

  - Même type que le titre, sans portée ; une phrase pour la personne qui utilise ou installe Solen, suivie du numéro de la PR.
  - Une rupture garde son `!` et ajoute, après une ligne vide, `BREAKING CHANGE: …` en français : ce que l'administrateur doit faire.
  - Ne pas écrire ces deux marqueurs ailleurs dans une description, même en exemple : release-please les prendrait au mot.
  - Pour corriger une ligne après la fusion : modifier la description de la PR, puis relancer le workflow `Release`.
- Une migration Drizzle déjà fusionnée n'est jamais modifiée : on en ajoute une nouvelle.

## Sécurité

Une faille se signale en privé : voir [SECURITY.md](SECURITY.md).

- Une action GitHub s'épingle par l'empreinte complète de son commit, suivie de sa version en commentaire (`uses: actions/checkout@<sha> # v7.0.1`) ; Dependabot la tient à jour. Chaque job déclare les seules permissions dont il a besoin. Le workflow `Security` (zizmor) le vérifie.
- Une faille dans une dépendance indirecte se corrige par une entrée `overrides` de `pnpm-workspace.yaml`, dans la même version majeure, retirée dès que le paquet parent exige la version corrigée.

## Versions

[Versionnage sémantique](https://semver.org/lang/fr/), **une seule version pour tout le dépôt** : ce qu'on installe chez un client, c'est l'ensemble. Elle vit dans le `package.json` racine ; les paquets internes `@repo/*` restent en `0.0.0` et ne sont jamais publiés.

**Avant la 1.0.** Chaque étape de la feuille de route augmente le chiffre du milieu (`0.1.0` → `0.2.0`), un correctif augmente le dernier (`0.1.0` → `0.1.1`). Une rupture de compatibilité est permise, mais signalée par un `!` dans le titre de la PR.

**Après la 1.0.** SemVer strict : rupture → `2.0.0`, nouvelle fonction → `1.1.0`, correctif → `1.0.1`. Pour un outil auto-hébergé, la rupture qui compte vraiment est une migration de base impossible à annuler : elle impose une version majeure.

### Publication

La publication est automatisée avec release-please (voir `docs/publication.md`) :

1. À chaque fusion sur `main`, release-please tient à jour une seule PR « chore: release vX.Y.Z » avec le CHANGELOG et la nouvelle version, tirés des commits.
2. On la fusionne quand une étape est terminée (ou pour publier un correctif). Avant la 1.0, une version qui contient au moins un `feat` augmente le chiffre du milieu ; une version qui ne contient que des `fix` augmente le dernier.
3. La fusion crée le tag `vX.Y.Z`, la release GitHub et l'image Docker `ghcr.io/<propriétaire>/<dépôt>` :

| Étiquette | Pour qui |
| --- | --- |
| `0.2.0` | Version exacte, figée |
| `0.2` | Reçoit uniquement les correctifs de la 0.2 |
| `1` (après la 1.0) | Reçoit tout sauf les ruptures |
| `latest` | Suit toutes les versions |

C'est pourquoi les titres de PR doivent respecter le format dès maintenant : le CHANGELOG de la 0.1.0 sera généré à partir de tout l'historique de `main`.

## API

Les routes sous `/api` sont internes : elles servent l'interface web, livrée dans la même image et toujours à la même version. Elles ne sont pas versionnées et peuvent changer librement. L'API publique (prévue après la 1.0) vivra sous `/api/v1/…`, documentée et stable ; toute rupture y passera par une `/api/v2`.
