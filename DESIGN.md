# DESIGN.md — Ariane

Système visuel d'Ariane. Source : les maquettes des écrans clés (accueil, projet, tâches, validation, création).
Toute nouvelle interface suit ce document ; un écart se discute et se note ici.

## Intention

Un outil qu'on ouvre tous les jours sans fatigue. Sombre par défaut, surfaces anthracite, bordures fines, une seule couleur d'accent pour l'action, des couleurs vives réservées aux états. Références : Linear (vitesse, clavier), Vercel (tableaux de bord lisibles), Notion (édition).

## Couleurs

Thème sombre (par défaut). Les variables suivent la convention shadcn ; voir `globals.css`.

| Rôle | Variable | Valeur |
|---|---|---|
| Fond de l'application | `--background` | `#141416` |
| Panneau principal | `--panel` | `#1A1A1D` |
| Carte | `--card` | `#1F1F23` |
| Carte surélevée, élément actif | `--secondary` | `#26262B` |
| Bordure fine | `--border` | `rgba(255,255,255,.08)` |
| Bordure de contrôle | `--input` | `rgba(255,255,255,.12)` |
| Texte | `--foreground` | `#F4F4F5` |
| Texte secondaire | `--foreground-2` | `#D4D4D8` |
| Texte atténué | `--muted-foreground` | `#9A9AA3` |
| Texte discret (libellés, heures) | `--subtle` | `#878791` (contraste 4,5:1 minimum sur fond, panneau et carte) |
| Action principale | `--primary` | `#FAFAFA` sur `#111113` |
| Accent (sélection, focus, en cours) | `--info` | `#3B82F6` |
| Succès, terminé, validé | `--success` | `#22C55E` |
| Attention, en revue, seuil | `--warning` | `#F59E0B` |
| Erreur, retard, refus | `--destructive` | `#EF4444` |

Règles :
- Le bouton principal est blanc. Le bleu sert à la sélection, au focus et à l'état « en cours », jamais à décorer.
- **Pas de halo bleu au clic.** Un champ de saisie qui a le focus n'a que sa bordure (règle globale dans `index.css`) ; l'anneau de focus ne s'affiche qu'au clavier, sur les boutons et les liens.
- Une couleur d'état apparaît toujours avec un libellé ou une icône : la couleur seule ne porte pas l'information.
- Pastilles d'état : fond à 14 % d'opacité de la couleur, texte dans sa teinte claire (`#86EFAC`, `#FCD34D`, `#93C5FD`, `#FCA5A5`).
- Pas de dégradé violet-bleu. Le seul dégradé autorisé est la couverture pastel d'un projet.
- Contraste WCAG 2.2 AA minimum sur tout texte, y compris le texte atténué sur `--card`.

Thème clair : à dériver avant la v1.0 avec les mêmes rôles.

## Typographie

- Police : Inter, avec `font-feature-settings: "cv11", "ss01"`. Chiffres en `tabular-nums` partout où ils s'alignent (montants, dates, compteurs).
- Échelle : 11 (libellés en capitales, +0,06em) · 12 · 13 · 14 (texte courant) · 15–16 (titres de section) · 18 (titre de page) · 24 (titre de projet) · 36–40 (chiffre clé).
- Graisses : 400, 500 (éléments interactifs, noms), 600 (titres, chiffres clés). Pas de 700 hors logo.
- Titres : `letter-spacing: -0.02em` à partir de 18 px.

## Espacement et formes

- Grille de 4 px. Espacements courants : 8, 12, 14, 16, 20, 24, 28, 32.
- Rayons : l'échelle de shadcn, calculée depuis `--radius` (10 px) : 6, 8, 10, 14, 18 px ; 999 (pastille).
- Hauteurs : celles des composants shadcn (bouton et champ 32 px, 36 px en taille `lg`) ; 38 (élément de menu), 46 (ligne de liste), 64 (barre du haut).
- Ombres : celles des composants shadcn pour ce qui flotte (menus, popovers, fenêtres) ; aucune sur les cartes et les boutons.

## Iconographie

- Icônes pleines (remplies), 18 px dans le menu, 16 px dans les boutons, 14 px dans les puces.
- Menu principal : icônes blanches ou grises.
- Rubriques d'un projet : une couleur fixe par module, la même partout.

| Module | Couleur | Forme |
|---|---|---|
| Vue d'ensemble | orange `#F97316` | camembert |
| Tâches | vert `#22C55E` | rond coché |
| Étapes | rouge `#EF4444` | cercle pointillé |
| Cahier des charges | rose `#F43F5E` | document |
| Comptes rendus | violet `#8B5CF6` | bulle |
| Budget | jaune `#EAB308` | pièces |
| Fichiers | bleu ciel `#38BDF8` | dossier |

- Pas de pastille d'icône au-dessus de chaque titre. Une icône accompagne un libellé, elle ne le remplace pas sans `aria-label`.
- Logos de connecteurs (Slack, GitHub, Pennylane) : utiliser les fichiers officiels fournis par chaque service, sans les retoucher.

## Motifs graphiques

- Hachures : `repeating-linear-gradient(135deg, rgba(255,255,255,.07) 0 1px, transparent 1px 7px)`. Elles marquent un espace « restant » ou « prévu » : fond des barres de graphique, cartes de chiffres.
- Prévu ou à venir : bordure en pointillés. Fait : plein.
- Couverture de projet : dégradé pastel, 120 px de haut, logo du projet qui chevauche le bas.

## Composants (shadcn, style base-nova)

Les composants de `packages/ui` sont ceux de shadcn (style base-nova, sur Base UI), générés par le CLI et **non retouchés** : Ariane les adapte par les variables du thème (`apps/web/src/index.css`), pas en réécrivant leurs classes. Quand shadcn et ce document diffèrent sur une dimension, un rayon ou une animation, shadcn fait foi. Les seules exceptions, notées dans le code : les variantes `success` et `warning` de `badge` et `alert`, aux couleurs d'état d'Ariane.

| Composant | Base shadcn | Notes |
|---|---|---|
| Bouton | `button` | variantes `default` (blanc), `outline`, `secondary`, `ghost`, `destructive`, `link` ; raccourci affiché à droite |
| Puce | `badge` (variante) | lien vers un outil ou une preuve : icône + texte, 28 px |
| Pastille d'état | `badge` | variante de couleur + libellé (`success` ajoutée par Ariane) |
| Raccourci | `kbd` | bordure fine, 11 px |
| Carte | `card` | bordure fine, pas d'ombre |
| Menu latéral | `sidebar` | menu unique de 240 px : organisation en haut, navigation et projets, profil en bas ; repliable en icônes (Ctrl+B) |
| Palette de commandes | `command` (cmdk) | Ctrl+K partout |
| Onglets / vues | `toggle-group` | Liste, Tableau, Calendrier |
| Panneau de détail | `sheet` non modal | 400 px à droite, la liste reste utilisable |
| Frise d'étapes | maison | 5 colonnes, état fait / en cours / à venir |
| Carte de tâche | maison | numéro, titre, étiquettes, PR, sous-tâches, échéance, avatar |
| Agenda du jour | maison | frise 8 h–19 h, trait « maintenant » |

## Comportements

- Mises à jour optimistes : aucune action courante n'attend le serveur à l'écran.
- Toute action courante a un raccourci, affiché dans l'interface avec le composant `Kbd` :
  - dans le bouton, à droite du libellé, jamais à côté (« Inviter ⌘ ↵ ») ;
  - en symboles adaptés au système : ⌘ ⌥ ⇧ ↵ sur Mac, Ctrl Alt ⇧ ↵ sur Windows et Linux ;
  - sans verbe ni texte autour, à 55 % d'opacité de la couleur du bouton ;
  - `aria-hidden` sur le raccourci et `aria-keyshortcuts` sur le bouton ;
  - les aides de second niveau (« I place le curseur ici ») vont dans une info-bulle, pas dans le texte.
- Une action réversible se fait sans confirmation, avec « Annuler » pendant quelques secondes. Une suppression passe par la corbeille.
- Un module désactivé est invisible, jamais grisé.
- Ce qui dépend d'un rôle est caché pour les autres ; quand une information est restreinte, un cadenas indique qui la voit.
- Chaque état vide explique quoi faire et propose l'action en un clic.

## Mouvement

Une animation explique d'où vient un élément ou ce qui a changé. Elle ne décore pas et ne fait jamais attendre.

**Réglages** (variables dans `apps/web/src/index.css`)

| Variable | Valeur | Usage |
|---|---|---|
| `--duration-fast` | 120 ms | survol, menus, fermetures |
| `--duration-base` | 180 ms | modales, panneaux, toasts |
| `--duration-slow` | 240 ms | changements de mise en page (liste, tableau) |
| `--ease-out` | `cubic-bezier(0.16, 1, 0.3, 1)` | entrées |
| `--ease-in-out` | `cubic-bezier(0.65, 0, 0.35, 1)` | déplacements |

Une sortie est toujours plus rapide que l'entrée correspondante. Pas de rebond, pas d'effet élastique, rien au-delà de 300 ms.

**Catalogue**

| Élément | Entrée | Sortie |
|---|---|---|
| Modale, panneau latéral, menu, popover, infobulle, palette Ctrl+K | animation des composants shadcn (échelle et fondu depuis le bouton qui les ouvre), non retouchée | idem |
| Bouton appuyé | s'enfonce de 1 px (composant shadcn), sauf s'il ouvre un menu | remonte au relâchement |
| Toast « Annuler » | monte de 8 px + fondu ; barre qui se vide pendant le délai d'annulation | fondu 120 ms |
| Case cochée | la coche se dessine (150 ms), puis le texte se barre | — |
| Carte de tâche glissée | se soulève (ombre + 102 %), les autres cartes se décalent en 240 ms | se repose en 180 ms |
| Étape validée | la barre de la frise se remplit, la pastille passe au vert, 240 ms | — |
| Survol | changement de fond en 120 ms | — |
| Chargement | rien avant 300 ms ; ensuite un squelette, jamais un spinner plein écran | — |

**À ne pas faire** : animer l'arrivée de chaque ligne d'une liste, les transitions de page qui retardent l'affichage, les compteurs qui défilent, les confettis.

**Accessibilité** : avec `prefers-reduced-motion: reduce`, les déplacements et changements d'échelle sont supprimés, seuls les fondus de 120 ms restent.

**Outils** : `tw-animate-css` (fourni avec shadcn), déjà utilisé par les composants via `data-open` / `data-closed` de Base UI ; Motion pour les changements de mise en page (réordonner, tableau) ; dnd-kit pour le glisser-déposer.

## À ne pas faire

- Dégradés décoratifs, effets de verre, ombres portées sur les cartes et les boutons.
- Cartes imbriquées dans des cartes.
- Texte gris sur fond coloré.
- Plus d'une action principale (bouton blanc) par zone.
- Tableaux de bord remplis de chiffres que personne ne demande.
