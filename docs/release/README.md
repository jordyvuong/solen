# Publication automatisée (à activer à la fin de la v0.1)

Fichiers prêts pour release-please, mis de côté tant qu'il n'y a rien à publier.

## Activer

1. Déplacer les fichiers à leur place :
   ```sh
   git mv docs/release/release.yml .github/workflows/release.yml
   git mv docs/release/release-please-config.json release-please-config.json
   git mv docs/release/.release-please-manifest.json .release-please-manifest.json
   ```
2. Sur GitHub :
   - Settings → Actions → General : cocher « Allow GitHub Actions to create and approve pull requests ».
   - Créer un jeton fine-grained (ce dépôt, Contents et Pull requests en écriture) et l'enregistrer comme secret `RELEASE_PLEASE_TOKEN`, pour que la CI tourne sur la PR de version.
3. Fusionner sur `main` : release-please ouvre la PR « chore: release v0.1.0 » avec le CHANGELOG tiré de tout l'historique.
4. Après la première publication, passer le paquet `ghcr.io/<propriétaire>/<dépôt>` en public.

Si les commits depuis le début ne contiennent pas de `feat`, forcer le numéro avec `Release-As: 0.1.0` dans le corps d'un commit.

## Ce que fait le workflow

À chaque fusion sur `main`, release-please met à jour une seule PR de version. La fusionner crée le tag `vX.Y.Z`, la release GitHub et l'image multi-architecture avec les étiquettes `X.Y.Z`, `X.Y`, `X` (après la 1.0) et `latest`.
