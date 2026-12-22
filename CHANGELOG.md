# Changelog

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
