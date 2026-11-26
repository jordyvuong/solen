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
- Portée (`scope`) : le paquet concerné (`web`, `api`, `worker`, `core`, `db`, `ui`, `ci`, `deps`).
- Un changement incompatible porte un `!` : `feat(api)!: rename /projects payload fields`.
- Chaque PR :
  - a un titre au format Conventional Commits (il devient le message du commit fusionné) ;
  - passe la CI (lint, typage, tests unitaires, Playwright) ;
  - met à jour la section « Non publié » de `CHANGELOG.md` si le changement est visible ;
  - est fusionnée en **squash merge**, puis la branche est supprimée.
- Une migration Drizzle déjà fusionnée n'est jamais modifiée : on en ajoute une nouvelle.

## Versions

[Versionnage sémantique](https://semver.org/lang/fr/), une seule version pour tout le produit (celle du `package.json` racine). Les paquets internes `@repo/*` restent en `0.0.0` : ils ne sont jamais publiés.

| Version | Signification |
| --- | --- |
| `0.Y.0` | Une étape de la feuille de route est terminée (`0.1.0` = le cœur, `0.2.0` = les documents…) |
| `0.Y.Z` | Corrections sur cette étape |
| `1.0.0` | La sortie : installation en une commande par un inconnu |

Après la 1.0 : majeure = changement incompatible (API, format d'export, migration sans retour), mineure = fonctionnalité, correctif = correction.

### Publier une version

1. Sur une branche `chore/release-x.y.z` : renommer « Non publié » en `[x.y.z] - AAAA-MM-JJ` dans `CHANGELOG.md`, mettre à jour `version` dans le `package.json` racine.
2. PR, CI verte, squash merge.
3. Sur `main` : `git tag vx.y.z && git push origin vx.y.z`, puis une release GitHub reprenant la section du changelog.

Un correctif urgent suit le même chemin, avec une branche `fix/…` puis une version `x.y.(z+1)`.
