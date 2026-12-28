# Publication

Les versions sont publiées par release-please (`.github/workflows/release.yml`, `release-please-config.json`, `.release-please-manifest.json`). Règles de version et de titres de PR : [CONTRIBUTING.md](../CONTRIBUTING.md).

## Ce que fait le workflow

À chaque fusion sur `main`, release-please met à jour une seule PR de version, « chore: release vX.Y.Z », avec le CHANGELOG tiré des titres de PR, ou de leur ligne française (voir CONTRIBUTING.md). Les instances lisent ces notes (ADR 0011). La fusionner crée le tag `vX.Y.Z`, la release GitHub et l'image multi-architecture `ghcr.io/<propriétaire>/<dépôt>` avec les étiquettes `X.Y.Z`, `X.Y`, `X` (après la 1.0) et `latest`. Ne jamais éditer `CHANGELOG.md` ni la version à la main.

## Forcer un numéro

Si les commits depuis le début ne contiennent pas de `feat`, ou pour choisir la première version, mettre `Release-As: 0.1.0` dans le corps d'un commit.
