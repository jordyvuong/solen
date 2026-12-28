<!-- Titre de la PR : format Conventional Commits en anglais, par ex. « feat(web): add task board ».
     Il devient le commit sur main. Pour un feat, fix, perf ou revert, ajouter en bas de la description
     la ligne française du CHANGELOG : voir CONTRIBUTING.md, « Commits et pull requests ». -->

## Quoi et pourquoi

<!-- Le changement en deux ou trois phrases, et le besoin auquel il répond. -->

## Comment tester

<!-- Étapes pour vérifier à la main, si les tests automatiques ne suffisent pas. -->

## Vérifications

- [ ] Règles métier dans `packages/core`, couvertes par des tests
- [ ] Droits vérifiés côté API ; ce qu'un rôle ne voit pas n'est pas envoyé
- [ ] Action sensible (validation, refus, budget, suppression) écrite dans le journal d'audit
- [ ] Interface : mise à jour optimiste, raccourci clavier et entrée Ctrl+K, état vide qui guide
- [ ] Conforme à `DESIGN.md` (une seule action principale par zone, couleur d'état toujours avec un libellé)
- [ ] Migration de base ajoutée plutôt que modifiée ; si elle est irréversible, titre en `!` et explication ci-dessous
- [ ] Captures d'écran si l'interface change
