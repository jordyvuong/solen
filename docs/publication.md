# Publication

Les versions sont publiées par release-please (`.github/workflows/release.yml`, `release-please-config.json`, `.release-please-manifest.json`). Règles de version et de titres de PR : [CONTRIBUTING.md](../CONTRIBUTING.md).

## Ce que fait le workflow

À chaque fusion sur `main`, release-please met à jour une seule PR de version, « chore: release vX.Y.Z », avec le CHANGELOG tiré des titres de PR. La fusionner crée le tag `vX.Y.Z`, la release GitHub et l'image multi-architecture `ghcr.io/<propriétaire>/<dépôt>` avec les étiquettes `X.Y.Z`, `X.Y`, `X` (après la 1.0) et `latest`. Ne jamais éditer `CHANGELOG.md` ni la version à la main.

## À faire une fois sur GitHub

1. Settings → Actions → General : cocher « Allow GitHub Actions to create and approve pull requests ».
2. Créer un jeton fine-grained (ce dépôt, Contents et Pull requests en écriture) et l'enregistrer comme secret `RELEASE_PLEASE_TOKEN`, pour que la CI tourne sur la PR de version. Sans lui, la PR de version est ouverte avec le jeton par défaut et la CI n'y tourne pas.
3. Après la première publication, passer le paquet `ghcr.io/<propriétaire>/<dépôt>` en public : sans cela, un client ne peut pas le télécharger.

## Forcer un numéro

Si les commits depuis le début ne contiennent pas de `feat`, ou pour choisir la première version, mettre `Release-As: 0.1.0` dans le corps d'un commit.
