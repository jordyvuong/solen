# Changelog

## [0.5.0](https://github.com/jordyvuong/solen/compare/v0.4.0...v0.5.0) (2026-12-28)


### Nouveautés

* les administrateurs sont prévenus des nouvelles versions, et chacun voit les nouveautés de la sienne ([#23](https://github.com/jordyvuong/solen/issues/23)) ([f64eb92](https://github.com/jordyvuong/solen/commit/f64eb92642b14f58b7d4cbe086d2a1cd74d7b01f))
* Solen demande à GitHub, au plus une fois par jour, si une nouvelle version existe ; UPDATE_CHECK=false coupe cette vérification ([#23](https://github.com/jordyvuong/solen/issues/23)) ([f64eb92](https://github.com/jordyvuong/solen/commit/f64eb92642b14f58b7d4cbe086d2a1cd74d7b01f))

## [0.4.0](https://github.com/jordyvuong/solen/compare/v0.3.0...v0.4.0) (2026-12-28)


### ⚠ BREAKING CHANGES

* l'ancienne icône des projets est supprimée de la base. Sauvegardez la base avant de mettre à jour : cette sauvegarde est nécessaire pour revenir à la 0.3.

### Nouveautés

* « Mes tâches » permet de traiter ses tâches sur place, groupées par échéance ([#12](https://github.com/jordyvuong/solen/issues/12)) ([e34ef00](https://github.com/jordyvuong/solen/commit/e34ef007ab06e8c5df63bb7a8b055e72422e2128))
* chaque projet est repéré par son initiale, entourée d'un arc par phase ([#17](https://github.com/jordyvuong/solen/issues/17)) ([f09f920](https://github.com/jordyvuong/solen/commit/f09f920dbf4c0dd508f84f85cef60871d51fa96f))
* la page Connecteurs est repensée, avec une page dédiée à Slack ([#20](https://github.com/jordyvuong/solen/issues/20)) ([177336f](https://github.com/jordyvuong/solen/commit/177336f0391ac45b666bbac51919f283a6de7ed8))
* les étapes d'un projet sont annoncées dans son canal Slack ([#15](https://github.com/jordyvuong/solen/issues/15)) ([48cb738](https://github.com/jordyvuong/solen/commit/48cb7380d8f547d348c9ab24865834add84fc054))
* les phases se modifient en liste, à côté du détail de la phase choisie ([#16](https://github.com/jordyvuong/solen/issues/16)) ([9fdf795](https://github.com/jordyvuong/solen/commit/9fdf7950f2a35626bcbd3495e5f2844c4ec85275))
* un accueil avec des compteurs, la tâche la plus urgente et la semaine à venir ([#7](https://github.com/jordyvuong/solen/issues/7)) ([5113dce](https://github.com/jordyvuong/solen/commit/5113dce65c820bbea53aae3d54b28f0cfa34fd85))
* un accueil pour la direction, avec le portefeuille des projets, les étapes franchies et les échéances ([#9](https://github.com/jordyvuong/solen/issues/9)) ([dbb5fab](https://github.com/jordyvuong/solen/commit/dbb5fabe39321783c628c0cdee2cd58b5b0cfd26))
* un accueil pour les chefs de projet, avec les décisions, les retards de l'équipe et la santé des projets ([#8](https://github.com/jordyvuong/solen/issues/8)) ([5d253c7](https://github.com/jordyvuong/solen/commit/5d253c7a167e5e6cbaf12f151419c06998202c55))
* un message Slack peut être gardé dans Solen comme décision, tâche ou preuve ([#14](https://github.com/jordyvuong/solen/issues/14)) ([5a0aef2](https://github.com/jordyvuong/solen/commit/5a0aef2a86e48e776d91ed23710be13f071d296a))


### Corrections

* la connexion des notifications n'est plus coupée avant d'être établie ([#19](https://github.com/jordyvuong/solen/issues/19)) ([c3b1eea](https://github.com/jordyvuong/solen/commit/c3b1eea17b2100a7f9428d94732cc6a9dc1b7864))
* sur téléphone et tablette, les actions restent visibles et les champs ne déclenchent plus de zoom ([#10](https://github.com/jordyvuong/solen/issues/10)) ([b8aaf63](https://github.com/jordyvuong/solen/commit/b8aaf634d8544b4c5aa9b2dec4599e977af1d66a))
* un message invalide sur la connexion des notifications n'arrête plus l'API ([#18](https://github.com/jordyvuong/solen/issues/18)) ([0d4565f](https://github.com/jordyvuong/solen/commit/0d4565f27cc169291d8ae8075dc88d9c9098b22d))
* une page piégée ne peut plus bloquer l'API à l'ajout d'un lien de preuve ([#5](https://github.com/jordyvuong/solen/issues/5)) ([a9b5c6b](https://github.com/jordyvuong/solen/commit/a9b5c6b9ea6d5ea459c09becb2c874b8dc0304c4))
* une tâche saisie est bien créée quand on clique à côté de sa carte ([#13](https://github.com/jordyvuong/solen/issues/13)) ([5f9de61](https://github.com/jordyvuong/solen/commit/5f9de617e36d0a7d589125bbb96bde7da744f8d4))

## [0.3.0](https://github.com/jordyvuong/solen/compare/v0.2.0...v0.3.0) (2026-12-22)


### ⚠ BREAKING CHANGES

* deploy/.env uses SOLEN_DOMAIN and SOLEN_VERSION instead of ARIANE_DOMAIN and ARIANE_VERSION, the image is ghcr.io/jordyvuong/solen, the Compose projects are named solen and solen-dev (new volumes), and secrets stored by the previous version (S3 key, WebDAV password) have to be typed again.

### Nouveautés

* a calendar page across every project ([42d7f2e](https://github.com/jordyvuong/solen/commit/42d7f2e54b9d4acf8144cc47791c94bfd1a4b387))
* every decision of the project's meetings on one searchable page ([3c8db0e](https://github.com/jordyvuong/solen/commit/3c8db0ed218bbd202e823fd67f05dee53ee22d50))
* meeting minutes by e-mail, and meetings started and finished at any time ([9dd6706](https://github.com/jordyvuong/solen/commit/9dd670666796f837ccf81694502f6e261cc8af8b))
* meetings go to the common trash, which reads as a table ([480faa6](https://github.com/jordyvuong/solen/commit/480faa615c76a2000ea45e3b0de45cc383170086))
* the next meeting of a point that comes back, with what was left undone ([b5cf817](https://github.com/jordyvuong/solen/commit/b5cf817cdb84bcae37dafe66db0f0968db3b75f6))
* **web:** calendar view of a project's tasks ([9bdd570](https://github.com/jordyvuong/solen/commit/9bdd5703ed64756ef01e68ac87f12ca95d5afe78))
* write decisions and actions in the meeting notes, summary once the meeting is over ([8b344c6](https://github.com/jordyvuong/solen/commit/8b344c6b76f02796bfc539264765cdb7dfcc3b7b))


### Corrections

* **web:** the empty cahier des charges looks like the empty minutes ([1e0bf6b](https://github.com/jordyvuong/solen/commit/1e0bf6bd8659ac17acb056d450bd5e53b7a1a367))


### Divers

* rename the product from Ariane to Solen, with its logo ([c46901e](https://github.com/jordyvuong/solen/commit/c46901e8f974bea1e282ceec12523089e8a4efac))

## [0.2.0](https://github.com/jordyvuong/solen/compare/v0.1.0...v0.2.0) (2026-12-12)


### Nouveautés

* documents of reference on the specification, such as a call for tenders
* meeting minutes with agenda, notes, decisions and actions that become tasks
* the project's specification, written with a block editor
* the specification can be commented, on a passage or as a whole, and people can be mentioned in tasks
* the specification can be compared with a version
* the specification is edited live by several people at once
* the specification is validated and kept in versions
* **web:** redesign the specification page after the Documents mockup


### Corrections

* harden the live editing of documents after its security audit
* **web:** a compact formatting toolbar in the document editor
* **web:** no focus halo around the comment box, the border is enough
* **web:** task board and list layout, even spacing of the app frame, slimmer sidebar, no focus ring after a shortcut
* **web:** tasks page height, fading scroll edges, one switch component, comment box in the reading column
* **web:** the notes are the page of a meeting, the rest stands beside them

## 0.1.0 (2026-12-01)


### Nouveautés

* add a profile photo
* **api:** add authentication with Better Auth
* **api:** add phase gates and validations
* **api:** add project tasks
* **api:** add projects, phases and project teams
* **api:** add two-factor authentication, SSO providers, sign-in links and audit log
* **docker:** production setup with Caddy and security headers
* each organization chooses its file storage, with migration
* file preview, version history and new versions
* files in tasks, and proofs as files or checked links
* members page to invite people, change roles and remove members
* one trash for everything, deleted for good on demand, and multiple selection
* project files on the server's disk, with versions, trash and antivirus
* put projects in a trash, restorable for thirty days
* **storage:** S3 and WebDAV drivers
* the team asks for a phase validation, someone else decides
* **web:** a dialog explains each refused upload
* **web:** add sign-in and account screens
* **web:** add the app shell and redo settings pages
* **web:** add the project tasks board
* **web:** create projects in three steps and open their page
* **web:** drive projects through their gates
* **web:** edit a project and its phases from its page
* **web:** files as shadcn attachments, and the picker's keys in place
* **web:** list view of the tasks
* **web:** my tasks, phase tasks and tasks in Ctrl K
* **web:** open a task in a large window
* **web:** polish sign-in and settings screens
* **web:** right-click menu on task cards and rows
* **web:** show decisions awaiting the user on the home page
* **web:** storage page redesigned after the Stockage mockup
* **web:** unfold the open project in the side menu


### Corrections

* **ui:** highlight only the selected command palette item
* **web:** arrows keep going through files in the preview
* **web:** confirm before removing someone from a project team
* **web:** drop paper from the backup codes advice
* **web:** readable person picker when adding a project member


### CI

* start releases at 0.1.0 and leave the release manifest to release-please

## Changelog

À partir de la v0.1, ce fichier sera tenu à jour automatiquement par release-please à partir des commits de `main` (voir `CONTRIBUTING.md`). Ne pas le modifier à la main.
