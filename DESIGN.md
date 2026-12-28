# DESIGN.md — Solen

Système visuel de Solen, d'après sa charte graphique (logo, couleurs, typographie, ton) et les maquettes des écrans clés. Fichiers du logo : `docs/brand/`.
Toute nouvelle interface suit ce document ; un écart se discute et se note ici.

## Intention

Un outil qu'on ouvre tous les jours : il doit rester calme, lisible et rapide. Sombre par défaut, surfaces anthracite, bordures fines. La couleur porte une information, jamais une décoration. Références : Linear (vitesse, clavier), Vercel (tableaux de bord lisibles), Notion (édition).

## Logo

Trois barres décalées en escalier : des phases qui s'enchaînent, la dernière, la plus marquée, est la phase aboutie. Le logo n'existe qu'en graphite : la marque reste neutre et laisse les couleurs aux informations de l'interface.

| Fichier (`docs/brand/`) | Usage |
|---|---|
| `solen-icone.svg` | icône d'application, avatar, favicon (`apps/web/public/favicon.svg`) : carré `#232327`, barres `#FAFAFA` |
| `solen-logo-fond-sombre.svg` / `-fond-clair.svg` | symbole et nom, sur fond sombre ou clair |
| `solen-logo-icone.svg` / `-icone-fond-clair.svg` | icône et nom : en-tête, signature d'e-mail, documents |
| `solen-symbole-fond-sombre.svg` / `-fond-clair.svg` | symbole seul, quand le nom est déjà écrit à côté |

- Dans l'interface, le logo est le composant `Logo` (`apps/web/src/components/logo.tsx`), copie de `solen-icone.svg`.
- Construction : grille de 48, barres de 20 × 8 aux coins de 4, décalées de 7 en x et de 11 en y, opacités 42 %, 75 %, 100 % ; icône au rayon de 12,5 (26 %), symbole réduit à 72 %, filet intérieur blanc à 10 %.
- Le nom est vectorisé (Inter demi-gras, −0,03 em) : ne jamais réécrire « Solen » dans une police à côté du symbole.
- Zone de protection : 16 unités de la grille autour du logo. Tailles minimales : 16 px pour le symbole et l'icône, 80 px de large pour le logo avec le nom.
- À ne pas faire : changer la couleur des barres ou en recolorer une seule, dégradé, ombre, contour, escalier réordonné ou retourné, logo clair sur une photo ou un fond moyen (passer par l'icône).

## Ton éditorial

- Français, direct, concret. Phrases courtes, verbes d'action : « Valider l'étape », « Ajouter une action », « Rouvrir ».
- Pas de vocabulaire marketing (« révolutionnaire », « puissant »), pas de point d'exclamation, pas d'émoji dans l'interface.
- Dire ce qui se passe et ce qui va se passer : « Les éléments supprimés restent ici 30 jours, le temps de changer d'avis. »
- Un cas normal (une réunion sans décision) n'est pas présenté comme une erreur.
- Dates et chiffres en français : « 12 déc. », « 47 000 € », « 2,5 h ».

## Couleurs

Thème sombre (par défaut). Les variables suivent la convention shadcn ; voir `apps/web/src/index.css`. Surfaces, du plus profond au plus proche : `background` < `panel` < `card` < `secondary`.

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
| Tuile et barres du logo, réservées au logo (`brand-tile`, `brand-mark` de la charte) | dans `logo.tsx` | `#232327`, `#FAFAFA` |

Règles :
- Le bouton principal est blanc. Le bleu sert à la sélection, au focus et à l'état « en cours », jamais à décorer.
- **Pas de halo bleu au clic.** Un champ de saisie qui a le focus n'a que sa bordure (règle globale dans `index.css`) ; l'anneau de focus ne s'affiche qu'au clavier, sur les boutons et les liens.
- Une couleur d'état apparaît toujours avec un libellé ou une icône : la couleur seule ne porte pas l'information.
- Pastilles d'état : fond à 14 % d'opacité de la couleur, texte dans sa teinte claire (`#86EFAC`, `#FCD34D`, `#93C5FD`, `#FCA5A5`).
- Pas de dégradé violet-bleu. Le seul dégradé autorisé est la couverture pastel d'un projet.
- Contraste WCAG 2.2 AA minimum sur tout texte, y compris le texte atténué sur `--card`.

Thème clair : défini par la charte avec les mêmes rôles, pas encore branché (l'application est toujours sombre).

| Variable | Clair | Variable | Clair |
|---|---|---|---|
| `--background` | `#FAFAFA` | `--primary` | `#111113` sur `#FAFAFA` |
| `--panel`, `--card` | `#FFFFFF` | `--info` | `#2563EB` (texte `#1D4ED8`) |
| `--secondary` | `#F4F4F5` | `--success` | `#16A34A` (texte `#15803D`) |
| `--border` / `--input` | `rgba(0,0,0,.08)` / `.12` | `--warning` | `#D97706` (texte `#B45309`) |
| `--foreground` | `#111113` | `--destructive` | `#DC2626` (texte `#B91C1C`) |
| `--foreground-2` | `#3F3F46` | barres du logo | `#141416` |
| `--muted-foreground` | `#63636B` | `--subtle` | `#6E6E78` (4,6 à 5:1) |

## Typographie

- Police : Inter, avec `font-feature-settings: "cv11", "ss01"`. Chiffres en `tabular-nums` partout où ils s'alignent (montants, dates, compteurs).
- Inter est servie par l'application (`@fontsource-variable/inter`), jamais par Google Fonts : la politique de contenu interdit les ressources externes.
- Échelle :

| Style | Taille / interligne | Graisse |
|---|---|---|
| chiffre clé (`display`) | 40 / 44 | 600 |
| titre de projet | 24 / 30 | 650 |
| titre de page | 18 / 24 | 600 |
| titre de section | 15 / 22 | 600 |
| texte long (cahier des charges, notes) | 16 / 28 | 400 |
| texte courant | 14 / 20 | 400 |
| interface (boutons, menus) | 13 / 18 | 500 |
| métadonnées | 12 / 16 | 400 |
| libellé en capitales | 11 / 14, +0,06 em | 600 |

- Graisses : 400, 500 (éléments interactifs, noms), 600 (titres, chiffres clés). 650–700 seulement pour le titre d'un projet et le logo.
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
| Maintenance (à venir) | turquoise `#2DD4BF` | clé |

- Pas de pastille d'icône au-dessus de chaque titre. Une icône accompagne un libellé, elle ne le remplace pas sans `aria-label`.
- Logos de connecteurs (Slack, GitHub, Pennylane) : utiliser les fichiers officiels fournis par chaque service, sans les retoucher.

## Motifs graphiques

- Hachures : `repeating-linear-gradient(135deg, rgba(255,255,255,.07) 0 1px, transparent 1px 7px)`. Elles marquent un espace « restant » ou « prévu » : fond des barres de graphique, cartes de chiffres.
- Prévu ou à venir : bordure en pointillés. Fait : plein.
- Couverture de projet : dégradé pastel, 120 px de haut, marque du projet qui chevauche le bas.
- Marque de projet, l'« Orbite » : initiale sur un disque de la couleur de la couverture, un arc par phase autour, allumé quand la phase est validée (arc continu au-delà de 8 phases, pas d'arc dans les puces du calendrier). Partout la même, jamais choisie à la main.
- Les trois barres du logo peuvent servir de motif discret (état vide, chargement), toujours en gris, jamais en couleur.

## Composants (shadcn, style base-nova)

Les composants de `packages/ui` sont ceux de shadcn (style base-nova, sur Base UI), générés par le CLI et **non retouchés** : Solen les adapte par les variables du thème (`apps/web/src/index.css`), pas en réécrivant leurs classes. Quand shadcn et ce document diffèrent sur une dimension, un rayon ou une animation, shadcn fait foi. Les seules exceptions, notées dans le code : les variantes `success` et `warning` de `badge` et `alert`, aux couleurs d'état de Solen.

| Composant | Base shadcn | Notes |
|---|---|---|
| Bouton | `button` | variantes `default` (blanc), `outline`, `secondary`, `ghost`, `destructive`, `link` ; raccourci affiché à droite |
| Puce | `badge` (variante) | lien vers un outil ou une preuve : icône + texte, 28 px |
| Pastille d'état | `badge` | variante de couleur + libellé (`success` ajoutée par Solen) |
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
- Une action réversible se fait sans confirmation, avec « Annuler » pendant quelques secondes. Une suppression passe par la corbeille ; la suppression définitive demande une confirmation.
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

- Dégradés décoratifs (bleu-violet notamment), effets de verre, ombres portées sur les cartes et les boutons.
- Cartes à bordure gauche colorée, cartes à émoji.
- Cartes imbriquées dans des cartes.
- Texte gris sur fond coloré.
- Plus d'une action principale (bouton blanc) par zone.
- Tableaux de bord remplis de chiffres que personne ne demande.
