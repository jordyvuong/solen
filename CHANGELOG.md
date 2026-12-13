# Changelog

## [0.2.0](https://github.com/jordyvuong/ariane/compare/v0.1.0...v0.2.0) (2026-12-12)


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
