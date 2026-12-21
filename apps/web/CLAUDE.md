# Interface — consignes

React, TanStack Router (routes fichiers sous `src/routes`), TanStack Query, Tailwind v4, shadcn/ui sur Base UI. Style visuel : `DESIGN.md`. Les messages d'erreur en français sont dans `src/lib/messages.ts`.

## Composants (shadcn, style base-nova, sur Base UI)

- Ajouter un composant : `pnpm --filter @repo/ui component <composant>` (le script corrige l'import de `cn` que le CLI écrit mal). Si la CLI veut écraser un composant déjà présent, elle s'arrête sans rien écrire : récupérer le fichier par `shadcn view` et n'adapter que ses imports.
- **Ne pas retoucher les classes des composants shadcn.** Seuls les textes anglais lus par les lecteurs d'écran sont traduits (« Close » devient « Fermer »). Ariane s'adapte par les variables du thème (`src/index.css`) ; shadcn fait foi sur les dimensions, rayons et animations.
- Base UI : `render={<Link … />}` au lieu de `asChild` (avec `nativeButton={false}` sur un `Button` rendu en lien), `onClick` sur les éléments de menu, `data-open` / `data-closed` pour les états. Les variantes `data-horizontal` et `data-vertical` sont définies dans `index.css` (Base UI pose `data-orientation`).
- Champs (`packages/ui`) : `TextField` (sur `Field` et `InputGroup`), `CodeField` (code à 6 chiffres, envoie dès le sixième), `DateField`, `TimeField` (jamais le champ natif `type="time"`), `SuggestField` (texte libre avec suggestions).
- Notifications brèves : Sonner (`toast`), monté dans la coque. Fichier en étiquette : `Attachment`. Un raccourci dans une ligne de `Command` va dans `CommandShortcut`.
- Composants propres à Ariane (mise en page, logo, QR code, frise des phases) : écrits à la main. Icônes : `lucide-react` (version épinglée).
- BlockNote (`components/document-editor.tsx`) apporte ses propres composants shadcn et son CSS arrive après le nôtre : un sélecteur qui le règle (`.bn-container`, `.bn-formatting-toolbar`) doit être plus précis que le sien.

## Pages et coque

- Coque connectée : `components/app-shell` (menu latéral repliable avec Ctrl B, barre du haut, palette Ctrl K, menu du profil). La zone `_app` exige une session, la zone `_auth` regroupe les écrans hors connexion.
- Une page déclare son nom pour le fil d'Ariane avec `staticData: { title }` (ou un loader qui renvoie `{ crumb }`) et se compose de `PageHeader`, `PageTabs` et `PageBody` (`components/page.tsx`). Son action principale va dans la barre du haut avec `TopBarAction`. `staticData.focus` : plein écran sans menu, fermé par Échap.
- L'état d'une page vit dans l'URL, en français : `?tache=RSW-12`, `?vue=liste`, `?fichier=`, `?reunion=`, `?nouvelle=true`, `?modifier=projet|phases`…
- Une entrée pas encore construite reste visible et grisée : dans le menu latéral sans étiquette (une infobulle dit « bientôt »), ailleurs marquée « Bientôt ».
- Pages de réglages : `components/settings.tsx` (`SettingsLayout`, une `SettingsRow` par réglage, une seule carte par `SettingsSection`). Pas d'encadré gris dans une carte : un avertissement est une `Alert` `warning` sous la carte, une liste vide un `Empty`.
- Toute personne s'affiche avec `UserAvatar` (photo, ou initiales).

## Données et changements

- Chaque module a ses requêtes dans `src/lib/<module>.ts`, sous la clé du projet (`['projects', …]`).
- Un changement passe par le crochet optimiste du module (`useProjectChange`, `useTaskChange`, `useFilesChange`, `useMeetingChange`…) : appliqué au cache tout de suite, annulé avec la raison si l'API refuse.
- `src/lib/realtime.ts` écoute le WebSocket : `project.changed`, `members.changed`, `document.changed`, `meeting.changed`… invalident les requêtes concernées.
- Raccourcis d'une page : `useKeyShortcut` (`lib/key-shortcut.ts`). Glisser-déposer : dnd-kit, au clavier aussi.
- Un document en direct s'ouvre par `useLiveDocument` (`lib/live-document.ts`) ; l'éditeur est `components/document-editor.tsx` (`@blocknote/shadcn` avec `withCollaboration`).

## Comptes rendus

- La page d'une réunion est une seule colonne : titre et participants, actions reportées, ordre du jour, notes. En cours, on n'écrit que dans les notes : décisions et actions y sont des blocs (`decision`, `action`, `lib/meeting-schema.ts`), ouverts par le menu « / », la barre de sélection ou les touches D et A (`addNoteLine`).
- Une fois la réunion terminée seulement, le récapitulatif (`Summary`, `components/meeting-sections.tsx`) relit décisions et actions ; chaque décision renvoie à sa ligne des notes. Responsable, échéance et tâche se règlent dans la fenêtre de relecture avant l'envoi (`components/meeting-minutes-dialog.tsx`, `lib/meeting-actions.ts`), puis dans le récapitulatif.
- Une action née d'un bloc ne se retire que dans les notes.

## Tests

Les parcours clés sont testés par Playwright (`e2e/`, à la racine) sur le build : un écran qui a besoin d'une ressource interdite par la politique de contenu fait échouer l'e2e (violations lues dans la console).
