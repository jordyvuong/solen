import { expect, test, type Page } from '@playwright/test'
import { resetInstance } from './support/db'
import { APP_URL } from './support/env'
import { latestEmail } from './support/mailpit'
import { totp } from './support/totp'

// One story, in order, on a fresh instance: install, sign in, reset a password,
// invite, sign in by link, then two-factor authentication (last: it changes sign-in).
test.describe.configure({ mode: 'serial' })

// Mailpit is shared with development: unique addresses keep each run's emails apart.
const run = Date.now().toString(36)
const admin = {
  organization: 'Atelier Dupont',
  name: 'Claire Dupont',
  email: `claire.${run}@dupont.example`,
  password: 'correct horse battery',
}
const newPassword = 'staple battery horse'
const guest = {
  name: 'Marc Leroy',
  email: `marc.${run}@dupont.example`,
  password: 'marc password 42',
}
const ines = {
  name: 'Inès Garnier',
  email: `ines.${run}@dupont.example`,
  password: 'ines password 42',
}
const paul = { email: `paul.${run}@dupont.example` }

/** The status the app shows (« Enregistré »): the editor has one too, only read aloud. */
const appStatus = (page: Page) => page.locator('[role="status"]:not(.bn-live-announcer)')

test.beforeAll(resetInstance)

// The API serves the app with its Content-Security-Policy (apps/api/src/http/security-headers.ts):
// a screen that needs something the policy forbids fails here, not in a customer's browser.
const violations: string[] = []
test.beforeEach(({ page }) => {
  violations.length = 0
  page.on('console', (message) => {
    if (message.type() === 'error' && /Content[- ]Security[- ]Policy/i.test(message.text())) {
      violations.push(message.text())
    }
  })
})
test.afterEach(() => {
  expect(violations, 'Content-Security-Policy violations').toEqual([])
})

/** The signed-in home ("Ce qui m'attend") greets the user by first name. */
async function expectHome(page: Page, firstName: string) {
  await expect(page.getByRole('heading', { level: 1, name: `Bonjour ${firstName}` })).toBeVisible()
}

/** Opens the account menu (avatar at the bottom of the rail) and picks an entry. */
async function accountMenu(page: Page, item: string) {
  await page.getByRole('button', { name: /^Compte de / }).click()
  await page.getByRole('menuitem', { name: item }).click()
}

async function signOut(page: Page) {
  await accountMenu(page, 'Se déconnecter')
  await expect(page).toHaveURL(/\/connexion$/)
}

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel('E-mail professionnel').fill(email)
  await page.getByLabel('Mot de passe', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Se connecter' }).click()
}

declare global {
  interface Window {
    reactCommits: number
  }
}

/** Counts React's commits through the hook it offers its developer tools, built or not. */
function countCommits() {
  window.reactCommits = 0
  Object.assign(window, {
    __REACT_DEVTOOLS_GLOBAL_HOOK__: {
      supportsFiber: true,
      inject: () => 1,
      onCommitFiberRoot: () => (window.reactCommits += 1),
      onCommitFiberUnmount: () => {},
      onPostCommitFiberRoot: () => {},
      checkDCE: () => {},
    },
  })
}

test('first run: the setup creates the organization and its admin', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL(/\/installation$/)

  // Errors are shown next to their field, without a request.
  await page.getByRole('button', { name: 'Créer l’organisation' }).click()
  await expect(page.getByLabel('Organisation')).toHaveAttribute('aria-invalid', 'true')

  await page.getByLabel('Organisation').fill(admin.organization)
  await page.getByLabel('Votre nom').fill(admin.name)
  await page.getByLabel('E-mail professionnel').fill(admin.email)
  await page.getByLabel('Mot de passe', { exact: true }).fill(admin.password)
  await page.getByRole('button', { name: 'Créer l’organisation' }).click()

  await expectHome(page, 'Claire')
  await expect(page.getByRole('banner')).toContainText(`${admin.organization} / Accueil`)
  await page.getByRole('button', { name: /^Compte de / }).click()
  await expect(page.getByRole('menu')).toContainText(`Administrateur · ${admin.organization}`)
  await page.keyboard.press('Escape')

  // Setup is a one-time screen.
  await page.goto('/installation')
  await expect(page).toHaveURL(/\/$/)
})

test('sign-out, protected pages and sign-in', async ({ page }) => {
  await page.goto('/connexion')
  await signIn(page, admin.email, admin.password)
  await signOut(page)
  await expect(
    page.getByRole('heading', { name: `Connexion à ${admin.organization}` }),
  ).toBeVisible()
  await expect(page.getByRole('contentinfo')).toContainText(
    `Données hébergées sur le serveur d’${admin.organization}`,
  )
  // No provider is configured for these tests: no SSO button, no "ou" divider.
  await expect(page.getByRole('button', { name: /Continuer avec/ })).toHaveCount(0)
  await expect(page.getByText('ou', { exact: true })).toHaveCount(0)

  // The password can be shown before submitting.
  const password = page.getByLabel('Mot de passe', { exact: true })
  await password.fill('secret')
  await page.getByRole('button', { name: 'Afficher le mot de passe' }).click()
  await expect(password).toHaveAttribute('type', 'text')
  await page.getByRole('button', { name: 'Masquer le mot de passe' }).click()
  await expect(password).toHaveAttribute('type', 'password')

  await page.goto('/?vue=tableau')
  await expect(page).toHaveURL(/\/connexion\?redirect=/)

  await signIn(page, admin.email, 'wrong password')
  await expect(page.getByRole('alert')).toHaveText('Adresse e-mail ou mot de passe incorrect.')

  await page.getByLabel('Mot de passe', { exact: true }).fill(admin.password)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  // Back where the user was going.
  await expect(page).toHaveURL(/\/\?vue=tableau$/)
  await expectHome(page, 'Claire')
})

test('forgotten password: the emailed link sets a new one', async ({ page }) => {
  await page.goto('/connexion')
  await page.getByRole('link', { name: 'Mot de passe oublié ?' }).click()
  await expect(page.getByRole('heading', { name: 'Mot de passe oublié' })).toBeVisible()
  await page.getByLabel('E-mail professionnel').fill(admin.email)
  await page.getByRole('button', { name: 'Envoyer le lien' }).click()
  await expect(page.getByRole('heading', { name: 'Vérifiez vos e-mails' })).toBeVisible()

  const email = await latestEmail(admin.email)
  expect(email.subject).toContain('mot de passe')
  await page.goto(email.link)
  await expect(page).toHaveURL(/\/nouveau-mot-de-passe\?token=/)

  await page.getByLabel('Nouveau mot de passe', { exact: true }).fill(newPassword)
  await page.getByLabel('Confirmation', { exact: true }).fill('something else entirely')
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByText('Les deux mots de passe ne correspondent pas.')).toBeVisible()

  await page.getByLabel('Confirmation', { exact: true }).fill(newPassword)
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByRole('status')).toContainText('Mot de passe modifié')

  // The link only works once.
  await page.goto(email.link)
  await expect(page.getByRole('heading', { name: 'Lien expiré' })).toBeVisible()

  await page.goto('/connexion')
  await signIn(page, admin.email, newPassword)
  await expectHome(page, 'Claire')
})

test('invitation: a new member creates their account from the email', async ({ page, browser }) => {
  await page.goto('/connexion')
  await signIn(page, admin.email, newPassword)
  await expectHome(page, 'Claire')

  // Ctrl K "Inviter des personnes" opens the members page, cursor in the first address.
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Rechercher une page ou une action…').fill('inviter')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Membres', exact: true })).toBeVisible()
  const first = page.getByLabel('Adresse e-mail 1')
  await expect(first).toBeFocused()

  // Addresses pasted from an address book spread over one line each, then each gets its role.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  const pasted = `${guest.name} <${guest.email}>, ${ines.email}; ${paul.email}`
  await page.evaluate(`navigator.clipboard.writeText(${JSON.stringify(pasted)})`)
  await page.keyboard.press('ControlOrMeta+v')
  await expect(page.getByLabel('Adresse e-mail 3')).toHaveValue(paul.email)
  await page.getByRole('combobox', { name: `Rôle de ${guest.email}` }).click()
  await page.getByRole('option', { name: /^Direction/ }).click()
  await page.getByRole('button', { name: 'Inviter 3 personnes' }).click()
  await expect(page.getByText('3 invitations envoyées')).toBeVisible()

  const pending = page.getByRole('region', { name: /^Invitations en attente/ })
  await expect(pending).toContainText(guest.email)
  await expect(pending).toContainText('Direction')
  await page.getByRole('button', { name: `Annuler l’invitation de ${paul.email}` }).click()
  await expect(pending).not.toContainText(paul.email)
  await expect(page.getByRole('region', { name: /^Invitations en attente \(2\)/ })).toBeVisible()

  const email = await latestEmail(guest.email)
  const context = await browser.newContext()
  const guestPage = await context.newPage()
  await guestPage.goto(email.link)

  await expect(
    guestPage.getByRole('heading', { name: `Rejoindre ${admin.organization}` }),
  ).toBeVisible()
  await expect(guestPage.getByText('avec le rôle direction')).toBeVisible()
  await expect(guestPage.getByLabel('E-mail professionnel')).toHaveValue(guest.email)
  await guestPage.getByLabel('Votre nom').fill(guest.name)
  await guestPage.getByLabel('Mot de passe', { exact: true }).fill(guest.password)
  await guestPage.getByRole('button', { name: 'Créer mon compte' }).click()

  await expectHome(guestPage, 'Marc')
  await guestPage.getByRole('button', { name: /^Compte de / }).click()
  await expect(guestPage.getByRole('menu')).toContainText('Direction')
  await guestPage.keyboard.press('Escape')

  // The link is spent.
  await guestPage.goto(email.link)
  await expect(guestPage.getByRole('heading', { name: 'Invitation introuvable' })).toBeVisible()
  await context.close()
})

test('app shell: Ctrl K palette and collapsible menu', async ({ page }) => {
  await page.goto('/connexion')
  await signIn(page, admin.email, newPassword)
  await expectHome(page, 'Claire')

  // Ctrl B collapses the side menu to icons; the choice is remembered on this browser.
  const menuHeading = page.getByRole('navigation').getByText('Projets', { exact: true })
  await expect(menuHeading).toBeVisible()
  await page.keyboard.press('Control+b')
  await expect(menuHeading).toBeHidden()
  await expect(page.getByRole('button', { name: 'Afficher le menu' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Ce qui m’attend' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: /^Bonjour / })).toBeVisible()
  await expect(menuHeading).toBeHidden()
  await page.keyboard.press('Control+b')
  await expect(menuHeading).toBeVisible()

  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Rechercher une page ou une action…').fill('sécurité du compte')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/compte\/securite$/)
  await expect(page.getByRole('heading', { name: 'Connexion et sécurité' })).toBeVisible()
  await signOut(page)
})

/** A radio card: its input is visually hidden, the user clicks the card (its label). */
function choose(page: Page, name: string | RegExp) {
  return page
    .locator('label')
    .filter({ has: page.getByRole('radio', { name }) })
    .click()
}

test('projects: created in three steps, then the team changes live', async ({ page, browser }) => {
  await page.goto('/connexion')
  await signIn(page, admin.email, newPassword)
  await expectHome(page, 'Claire')

  // No project yet: the menu offers to create the first one, from a template by default.
  await page.getByRole('button', { name: 'Créer un projet' }).click()
  const start = page.getByRole('dialog', { name: 'Nouveau projet' })
  await expect(start.getByRole('radio', { name: /Partir d’un modèle/ })).toBeChecked()
  await expect(start.getByRole('radio', { name: /Importer/ })).toBeDisabled()
  await start.getByRole('button', { name: 'Continuer' }).click()
  await expect(start).toBeHidden()
  await expect(page).toHaveURL(/\/projets\/nouveau$/)

  // 1. The essentials: only the name is required; the code follows it.
  await page.getByRole('button', { name: 'Continuer' }).click()
  await expect(page.getByLabel('Nom du projet')).toHaveAttribute('aria-invalid', 'true')
  await page.getByLabel('Nom du projet').fill('Refonte du site web')
  await expect(page.getByText('Les tâches s’appelleront RSW-1')).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Aperçu' })).toContainText(
    'Refonte du site web',
  )
  await page.getByLabel('Client').fill('Agence Martin')
  // The 15th of the month shown: never a day of the next or previous month.
  await page.getByRole('button', { name: 'Début' }).click()
  await page.getByRole('dialog').getByRole('button', { name: / 15 / }).click()
  await page.getByRole('button', { name: 'Continuer' }).click()

  // 2. The phases come from a template, dated from the start, and can be changed.
  await expect(page.getByRole('heading', { name: 'Les phases du projet' })).toBeVisible()
  await expect(page.getByLabel('Nom de la phase 1')).toHaveValue('Cadrage')
  await expect(page.getByLabel('Aperçu du calendrier')).toContainText('10 semaines')
  await page.getByRole('radio', { name: /^Événement/ }).check()
  await expect(page.getByLabel('Nom de la phase 1')).toHaveValue('Préparation')
  await page.getByRole('button', { name: 'Supprimer Logistique' }).click()
  await page.getByRole('button', { name: 'Ajouter une phase' }).click()
  await page.getByLabel('Nom de la phase 3').fill('Bilan')
  await page.getByRole('button', { name: 'Continuer' }).click()

  // 3. The people: the creator manages the project; others are added by name or e-mail.
  await expect(page.getByRole('heading', { name: 'Les personnes' })).toBeVisible()
  await expect(page.getByRole('combobox', { name: `Rôle de ${admin.name}` })).toContainText(
    'Chef de projet',
  )
  await page.getByRole('combobox', { name: 'Ajouter un membre par nom ou e-mail' }).fill('marc')
  await page.getByRole('option', { name: new RegExp(guest.name) }).click()
  await page.getByRole('combobox', { name: `Rôle de ${guest.name}` }).click()
  await page.getByRole('option', { name: 'Valideur' }).click()
  await page.getByRole('button', { name: 'Créer le projet' }).click()
  await expect(page.getByText('Projet créé')).toBeVisible()

  await expect(page.getByRole('heading', { level: 1, name: 'Refonte du site web' })).toBeVisible()
  await expect(page.getByRole('banner')).toContainText(
    `${admin.organization} / Projets / Refonte du site web`,
  )
  await expect(
    page.getByRole('region', { name: 'Étapes du projet' }).getByRole('listitem'),
  ).toHaveText([/^Préparation/, /^Jour J/, /^Bilan/])
  await expect(
    page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', {
      name: 'Refonte du site web',
    }),
  ).toHaveAttribute('aria-current', 'page')
  const projectUrl = page.url()

  // Marc (direction) has the page open: he sees changes without reloading.
  const context = await browser.newContext()
  const marcPage = await context.newPage()
  await marcPage.goto('/connexion')
  await signIn(marcPage, guest.email, guest.password)
  await expectHome(marcPage, 'Marc')
  await marcPage.goto(projectUrl)
  const marcTeam = marcPage.getByRole('region', { name: 'Équipe' })
  await expect(marcTeam).toContainText('Valideur')
  // Not the project manager: no team controls.
  await expect(marcTeam.getByRole('button', { name: 'Ajouter' })).toBeHidden()

  const team = page.getByRole('region', { name: 'Équipe' })
  await team.getByRole('button', { name: `Modifier le rôle de ${guest.name}` }).click()
  await page.getByRole('menuitemradio', { name: 'Contributeur' }).click()
  await expect(team).toContainText('Contributeur')
  await expect(marcTeam).toContainText('Contributeur')
  await context.close()

  // Removing someone asks first; the last project manager cannot be removed.
  await team.getByRole('button', { name: `Modifier le rôle de ${admin.name}` }).click()
  await page.getByRole('menuitem', { name: 'Retirer du projet…' }).click()
  const confirm = page.getByRole('alertdialog')
  await expect(confirm).toContainText('seul chef de projet')
  await expect(confirm.getByRole('button', { name: 'Retirer du projet' })).toBeHidden()
  await confirm.getByRole('button', { name: 'Compris' }).click()
  await expect(team).toContainText(admin.name)
  // Anyone else: the dialog says what it changes, and Annuler keeps them.
  await team.getByRole('button', { name: `Modifier le rôle de ${guest.name}` }).click()
  await page.getByRole('menuitem', { name: 'Retirer du projet…' }).click()
  await expect(confirm).toContainText(`${guest.name} quitte l’équipe`)
  await confirm.getByRole('button', { name: 'Annuler' }).click()
  await expect(confirm).toBeHidden()
  await expect(team).toContainText(guest.name)

  // The details change from the page: on screen at once, kept after a reload.
  await page.getByRole('button', { name: 'Plus d’actions' }).click()
  await page.getByRole('menuitem', { name: 'Modifier le projet' }).click()
  const details = page.getByRole('dialog', { name: 'Modifier le projet' })
  await details.getByLabel('Client').fill('Agence Martin et Fils')
  await details.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(details).toBeHidden()
  await expect(page.getByText('Agence Martin et Fils ·')).toBeVisible()

  // The whole project leaves as one archive, from the same menu.
  await page.getByRole('button', { name: 'Plus d’actions' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Exporter le projet' }).click()
  expect((await download).suggestedFilename()).toMatch(/\(export \d{4}-\d{2}-\d{2}\)\.zip$/)

  // So do the phases: renamed, deleted after a confirmation.
  await page.getByRole('button', { name: 'Plus d’actions' }).click()
  await page.getByRole('menuitem', { name: 'Modifier les phases' }).click()
  const phasesPanel = page.getByRole('dialog', { name: 'Phases', exact: true })
  const phaseRows = phasesPanel.locator('ol > li')
  await phaseRows.nth(2).locator('button').last().click()
  await phasesPanel.getByLabel('Nom de la phase 3').fill('Retour d’expérience')
  await phasesPanel.getByLabel('Nom de la phase 3').press('Enter')
  await phaseRows.nth(1).locator('button').last().click()
  await phasesPanel.getByRole('button', { name: 'Actions de Jour J' }).click()
  await page.getByRole('menuitem', { name: 'Supprimer la phase' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Supprimer' }).click()
  await expect(phasesPanel.getByLabel('Nom de la phase 2')).toHaveValue('Retour d’expérience')
  await page.keyboard.press('Escape')
  await expect(phasesPanel).toBeHidden()
  await page.reload()
  await expect(page.getByText('Agence Martin et Fils ·')).toBeVisible()
  await expect(
    page.getByRole('region', { name: 'Étapes du projet' }).getByRole('listitem'),
  ).toHaveText([/^Préparation/, /^Retour d’expérience/])

  // The project starts (no launch approval by default): its first phase opens.
  await page.getByRole('button', { name: 'Démarrer le projet' }).click()
  const exit = page.getByRole('region', { name: 'Pour sortir de Préparation' })
  await expect(exit).toContainText('0 sur 2')

  // A criterion checked. No one but the manager decides: she would validate directly,
  // once each criterion is checked or lifted; she does not ask herself.
  // Checked with its proof: a file dropped from the "Ajouter une preuve" window.
  await exit
    .getByRole('listitem')
    .filter({ hasText: 'Lieu réservé' })
    .getByRole('button', { name: 'Ajouter une preuve' })
    .click()
  const proof = page.getByRole('dialog')
  await expect(proof.getByRole('tab', { name: 'Fichier' })).toHaveAttribute('aria-selected', 'true')
  const chooser = page.waitForEvent('filechooser')
  await proof.getByRole('button', { name: 'Déposer un fichier' }).click()
  await (
    await chooser
  ).setFiles({
    name: 'reservation-salle.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7'),
  })
  await expect(exit.getByRole('link', { name: 'Preuve : reservation-salle.pdf' })).toBeVisible()
  await expect(exit).toContainText('1 sur 2')
  await expect(exit.getByRole('button', { name: 'Demander la validation' })).toBeHidden()
  await expect(exit.getByRole('button', { name: 'Valider la phase' })).toBeDisabled()
  await expect(exit).toContainText('Personne d’autre ne valide : vous validez directement.')

  // The team asks: Marc, who contributes, requests the validation; the manager decides.
  const marcContext = await browser.newContext()
  const marc = await marcContext.newPage()
  await marc.goto('/connexion')
  await signIn(marc, guest.email, guest.password)
  await expectHome(marc, 'Marc')
  await marc.goto(projectUrl)
  const marcExit = marc.getByRole('region', { name: 'Pour sortir de Préparation' })
  await marcExit.getByRole('button', { name: 'Demander la validation' }).click()
  const ask = marc.getByRole('dialog', { name: 'Demander la validation de Préparation' })
  await expect(ask).toContainText('Le chef de projet est prévenu')
  await ask.getByLabel('Message').fill('Le lieu est réservé, les prestataires suivent.')
  await ask.getByRole('button', { name: 'Envoyer la demande' }).click()

  // A refusal first, with its reason…
  await exit.getByRole('link', { name: 'Examiner' }).click()
  await page.getByRole('button', { name: /Refuser/ }).click()
  await expect(page.getByRole('alert')).toContainText('Expliquez votre refus')
  await page.getByLabel(/Commentaire/).fill('Il manque la confirmation du traiteur.')
  await page.getByRole('button', { name: /Refuser/ }).click()
  await expect(page.getByRole('heading', { name: 'Décisions' })).toBeVisible()
  await page.getByRole('link', { name: 'Refonte du site web' }).first().click()
  await expect(exit).toContainText('Il manque la confirmation du traiteur.')

  // …then Marc asks again: the discussion keeps the whole thread.
  await expect(marcExit).toContainText('Il manque la confirmation du traiteur.')
  await marcExit.getByRole('button', { name: 'Demander la validation' }).click()
  await ask.getByLabel('Message').fill('Le traiteur a confirmé.')
  await ask.getByRole('button', { name: 'Envoyer la demande' }).click()
  await expect(marcExit.getByRole('link', { name: 'Voir la demande' })).toBeVisible()
  await marcContext.close()
  await expect(exit.getByRole('link', { name: 'Examiner' })).toBeVisible()

  // "Ce qui m'attend" puts what awaits a decision first.
  await page.goto('/')
  const decide = page.getByRole('region', { name: 'À décider maintenant' })
  await expect(decide).toContainText('Passer de Préparation à Retour d’expérience')
  await expect(decide).toContainText('Refonte du site web')
  await expect(decide).toContainText('1 critère manquant')
  await decide.getByRole('link', { name: 'Examiner la demande' }).click()
  const discussion = page.getByRole('region', { name: 'Discussion' })
  await expect(discussion.getByRole('listitem')).toHaveText([
    /Le lieu est réservé, les prestataires suivent\./,
    /refusé.*Il manque la confirmation du traiteur\./,
    /Le traiteur a confirmé\./,
  ])
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    /Préparation.*Retour d’expérience/,
  )
  const approve = page.getByRole('button', { name: /Valider le passage en Retour d’expérience/ })
  await expect(approve).toBeDisabled()
  await page.getByRole('button', { name: 'Lever le critère Prestataires confirmés' }).click()
  await page.getByLabel('Pourquoi le lever ?').fill('Confirmés par téléphone')
  await page.getByRole('button', { name: 'Lever le critère', exact: true }).click()
  await expect(approve).toBeEnabled()
  await approve.click()
  await expect(page.getByRole('heading', { name: 'Décisions' })).toBeVisible()
  await page.getByRole('link', { name: 'Refonte du site web' }).first().click()
  await expect(
    page.getByRole('region', { name: 'Pour sortir de Retour d’expérience' }),
  ).toBeVisible()

  // The tasks: reached from the project's sub-menu, the board opens on the phase in progress.
  const parts = page.getByRole('group', { name: 'Parties de Refonte du site web' })
  await expect(parts.getByRole('link', { name: 'Vue d’ensemble' })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await parts.getByRole('link', { name: 'Tâches' }).click()
  await expect(parts.getByRole('link', { name: 'Tâches' })).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('heading', { level: 1, name: 'Tâches' })).toBeVisible()
  await expect(page.getByRole('banner')).toContainText('Refonte du site web / Tâches')
  await expect(page.getByRole('button', { name: /Étape : Retour d’expérience/ })).toBeVisible()
  await expect(page.getByText('Aucune tâche pour l’instant')).toBeVisible()

  // C types a task in "À faire"; Enter makes room for the next one, a click away creates it too.
  await page.keyboard.press('c')
  const newTask = page.getByLabel('Titre de la nouvelle tâche')
  await newTask.fill('Rédiger le bilan')
  await newTask.press('Enter')
  await newTask.fill('Envoyer le questionnaire')
  await page.getByRole('heading', { level: 1, name: 'Tâches' }).click()
  await expect(newTask).toHaveCount(0)
  // Escape drops what was typed.
  await page.keyboard.press('c')
  await newTask.fill('Brouillon')
  await newTask.press('Escape')
  await expect(newTask).toHaveCount(0)
  await expect(page.getByText('Brouillon')).toHaveCount(0)
  const todo = page.getByRole('region', { name: 'À faire' })
  await expect(todo.getByRole('button', { name: /^RSW-\d, / })).toHaveText([
    /Envoyer le questionnaire/,
    /Rédiger le bilan/,
  ])

  // A card opens its detail beside the board, its link in the URL.
  await todo.getByRole('button', { name: 'RSW-1, Rédiger le bilan' }).click()
  await expect(page).toHaveURL(/tache=RSW-1/)
  const detail = page.getByRole('complementary', { name: 'Rédiger le bilan' })
  await detail.getByRole('combobox', { name: 'Statut' }).click()
  await page.getByRole('option', { name: 'En cours' }).click()
  const inProgress = page.getByRole('region', { name: 'En cours' })
  await expect(inProgress).toContainText('Rédiger le bilan')
  await detail.getByLabel('Ajouter une sous-tâche').fill('Recueillir les retours')
  await detail.getByLabel('Ajouter une sous-tâche').press('Enter')
  await expect(detail).toContainText('0 sur 1')
  // Ticked once saved (a sub-task still being sent cannot be).
  await expect(detail.getByRole('checkbox', { name: 'Recueillir les retours' })).toBeEnabled()
  await detail.getByText('Recueillir les retours').click()
  await expect(detail.getByRole('checkbox', { name: 'Recueillir les retours' })).toBeChecked()
  await expect(detail).toContainText('1 sur 1')
  await expect(inProgress).toContainText('1/1')
  await detail
    .getByLabel('Description')
    .fill('Synthèse des retours des participants et des prestataires.')
  await detail.getByRole('combobox', { name: 'Responsable' }).click()
  await page.getByRole('option', { name: admin.name }).click()
  await detail.getByRole('combobox', { name: 'Priorité' }).click()
  await page.getByRole('option', { name: 'Haute' }).click()
  await detail.getByRole('button', { name: 'Ajouter' }).click()
  await page.getByLabel('Chercher ou créer une étiquette').fill('Bilan')
  await page.getByLabel('Chercher ou créer une étiquette').press('Enter')
  await page.keyboard.press('Escape')
  await expect(inProgress).toContainText('Synthèse des retours')
  await expect(inProgress).toContainText('Bilan')
  await detail.getByRole('button', { name: 'Attendre une autre tâche' }).click()
  await page.getByLabel('Chercher une tâche').fill('quest')
  await page.getByRole('dialog').getByRole('button', { name: /RSW-2/ }).click()
  await expect(detail.getByRole('region', { name: 'Dépendances' })).toContainText('RSW-2')
  await expect(inProgress).toContainText('Bloquée')
  await page.getByLabel('Commenter').fill('Premier jet demain.')
  await page.getByLabel('Commenter').press('Control+Enter')
  await expect(detail.getByRole('region', { name: 'Activité' })).toContainText(
    `${admin.name} a déplacé la tâche en En cours`,
  )
  await expect(detail.getByRole('region', { name: 'Activité' })).toContainText(
    'Premier jet demain.',
  )
  // Esc leaves the comment field; Space enlarges the task, "Réduire" brings the panel back.
  await page.keyboard.press('Escape')
  await page.keyboard.press('Space')
  const big = page.getByRole('dialog', { name: 'Rédiger le bilan' })
  await expect(big).toBeVisible()
  await expect(page).toHaveURL(/agrandie=true/)
  await expect(big).toContainText('1 sur 1 dans En cours')
  await expect(big.getByRole('button', { name: 'Tâche suivante (J)' })).toBeDisabled()
  await big.getByRole('button', { name: 'Réduire en panneau' }).click()
  await expect(big).toBeHidden()
  await expect(detail).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(detail).toBeHidden()

  // Dragged to another column.
  const card = todo.getByRole('button', { name: 'RSW-2, Envoyer le questionnaire' })
  const review = page.getByRole('region', { name: 'En revue' })
  const from = await card.boundingBox()
  const to = await review.boundingBox()
  if (!from || !to) throw new Error('board not laid out')
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + 60, { steps: 12 })
  await page.mouse.up()
  await expect(review).toContainText('Envoyer le questionnaire')
  await page.reload()
  await expect(review).toContainText('Envoyer le questionnaire')

  // The list shows the same tasks, a group per status; Done folds away.
  await page
    .getByRole('group', { name: 'Affichage' })
    .getByRole('button', { name: 'Liste' })
    .click()
  await expect(page).toHaveURL(/vue=liste/)
  await expect(page.getByRole('list', { name: 'En cours' })).toContainText('Rédiger le bilan')
  await expect(page.getByRole('list', { name: 'En revue' })).toContainText(
    'Envoyer le questionnaire',
  )
  await expect(page.getByRole('button', { name: 'Terminé', exact: true })).toHaveAttribute(
    'aria-expanded',
    'false',
  )
  await page
    .getByRole('list', { name: 'En cours' })
    .getByRole('button', { name: /Rédiger le bilan/ })
    .click()
  await expect(page.getByRole('complementary', { name: 'Rédiger le bilan' })).toBeVisible()
  await page.keyboard.press('Escape')
  await page
    .getByRole('group', { name: 'Affichage' })
    .getByRole('button', { name: 'Tableau' })
    .click()

  // The calendar: a task typed on a day falls due there, moves to another one, and is
  // listed in the planning.
  const views = page.getByRole('group', { name: 'Affichage' })
  await views.getByRole('button', { name: 'Calendrier' }).click()
  await expect(page).toHaveURL(/vue=calendrier/)
  const cell = (offset: number) => {
    const date = new Date()
    date.setDate(15 + offset)
    const name = new Intl.DateTimeFormat('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }).format(date)
    return page.getByRole('group', { name, exact: true })
  }
  await cell(0).hover()
  await cell(0)
    .getByRole('button', { name: /^Nouvelle tâche le/ })
    .click()
  await page.getByLabel(/^Titre de la tâche du/).fill('Réserver la salle')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  const dated = cell(0).getByRole('button', { name: /^Réserver la salle/ })
  await expect(dated).toBeVisible()
  // Saved: it has its real id and can be moved.
  await expect(dated).toHaveAttribute('aria-roledescription', 'draggable')
  const held = await dated.boundingBox()
  const target = await cell(1).boundingBox()
  if (!held || !target) throw new Error('calendar not laid out')
  await page.mouse.move(held.x + 20, held.y + held.height / 2)
  await page.mouse.down()
  await page.mouse.move(target.x + target.width / 2, target.y + 50, { steps: 12 })
  await page.mouse.up()
  const movedTask = cell(1).getByRole('button', { name: /^Réserver la salle/ })
  await expect(movedTask).toBeVisible()
  await page.reload()
  await expect(movedTask).toBeVisible()
  // With the keyboard: M picks it up, an arrow moves it a day, M drops it.
  await movedTask.focus()
  await page.keyboard.press('m')
  // Held: the announcement names the day under it.
  const underIt = page.getByRole('status').filter({ hasText: /^\p{L}+ \d+ \p{L}+$/u })
  await expect(underIt).toBeVisible()
  // dnd-kit listens for the arrows one tick after the pick-up: a robot is faster than that.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve)))
  await page.keyboard.press('ArrowLeft')
  // Over the day before, as announced: only then dropped.
  await expect(underIt).toHaveText(
    new RegExp(`^${(await cell(0).getAttribute('aria-label')) ?? ''}$`, 'i'),
  )
  await page.keyboard.press('m')
  await expect(dated).toBeVisible()
  await page.keyboard.press('p')
  await expect(page).toHaveURL(/periode=planning/)
  await expect(page.getByRole('button', { name: /^Réserver la salle/ })).toBeVisible()
  await page.keyboard.press('s')
  await expect(page).toHaveURL(/periode=semaine/)
  await views.getByRole('button', { name: 'Tableau' }).click()
  // Removed: the rest of the story counts the other two. The reload drops the undo toast.
  await page.getByRole('button', { name: /Réserver la salle/ }).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Supprimer la tâche' }).click()
  await expect(page.getByText('Tâche supprimée')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: /Réserver la salle/ })).toHaveCount(0)

  // A right click on a card: open it in the large window, give it to someone…
  const questionnaire = review.getByRole('button', { name: /Envoyer le questionnaire/ })
  await questionnaire.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Ouvrir en grand' }).click()
  await expect(page.getByRole('dialog', { name: 'Envoyer le questionnaire' })).toBeVisible()
  await page.keyboard.press('Escape')
  await questionnaire.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Responsable' }).click()
  await page.getByRole('menuitemradio', { name: guest.name }).click()
  await expect(questionnaire).toContainText('ML')
  // …or delete it at once, back with Ctrl Z.
  await questionnaire.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Supprimer la tâche' }).click()
  await expect(review).not.toContainText('Envoyer le questionnaire')
  await expect(page.getByText('Tâche supprimée')).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect(review).toContainText('Envoyer le questionnaire')
  await expect(parts.getByRole('link', { name: 'Tâches, 2 à terminer' })).toBeVisible()
  // The window never scrolls as a whole: the menu and the board scroll inside it.
  // (A string: the tests are typed without the DOM.)
  expect(
    await page.evaluate<number>('document.documentElement.scrollHeight - window.innerHeight'),
  ).toBeLessThanOrEqual(0)
  await parts.getByRole('link', { name: 'Vue d’ensemble' }).click()
  // The project page lists the open tasks of the phase.
  const phaseTasks = page.getByRole('region', { name: 'Tâches de l’étape' })
  await expect(phaseTasks).toContainText('2 ouvertes · 0 terminée')
  await expect(phaseTasks.getByRole('listitem')).toHaveText([
    /Rédiger le bilan.*En cours/,
    /Envoyer le questionnaire.*En revue/,
  ])
  expect(
    await page.evaluate<number>('document.documentElement.scrollHeight - window.innerHeight'),
  ).toBeLessThanOrEqual(0)

  // Mine, across projects: from the menu, and finished in one click (undone with Ctrl Z).
  const mainMenu = page.getByRole('navigation', { name: 'Navigation principale' })
  await mainMenu.getByRole('link', { name: 'Mes tâches, 1' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Mes tâches' })).toBeVisible()
  const mineList = page.getByRole('list', { name: 'Sans échéance' })
  await expect(mineList.getByRole('listitem')).toHaveText([
    /Rédiger le bilan.*Refonte du site web · RSW-1/,
  ])
  // It waits on another task, and is put off from the list.
  await expect(mineList.getByRole('listitem')).toContainText('Attend RSW-2')
  // Closed with a click, the date keeps no focus ring behind it.
  const dueButton = mineList.getByRole('button', { name: /^Échéance de Rédiger le bilan/ })
  const ring = page.locator('[aria-label^="Échéance de"]:focus-visible')
  await dueButton.click()
  await dueButton.click()
  await expect(ring).toHaveCount(0)
  await dueButton.click()
  await page.mouse.click(5, 400)
  await expect(ring).toHaveCount(0)
  await dueButton.click()
  await page.getByRole('button', { name: 'Aujourd’hui' }).click()
  await expect(page.getByRole('list', { name: 'Aujourd’hui' })).toContainText('Rédiger le bilan')
  await page.keyboard.press('Control+z')
  await expect(mineList.getByRole('listitem')).toHaveCount(1)
  // Opened in place: the panel beside the list, the large window with Space.
  await mineList.getByRole('link', { name: 'Rédiger le bilan' }).click()
  await expect(page).toHaveURL(/mes-taches\?.*tache=RSW-1/)
  const beside = page.getByRole('complementary').filter({ hasText: 'RSW-1' })
  await expect(beside).toBeVisible()
  await beside.getByRole('button', { name: 'Agrandir (Espace)' }).click()
  await expect(page.getByRole('dialog', { name: 'Rédiger le bilan' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/mes-taches$/)
  await mineList.getByRole('button', { name: 'Terminer Rédiger le bilan' }).click()
  await expect(page.getByText('Aucune tâche ouverte à votre nom')).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect(mineList.getByRole('listitem')).toHaveCount(1)

  // The home page puts the most urgent one forward.
  await mainMenu.getByRole('link', { name: 'Ce qui m’attend' }).click()
  const focus = page.getByRole('region', { name: 'À faire maintenant' })
  await expect(focus).toContainText('Rédiger le bilan')
  // Claire manages the project: the team's state comes with her own tasks.
  await expect(page.getByRole('list', { name: 'Charge de l’équipe' })).toBeVisible()
  await page.getByRole('link', { name: '1 ouverte', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Mes tâches' })).toBeVisible()

  // Ctrl K finds one of my tasks from anywhere, and every task of the project on screen.
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Rechercher une page ou une action…').fill('bilan')
  await page.getByRole('option', { name: /RSW-1.*Rédiger le bilan/ }).click()
  await expect(page).toHaveURL(/taches\?tache=RSW-1/)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Rechercher une page ou une action…').fill('questionnaire')
  await page.getByRole('option', { name: /RSW-2.*Envoyer le questionnaire/ }).click()
  await expect(page.getByRole('complementary', { name: 'Envoyer le questionnaire' })).toBeVisible()

  // A right click on the project in the menu offers the same actions.
  await page
    .getByRole('navigation', { name: 'Navigation principale' })
    .getByRole('link', { name: 'Refonte du site web' })
    .click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Modifier les phases' }).click()
  await expect(page.getByRole('dialog', { name: 'Phases', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Phases', exact: true })).toBeHidden()

  // An admin can ask the direction to approve each launch (off by default).
  await page.goto('/parametres/validations')
  const launchApproval = page.getByRole('switch', {
    name: 'Faire approuver le lancement des projets par la direction',
  })
  await expect(launchApproval).not.toBeChecked()
  // Saved before the reload (the switch shows the change at once).
  await Promise.all([
    page.waitForResponse(
      (r) => r.url().endsWith('/api/organization/validations') && r.request().method() === 'PATCH',
    ),
    launchApproval.click(),
  ])
  await expect(launchApproval).toBeChecked()
  await page.reload()
  await expect(launchApproval).toBeChecked()
  await launchApproval.click()
  await expect(launchApproval).not.toBeChecked()

  // Ctrl K reaches the project from anywhere.
  await page.goto('/')
  await expectHome(page, 'Claire')
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Rechercher une page ou une action…').fill('Refonte du site')
  // The project, not one of its tasks (they match its name too).
  await page.getByRole('option', { name: /^Refonte du site web/ }).click()
  await expect(page).toHaveURL(projectUrl)

  // To the trash: gone at once, back with Ctrl Z…
  const menu = page.getByRole('navigation', { name: 'Navigation principale' })
  const menuLink = menu.getByRole('link', { name: 'Refonte du site web' })
  await page.getByRole('button', { name: 'Plus d’actions' }).click()
  await page.getByRole('menuitem', { name: 'Mettre à la corbeille' }).click()
  // Confirmed first.
  await page.getByRole('alertdialog').getByRole('button', { name: 'Mettre à la corbeille' }).click()
  await expectHome(page, 'Claire')
  await expect(menuLink).toBeHidden()
  await expect(page.getByText('Projet mis à la corbeille')).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect(page.getByText('« Refonte du site web » est de retour.')).toBeVisible()
  await expect(menuLink).toBeVisible()

  // …or from the trash page, until it is deleted for good.
  await menuLink.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Mettre à la corbeille' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Mettre à la corbeille' }).click()
  await expect(menuLink).toBeHidden()
  await menu.getByRole('link', { name: 'Corbeille' }).click()
  const trashed = page.getByRole('grid', { name: 'Éléments supprimés' })
  await expect(trashed).toContainText('Refonte du site web')
  await expect(trashed).toContainText(`Supprimé par ${admin.name} (vous)`)
  await trashed.getByRole('button', { name: 'Plus d’actions pour Refonte du site web' }).click()
  await page.getByRole('menuitem', { name: 'Restaurer' }).click()
  await expect(page.getByText('La corbeille est vide')).toBeVisible()
  await expect(menuLink).toBeVisible()

  // A creation is undone from its toast, with Ctrl Z.
  await page.getByRole('button', { name: 'Nouveau projet' }).click()
  await choose(page, /Page vierge/)
  await page.getByRole('dialog').getByRole('button', { name: 'Continuer' }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await page.getByLabel('Nom du projet').fill('Essai à jeter')
  await page.getByRole('button', { name: 'Continuer' }).click()
  await expect(page.getByLabel('Nom de la phase 1')).toBeHidden()
  await page.getByRole('button', { name: 'Continuer' }).click()
  await page.getByRole('button', { name: 'Créer le projet' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Essai à jeter' })).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect(page.getByText('« Essai à jeter » n’a pas été créé.')).toBeVisible()
  await expectHome(page, 'Claire')
  await expect(
    page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', {
      name: 'Essai à jeter',
    }),
  ).toBeHidden()
  await signOut(page)
})

test('members: a role changes, and someone leaves after handing over their project', async ({
  page,
  browser,
}) => {
  // Inès, invited earlier, joins and creates a project: she is its only manager.
  const context = await browser.newContext()
  const inesPage = await context.newPage()
  await inesPage.goto((await latestEmail(ines.email)).link)
  await inesPage.getByLabel('Votre nom').fill(ines.name)
  await inesPage.getByLabel('Mot de passe', { exact: true }).fill(ines.password)
  await inesPage.getByRole('button', { name: 'Créer mon compte' }).click()
  await expectHome(inesPage, 'Inès')
  const created = await inesPage.request.post('/api/projects', {
    headers: { Origin: APP_URL },
    data: { name: 'Salon Batimat', phases: [{ name: 'Cadrage' }] },
  })
  expect(created.ok()).toBe(true)

  await page.goto('/connexion')
  await signIn(page, admin.email, newPassword)
  await expectHome(page, 'Claire')
  await page.goto('/parametres/membres')
  const members = page.getByRole('region', { name: /^Membres/ })
  await expect(members).toContainText(ines.name)
  await expect(page.getByRole('region', { name: /^Invitations en attente/ })).toBeHidden()

  // One's own role is left to another admin.
  await expect(page.getByRole('combobox', { name: `Rôle de ${admin.name}` })).toBeDisabled()
  await page.getByRole('combobox', { name: `Rôle de ${ines.name}` }).click()
  await page.getByRole('option', { name: /^Direction/ }).click()
  await page.reload()
  await expect(page.getByRole('combobox', { name: `Rôle de ${ines.name}` })).toHaveText(/Direction/)

  // Removing her asks who takes her project over first.
  await page.getByRole('button', { name: `Plus d’actions pour ${ines.name}` }).click()
  await page.getByRole('menuitem', { name: 'Retirer de l’organisation…' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Salon Batimat')
  const remove = dialog.getByRole('button', { name: 'Retirer de l’organisation' })
  await expect(remove).toBeDisabled()
  await dialog.getByRole('combobox', { name: 'Nouveau chef de projet de Salon Batimat' }).click()
  await page.getByRole('option', { name: new RegExp(admin.name) }).click()
  await remove.click()
  await expect(dialog).toBeHidden()
  await expect(members).not.toContainText(ines.name)
  await page.reload()
  await expect(members).not.toContainText(ines.name)

  // Her session is over; the project is Claire's now.
  await inesPage.reload()
  await expect(inesPage).toHaveURL(/\/connexion/)
  await context.close()
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Rechercher une page ou une action…').fill('Salon Batimat')
  await page
    .getByRole('option', { name: /Salon Batimat/ })
    .first()
    .click()
  await expect(page.getByRole('heading', { name: 'Salon Batimat' })).toBeVisible()
  await signOut(page)
})

test('files: folders, uploads, versions and the trash', async ({ page }) => {
  await page.goto('/connexion')
  await signIn(page, admin.email, newPassword)
  await expectHome(page, 'Claire')
  await page.getByRole('link', { name: 'Refonte du site web' }).first().click()
  await page.getByRole('link', { name: 'Fichiers', exact: true }).click()

  // The default folders are there; Livrables opens, empty, inviting a drop.
  const list = page.getByRole('list', { name: 'Fichiers du projet' })
  await expect(list.getByRole('button', { name: /^Livrables/ })).toBeVisible()
  await list.getByRole('button', { name: /^Livrables/ }).click()
  await expect(page.getByText('Livrables est vide')).toBeVisible()

  // Uploaded files take their place; the same name again is a new version.
  const picker = page.locator('input[type=file][multiple]')
  await picker.setInputFiles([
    { name: 'brief.txt', mimeType: 'text/plain', buffer: Buffer.from('Le brief') },
    {
      name: 'maquette.png',
      mimeType: 'image/png',
      // A real 1×1 PNG: only true images show in the page.
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        'base64',
      ),
    },
  ])
  const folder = page.getByRole('list', { name: 'Contenu de Livrables' })
  await expect(folder.getByRole('button', { name: /^brief\.txt/ })).toBeVisible()
  await expect(folder.getByRole('button', { name: /^maquette\.png/ })).toBeVisible()
  await expect(page.getByText('2 fichiers déposés')).toBeVisible()

  // Under the pointer the whole line lights up, its box and its menu included.
  const line = folder.getByRole('listitem').filter({ hasText: 'brief.txt' })
  await line.hover()
  await expect(line).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')

  // A program is refused before it is sent: a dialog says which file and why.
  await picker.setInputFiles([
    { name: 'setup.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') },
    { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('notes') },
  ])
  const refused = page.getByRole('alertdialog', { name: '« setup.exe » n’a pas été déposé' })
  await expect(refused).toContainText('1 autre fichier a bien été déposé')
  await expect(refused).toContainText('Programme ou script')
  await refused.getByRole('button', { name: 'Compris' }).click()
  await expect(folder.getByRole('button', { name: /^notes\.txt/ })).toBeVisible()
  await expect(folder.getByRole('button', { name: /^setup\.exe/ })).toBeHidden()
  await picker.setInputFiles({
    name: 'brief.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Le brief, v2'),
  })
  await expect(page.getByText('Version 2 de brief.txt')).toBeVisible()
  await expect(folder.getByRole('button', { name: /^brief\.txt/ })).toContainText('v2')

  // Opening a file shows it with its versions; an old one comes back as a new version.
  await folder.getByRole('button', { name: /^brief\.txt/ }).click()
  const preview = page.getByRole('dialog', { name: 'brief.txt' })
  await expect(preview).toContainText('Pas d’aperçu pour ce type de fichier')
  const versions = preview.getByRole('complementary', { name: 'Versions' })
  await expect(versions.getByRole('listitem')).toHaveCount(2)
  await versions.getByRole('button', { name: 'Restaurer la version 1' }).click()
  await expect(versions.getByRole('listitem')).toHaveCount(3)
  await expect(versions.getByRole('listitem').first()).toContainText('Version 3')
  await expect(versions.getByRole('listitem').first()).toContainText('Actuelle')
  // "Nouvelle version": any file from the computer, whatever its name, becomes the next one.
  const chooser = page.waitForEvent('filechooser')
  await preview.getByRole('button', { name: /^Nouvelle version/ }).click()
  await (
    await chooser
  ).setFiles({
    name: 'brief corrigé (final).txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Le brief corrigé'),
  })
  await expect(page.getByText('Version 4 de brief.txt')).toBeVisible()
  await expect(versions.getByRole('listitem')).toHaveCount(4)
  // → goes to the next file of the folder: the image shows in the page.
  await page.keyboard.press('ArrowRight')
  const image = page.getByRole('dialog', { name: 'maquette.png' })
  await expect(image.getByRole('img', { name: 'Aperçu de maquette.png' })).toBeVisible()
  // Back and forth, as many times as wanted: the arrows keep working.
  for (const name of ['brief.txt', 'maquette.png', 'brief.txt', 'maquette.png']) {
    await page.keyboard.press(name === 'brief.txt' ? 'ArrowLeft' : 'ArrowRight')
    await expect(page.getByRole('dialog', { name })).toBeVisible()
  }
  await page.keyboard.press('Escape')
  await expect(image).toBeHidden()
  await expect(folder.getByRole('button', { name: /^brief\.txt/ })).toContainText('v4')

  // N: a new folder; F2 renames; "Déplacer vers…" moves a file into it.
  await page.keyboard.press('n')
  await page.getByLabel('Nom du dossier').fill('Écrans')
  await page.keyboard.press('Enter')
  await expect(folder.getByRole('button', { name: /^Écrans/ })).toBeVisible()
  await folder.getByRole('button', { name: /^maquette\.png/ }).focus()
  await page.keyboard.press('F2')
  await page.getByLabel('Nouveau nom').fill('accueil.png')
  await page.keyboard.press('Enter')
  await expect(folder.getByRole('button', { name: /^accueil\.png/ })).toBeVisible()
  await page.getByRole('button', { name: 'Actions sur accueil.png' }).click()
  await page.getByRole('menuitem', { name: 'Déplacer vers…' }).click()
  const dialog = page.getByRole('dialog', { name: /Déplacer/ })
  await dialog.getByRole('radio', { name: 'Écrans' }).click()
  await dialog.getByRole('button', { name: 'Déplacer ici' }).click()
  await expect(folder.getByRole('button', { name: /^accueil\.png/ })).toBeHidden()
  await page.reload()
  await expect(folder.getByRole('button', { name: /^Écrans.*1 élément/ })).toBeVisible()

  // Suppr puts a file in the trash; Ctrl Z brings it back; the trash lists what is left there.
  await folder.getByRole('button', { name: /^brief\.txt/ }).focus()
  await page.keyboard.press('Delete')
  await expect(page.getByText('Fichier mis à la corbeille')).toBeVisible()
  await expect(folder.getByRole('button', { name: /^brief\.txt/ })).toBeHidden()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(folder.getByRole('button', { name: /^brief\.txt/ })).toBeVisible()

  // Several at once: Maj + clic takes the range, one toast undoes them all.
  await folder.getByRole('checkbox', { name: 'Sélectionner Écrans' }).click()
  await folder
    .getByRole('checkbox', { name: 'Sélectionner brief.txt' })
    .click({ modifiers: ['Shift'] })
  const bar = page.getByRole('toolbar', { name: 'Actions sur la sélection' })
  await expect(bar).toContainText('2 sélectionnés')
  // Only files download: one here.
  await expect(bar.getByRole('button', { name: /^Télécharger/ })).toBeEnabled()
  await bar.getByRole('button', { name: /^Mettre à la corbeille/ }).click()
  await expect(page.getByText('2 éléments mis à la corbeille')).toBeVisible()
  await expect(folder.getByRole('button', { name: /^brief\.txt/ })).toBeHidden()
  await page.keyboard.press('ControlOrMeta+z')
  await expect(folder.getByRole('button', { name: /^brief\.txt/ })).toBeVisible()
  await expect(folder.getByRole('button', { name: /^Écrans/ })).toBeVisible()

  // The project's Corbeille opens the shared trash on its files; Suppr deletes for good, after asking.
  await folder.getByRole('button', { name: /^brief\.txt/ }).focus()
  await page.keyboard.press('Delete')
  await expect(folder.getByRole('button', { name: /^brief\.txt/ })).toBeHidden()
  await page
    .locator('main[aria-labelledby="files-title"]')
    .getByRole('button', { name: 'Corbeille' })
    .click()
  await expect(page).toHaveURL(/\/projets\/corbeille\?.*type=fichiers/)
  const trash = page.getByRole('grid', { name: 'Éléments supprimés' })
  await expect(trash).toContainText('brief.txt')
  await trash.getByRole('checkbox', { name: 'Sélectionner brief.txt' }).click()
  await page.keyboard.press('Delete')
  const confirm = page.getByRole('alertdialog')
  await expect(confirm).toContainText('Supprimer définitivement « brief.txt » ?')
  await confirm.getByRole('button', { name: 'Supprimer définitivement' }).click()
  await expect(page.getByText('« brief.txt » est supprimé définitivement.')).toBeVisible()
  await expect(page.getByText('Rien ne correspond')).toBeVisible()
  await page.reload()
  await expect(page.getByText('Rien ne correspond')).toBeVisible()

  // A task keeps its files: one dropped in it (under Tâches), one linked from the project.
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Rechercher une page ou une action…').fill('bilan')
  await page.getByRole('option', { name: /RSW-1.*Rédiger le bilan/ }).click()
  const task = page.getByRole('complementary', { name: 'Rédiger le bilan' })
  await task.locator('input[type=file]').setInputFiles({
    name: 'bilan-v1.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('bilan'),
  })
  const taskFiles = task.getByRole('list', { name: 'Fichiers de la tâche' })
  await expect(taskFiles).toContainText('bilan-v1.txt')
  await task.getByRole('button', { name: 'Lier un fichier du projet' }).click()
  const linking = page.getByRole('dialog', { name: 'Lier un fichier du projet' })
  await linking.getByPlaceholder('Chercher dans les fichiers du projet').fill('notes')
  await linking.getByRole('option', { name: /notes\.txt/ }).click()
  await expect(taskFiles).toContainText('notes.txt')
  // A click opens it in its folder, in the preview.
  await taskFiles.getByRole('link', { name: /bilan-v1\.txt/ }).click()
  await expect(page.getByRole('dialog', { name: 'bilan-v1.txt' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('navigation', { name: 'Dossier ouvert' })).toContainText('Tâches')
  await signOut(page)
})

test('documents: the cahier des charges is written live, saved as you type, and follows a colleague', async ({
  page,
  browser,
}) => {
  await page.goto('/connexion')
  await signIn(page, admin.email, newPassword)
  await expectHome(page, 'Claire')
  await page.getByRole('link', { name: 'Refonte du site web' }).first().click()
  await page.getByRole('link', { name: 'Cahier des charges', exact: true }).click()

  // Not written yet: one way in, in the middle of the page.
  await expect(page.getByText('Aucun cahier des charges')).toBeVisible()
  await page.getByRole('button', { name: 'Rédiger le cahier des charges' }).click()
  const editor = page.getByTestId('document-editor').locator('.bn-editor')
  // The text sits on the page: a BlockNote update that renames its variables would box it.
  await expect(editor).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)')
  await expect(editor.getByText('Périmètre', { exact: true })).toBeVisible()

  // Typing under « Contexte » saves by itself.
  await editor.getByText('Contexte', { exact: true }).click()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.type('Le site actuel est trop lent.')
  await expect(appStatus(page)).toHaveText('Enregistré')
  await page.reload()
  await expect(editor.getByText('Le site actuel est trop lent.')).toBeVisible()

  // A document received (a call for tenders) is added beside the text, and removed.
  const references = page.getByRole('region', { name: 'Documents de référence' })
  await references.locator('input[type="file"]').setInputFiles({
    name: 'appel-offres.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Appel d’offres : refonte du site'),
  })
  const list = references.getByRole('list', { name: 'Documents de référence' })
  await expect(list.getByText('appel-offres.txt')).toBeVisible()
  await page.reload()
  await expect(list.getByText('appel-offres.txt')).toBeVisible()
  await references.getByRole('button', { name: /Retirer appel-offres\.txt/ }).click()
  await expect(list).toHaveCount(0)

  // No one else validates on this project: the manager freezes version 1, read again as it was.
  await expect(page.getByRole('button', { name: /v1 · brouillon/ })).toBeVisible()
  await page.getByRole('button', { name: 'Valider le cahier des charges' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Valider', exact: true }).click()
  await expect(page.getByRole('button', { name: /v1 · validée/ })).toBeVisible()
  await page.getByRole('button', { name: /v1 · validée/ }).click()
  await page.getByRole('menuitem', { name: /^v1/ }).click()
  await expect(page.getByRole('region', { name: 'Version consultée' })).toContainText(
    'Validée par Claire Dupont',
  )
  await expect(editor).toHaveAttribute('contenteditable', 'false')
  await expect(editor.getByText('Le site actuel est trop lent.')).toBeVisible()
  await page.getByRole('link', { name: 'Revenir au texte en cours' }).click()
  await expect(editor).toHaveAttribute('contenteditable', 'true')

  // Markdown copied from a code editor becomes headings, lists and emphasis, not a code block.
  await editor.getByText('Périmètre', { exact: true }).click()
  await page.keyboard.press('ArrowDown')
  await page
    .getByTestId('document-editor')
    .locator('[contenteditable="true"]')
    .evaluate((element) => {
      const data = new DataTransfer()
      data.setData(
        'text/plain',
        '# Annexe\n\nUn **point** important.\n\n- premier\n- second\n\n| Famille | Manque |\n| --- | --- |\n| Notion | Pas de validation |',
      )
      data.setData('vscode-editor-data', JSON.stringify({ version: 1, mode: 'markdown' }))
      element.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      )
    })
  await expect(editor.getByRole('heading', { name: 'Annexe' })).toBeVisible()
  await expect(editor.locator('strong', { hasText: 'point' })).toBeVisible()
  await expect(editor.getByText('second')).toBeVisible()
  await expect(editor.locator('[data-content-type="codeBlock"]')).toHaveCount(0)
  await expect(editor.getByRole('cell', { name: 'Pas de validation' })).toBeVisible()
  await expect(appStatus(page)).toHaveText('Enregistré')

  // The text now read against version 1: what the paste added is marked, the list leads to it.
  const since = page.getByRole('link', { name: /modifications? depuis la v1/ })
  await expect(since).toBeVisible()
  await page.getByRole('button', { name: 'Comparer avec une version' }).click()
  await page.getByRole('menuitem', { name: /^v1/ }).click()
  const comparison = page.getByRole('region', { name: 'Comparaison' })
  await expect(comparison).toContainText(/\d+ modifications?/)
  await expect(page.locator('ins', { hasText: 'Annexe' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Annexe' })).toBeVisible()
  await expect(
    page
      .getByRole('navigation', { name: 'Modifications' })
      .getByRole('button', { name: /^Ajout : Annexe/ }),
  ).toBeVisible()
  await expect(page.getByTestId('document-editor')).toHaveCount(0)
  // C goes back to the text, and the line under the title leads into the comparison again.
  await page.keyboard.press('c')
  await expect(editor).toHaveAttribute('contenteditable', 'true')
  await since.click()
  await expect(comparison).toBeVisible()
  await comparison.getByRole('button', { name: /Revenir à l’édition/ }).click()
  await expect(editor).toHaveAttribute('contenteditable', 'true')

  // A comment on a passage: lit up in the text, written in the column, answered, resolved.
  await editor.getByText('Le site actuel est trop lent.').dblclick()
  await page.getByRole('button', { name: 'Commenter', exact: true }).click()
  const box = page.getByRole('combobox', { name: 'Votre commentaire' })
  await box.fill('Précisez : combien de secondes ?')
  await box.press('Control+Enter')
  const thread = page.locator('[data-thread-card]')
  await expect(thread.getByText('Précisez : combien de secondes ?')).toBeVisible()
  await expect(editor.locator('.comment-mark').first()).toBeVisible()
  await thread.getByRole('button', { name: 'Répondre…' }).click()
  const reply = page.getByRole('combobox', { name: 'Votre réponse' })
  await reply.fill('Moins de deux secondes, voir avec @Cl')
  await reply.fill('')
  // `@` offers the team, in the column itself (not a list cut by it).
  await reply.pressSequentially('Voir @')
  await expect(page.getByRole('option', { name: /Claire Dupont/ })).toBeInViewport()
  await reply.fill('Moins de deux secondes.')
  await reply.press('Control+Enter')
  await expect(thread.getByText('Moins de deux secondes.')).toBeVisible()
  // It is kept: another load of the page finds it where it was.
  await page.reload()
  // The column opens on the Plan; the highlighted passage brings its discussion forward.
  await expect(page.getByRole('tab', { name: /^Plan/ })).toHaveAttribute('aria-selected', 'true')
  // With room for three columns, the title of the Plan folds its list up, and back.
  await page.setViewportSize({ width: 1700, height: 900 })
  const planTitle = page.getByRole('button', { name: 'Plan', exact: true })
  const planList = page.getByRole('navigation', { name: 'Plan du document' })
  await expect(planList).toBeVisible()
  await planTitle.click()
  await expect(planTitle).toHaveAttribute('aria-expanded', 'false')
  await expect(planList).toBeHidden()
  await page.reload()
  // The choice is kept (wait for the page, then for the folded title).
  await expect(planTitle).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('p')
  await expect(planTitle).toHaveAttribute('aria-expanded', 'true')
  await expect(planList).toBeVisible()
  await page.setViewportSize({ width: 1280, height: 720 })
  // P switches between the Plan and the comments, when there is no room for both.
  await expect(page.getByRole('tab', { name: /^Plan/ })).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('p')
  await expect(page.getByRole('tab', { name: /^Plan/ })).toHaveAttribute('aria-selected', 'false')
  await page.keyboard.press('p')
  await expect(page.getByRole('tab', { name: /^Plan/ })).toHaveAttribute('aria-selected', 'true')
  await editor.locator('.comment-mark').first().click()
  await expect(thread.getByText('Moins de deux secondes.')).toBeVisible()
  await expect(editor.locator('.comment-mark').first()).toBeVisible()
  await thread.getByRole('button', { name: 'Résoudre la discussion' }).click()
  await expect(page.getByRole('button', { name: /Résolus · 1/ })).toBeVisible()
  await expect(editor.locator('.comment-mark')).toHaveCount(0)
  // Ctrl K opens a box for the whole document.
  await page.keyboard.press('Control+k')
  await page.getByRole('option', { name: 'Commenter le cahier des charges', exact: true }).click()
  await expect(page.getByRole('combobox', { name: 'Votre commentaire' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('combobox', { name: 'Votre commentaire' })).toHaveCount(0)

  // A colleague (here, the same person in another window) writes: this page follows, untouched.
  const other = await browser.newContext()
  const second = await other.newPage()
  await second.goto('/connexion')
  await signIn(second, admin.email, newPassword)
  await expectHome(second, 'Claire')
  await second.goto(page.url())
  const secondEditor = second.getByTestId('document-editor').locator('.bn-editor')
  await secondEditor.getByText('Objectifs', { exact: true }).click()
  await second.keyboard.press('ArrowDown')
  await second.keyboard.type('Charger en moins de deux secondes.')
  await expect(appStatus(second)).toHaveText('Enregistré')
  await expect(editor.getByText('Charger en moins de deux secondes.')).toBeVisible()
  // The bar says who else has it open (here, the same person in the other window).
  await expect(page.getByText('modifie aussi')).toBeVisible()
  await other.close()
  await expect(page.getByText('modifie aussi')).toBeHidden()

  // A change the server cannot keep (here, far too much text) is not silently lost: the
  // page says so, goes back to the last good save, and saving works again.
  const projectId = /\/projets\/([^/]+)/.exec(page.url())![1]!
  await expect
    .poll(async () => (await page.request.get(`/api/projects/${projectId}/spec`)).text(), {
      timeout: 10_000,
    })
    .toContain('Charger en moins de deux secondes.')
  await page
    .getByTestId('document-editor')
    .locator('[contenteditable="true"]')
    .evaluate((element) => {
      const data = new DataTransfer()
      data.setData('text/plain', 'trop '.repeat(200_000))
      element.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      )
    })
  await expect(page.getByText('n’ont pas pu être enregistrées')).toBeVisible({ timeout: 20_000 })
  await expect(editor.getByText('Le site actuel est trop lent.')).toBeVisible()
  await expect(editor.getByText(/trop trop trop/)).toHaveCount(0)
  await editor.getByText('Livrables', { exact: true }).click()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.type('Une maquette.')
  await expect(appStatus(page)).toHaveText('Enregistré')
  await page.reload()
  await expect(editor.getByText('Une maquette.')).toBeVisible()

  await signOut(page)
})

test('meetings: planned, held, with a decision and an action that becomes a task', async ({
  page,
}) => {
  // The browser keeps the server's hour, or a meeting started now could read as hours old.
  // No later than 22:59: after 11 pm, a new meeting would default to tomorrow.
  await page.clock.setFixedTime(Math.min(Date.now(), new Date().setHours(22, 59, 0, 0)))
  await page.goto('/connexion')
  await signIn(page, admin.email, newPassword)
  await expectHome(page, 'Claire')
  await page.getByRole('link', { name: 'Refonte du site web' }).first().click()
  await page.getByRole('link', { name: 'Comptes rendus', exact: true }).click()

  // None yet: planning one opens it.
  await expect(page.getByText('Aucune réunion', { exact: true })).toBeVisible()
  const plan = page.getByRole('button', { name: /^Nouvelle réunion/ })
  // One way to plan a meeting on the screen, never several.
  await expect(plan).toHaveCount(1)
  await plan.click()
  await page.getByRole('dialog').getByLabel('Titre').fill('Point hebdo')
  // The end follows the start by half an hour.
  const start = page.getByRole('dialog').getByLabel('Début')
  const end = page.getByRole('dialog').getByLabel('Fin')
  await start.click()
  await page.getByRole('option', { name: '08:00', exact: true }).click()
  await expect(end).toContainText('08:30')
  // Midnight today: already begun whenever the test runs.
  await start.click()
  await page.getByRole('option', { name: '00:00', exact: true }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Planifier/ })
    .click()
  await expect(page.getByLabel('Titre de la réunion')).toHaveValue('Point hebdo')
  await expect(plan).toHaveCount(1)

  // The agenda, the notes (saved live) and the meeting under way.
  await page.getByRole('button', { name: 'Ajouter un point' }).click()
  await page.getByLabel('Ajouter un point').fill('Recette du 8 décembre')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Recette du 8 décembre')).toBeVisible()
  const editor = page.getByTestId('document-editor').locator('.bn-editor')
  await editor.click()
  await page.keyboard.type('Le client veut tester les casques.')
  // « Enregistré » waits two seconds after the last keystroke, not to flicker while typing.
  await page.waitForTimeout(1000)
  await expect(appStatus(page)).toHaveText('Enregistrement…')
  await expect(appStatus(page)).toHaveText('Enregistré')

  // Left alone, an open meeting stops rendering: an effect that feeds itself would not.
  await page.addInitScript(countCommits)
  await page.reload()
  await expect(editor).toContainText('Le client veut tester les casques.')
  await expect
    .poll(async () => {
      const before = await page.evaluate(() => window.reactCommits)
      await page.waitForTimeout(500)
      return (await page.evaluate(() => window.reactCommits)) - before
    })
    .toBeLessThan(5)

  // Written in the notes only: D and A, outside the notes, open a new line of that kind at the
  // end. There is no summary while the meeting is under way.
  await page.getByRole('heading', { name: 'Ordre du jour' }).click()
  await page.keyboard.press('a')
  await page.keyboard.type('Réserver dix casques')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('region', { name: 'Actions' })).toHaveCount(0)
  await expect(appStatus(page)).toHaveText('Enregistré')
  await page.reload()
  await expect(editor.getByText('Réserver dix casques')).toBeVisible()
  await page.getByRole('heading', { name: 'Ordre du jour' }).click()
  await page.keyboard.press('d')
  await page.keyboard.type('La recette est maintenue')
  await page.getByRole('heading', { name: 'Ordre du jour' }).click()
  await page.keyboard.press('a')
  await page.keyboard.type('Préparer le procès-verbal')
  await expect(appStatus(page)).toHaveText('Enregistré')
  await page.getByRole('button', { name: 'Démarrer la réunion' }).click()
  await expect(page.getByText(/^En cours/).first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Démarrer la réunion' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Terminer et envoyer' }).click()
  // The review: what the notes hold, with who and what task, set here.
  const review = page.getByRole('dialog')
  await expect(review.getByText('La recette est maintenue')).toBeVisible()
  await review.getByRole('button', { name: 'Responsable : aucun' }).first().click()
  await page.getByRole('menuitem', { name: 'Claire Dupont' }).click()
  await review.getByRole('button', { name: 'Créer les tâches' }).click()
  await expect(review.getByText(/^RSW-\d+$/)).toHaveCount(0)
  await page.getByRole('button', { name: /^Terminer et envoyer à/ }).click()
  await expect(page.getByText('Terminée')).toBeVisible()
  // The summary is there once it is over, each decision leading back to its line.
  await expect(
    page.getByRole('region', { name: 'Décisions' }).getByText('La recette est maintenue'),
  ).toBeVisible()
  await expect(page.getByRole('link', { name: /^RSW-\d+$/ })).toHaveCount(2)
  await expect(page.getByText(/^Compte rendu envoyé le/)).toBeVisible()

  // The next one, a week later: the people, the point left untreated and the action left undone.
  await page.getByRole('button', { name: 'Préparer la réunion suivante' }).click()
  await page.getByRole('menuitem', { name: /Chaque semaine/ }).click()
  await expect(page.getByText('Chaque semaine')).toBeVisible()
  await expect(page.getByText('Reportées des réunions précédentes')).toBeVisible()
  await expect(page.getByText('Préparer le procès-verbal')).toBeVisible()
  await expect(page.getByText('Recette du 8 décembre')).toBeVisible()
  await expect(page.getByText('La recette est maintenue')).toHaveCount(0)
  // And back to the first, which now leads to it.
  await page.getByRole('button', { name: /\d décisions?/ }).click()
  await expect(page.getByRole('button', { name: 'Réunion suivante' })).toBeVisible()

  // The decisions of the project, found again from their words, each leading to its meeting.
  await page.getByRole('link', { name: /Décisions du projet/ }).click()
  await expect(page.getByRole('heading', { name: 'Décisions', level: 1 })).toBeVisible()
  await expect(page.getByText('La recette est maintenue')).toBeVisible()
  const search = page.getByLabel('Rechercher une décision')
  await search.fill('RECETTE')
  await expect(page.getByText('La recette est maintenue')).toBeVisible()
  await search.fill('zzz')
  await expect(page.getByText('Aucune décision ne correspond.')).toBeVisible()
  await search.fill('')
  // Filtered by who proposed it, or by meeting.
  await page.getByRole('button', { name: 'Proposée par' }).click()
  await page.getByRole('menuitemradio', { name: 'Claire Dupont' }).click()
  await expect(page.getByText('La recette est maintenue')).toBeVisible()
  await expect(appStatus(page)).toHaveText('1 sur 1')
  await expect(page.getByRole('menuitemradio', { name: 'Claire Dupont' })).toBeHidden()
  await page.getByRole('button', { name: /Proposée par/ }).click()
  await page.getByRole('menuitemradio', { name: 'Tous' }).click()
  await page.getByRole('link', { name: 'Point hebdo', exact: true }).click()
  await expect(page.getByLabel('Titre de la réunion')).toHaveValue('Point hebdo')
  await expect(page.getByRole('button', { name: 'Réunion suivante' })).toBeVisible()

  await page.reload()
  await expect(page.getByRole('button', { name: 'La recette est maintenue' })).toBeVisible()
  await expect(editor.getByText('Le client veut tester les casques.')).toBeVisible()
  // Deleted without a question, undone from the toast; then from the common trash.
  const remove = async () => {
    await page.getByRole('button', { name: 'Plus d’actions' }).click()
    await page.getByRole('menuitem', { name: 'Supprimer la réunion' }).click()
    await expect(page.getByText('Réunion supprimée').last()).toBeVisible()
  }
  await remove()
  await page.getByRole('button', { name: /^Annuler/ }).click()
  // Back, and open again (the other meeting of the series has the same title).
  await expect(page.getByRole('button', { name: 'La recette est maintenue' })).toBeVisible()
  await remove()
  await page.getByRole('link', { name: 'Corbeille', exact: true }).click()
  await page.getByRole('button', { name: 'Plus d’actions pour Point hebdo' }).click()
  await page.getByRole('menuitem', { name: 'Restaurer' }).click()
  await expect(page.getByText('« Point hebdo » est de retour à sa place.')).toBeVisible()
  await page.getByRole('link', { name: 'Refonte du site web' }).first().click()
  await page.getByRole('link', { name: 'Comptes rendus', exact: true }).click()
  await page.getByRole('button', { name: /\d décisions?/ }).click()
  await expect(page.getByRole('button', { name: 'La recette est maintenue' })).toBeVisible()

  await page
    .getByRole('link', { name: /^RSW-\d+$/ })
    .last()
    .click()
  await expect(page.getByText('Préparer le procès-verbal').first()).toBeVisible()

  // The calendar across projects: what is mine first, everything on demand, and the choice kept.
  await page.getByRole('link', { name: 'Calendrier', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/\d{4}/)
  await expect(page.getByRole('link', { name: /Point hebdo/ }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Nouvelle tâche', exact: false }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Nouvelle tâche' })
  await dialog.getByLabel('Titre').fill('Relire le compte rendu')
  await dialog.getByRole('button', { name: 'Créer la tâche' }).click()
  const mine = page.getByRole('button', { name: /^Relire le compte rendu/ })
  await expect(mine).toBeVisible()
  const who = page.getByRole('group', { name: 'Qui' })
  await who.getByRole('button', { name: 'Tout' }).click()
  await page.reload()
  await expect(who.getByRole('button', { name: 'Tout' })).toHaveAttribute('aria-pressed', 'true')
  await who.getByRole('button', { name: 'Moi' }).click()
  await mine.click()
  await expect(page).toHaveURL(/taches\?.*tache=RSW-\d+/)
  await expect(page.getByRole('complementary', { name: 'Relire le compte rendu' })).toBeVisible()

  await signOut(page)
})

test('storage: the admin moves the files to a WebDAV share', async ({ page }) => {
  // Needs a WebDAV server (docker compose up -d starts one on 9200; CI too).
  const webdavUrl = process.env.WEBDAV_TEST_URL
  test.skip(!webdavUrl, 'WEBDAV_TEST_URL is not set')

  await page.goto('/connexion')
  await signIn(page, admin.email, newPassword)
  await expectHome(page, 'Claire')

  // From the palette to the page: the disk of the server, with what is stored on it.
  await page.keyboard.press('Control+k')
  await page.getByPlaceholder('Rechercher une page ou une action…').fill('stockage')
  await page.getByRole('option', { name: /Stockage des fichiers/ }).click()
  await expect(page.getByRole('heading', { name: 'Stockage', exact: true })).toBeVisible()
  await expect(page.getByText('Disque du serveur', { exact: true }).first()).toBeVisible()
  // The figure of the usage card: what the files take, the same before and after the move.
  const used = page
    .getByRole('region', { name: 'Espace utilisé' })
    .getByText(/^[\d\s,]+ (octets?|Ko|Mo|Go)$/)
    .first()
  const before = await used.textContent()
  expect(before).not.toMatch(/^0 /)
  await expect(page.getByRole('heading', { name: 'Fichiers les plus lourds' })).toBeVisible()

  // Step by step: the destination, how to reach it, a test, then the move.
  await page.getByRole('button', { name: 'Changer d’emplacement' }).click()
  const dialog = page.getByRole('dialog', { name: 'Changer d’emplacement' })
  await dialog.getByText('WebDAV', { exact: true }).click()
  await dialog.getByLabel('Adresse du partage').fill(webdavUrl!)
  await dialog.getByLabel('Identifiant').fill('solen')
  await dialog.getByLabel('Mot de passe', { exact: true }).fill('mauvais mot de passe')
  await dialog.getByLabel('Dossier dans le partage (facultatif)').fill(`e2e/${run}`)
  // Nothing can be activated before a test has passed.
  await expect(dialog.getByRole('button', { name: 'Déplacer les fichiers' })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Tester' }).click()
  await expect(dialog).toContainText('identifiant ou mot de passe refusé')
  await dialog.getByLabel('Mot de passe', { exact: true }).fill('solen-secret')
  await expect(dialog).not.toContainText('identifiant ou mot de passe refusé')
  await dialog.getByRole('button', { name: 'Tester' }).click()
  await expect(dialog).toContainText('Le stockage répond')
  await dialog.getByRole('button', { name: 'Déplacer les fichiers' }).click()
  const confirm = page.getByRole('alertdialog')
  await expect(confirm).toContainText('les dépôts et les modifications de fichiers sont suspendus')
  await confirm.getByRole('button', { name: 'Lancer le déplacement' }).click()

  // The worker copies; the page follows, then shows the new storage with the same files.
  await expect(page.getByText('WebDAV', { exact: true }).first()).toBeVisible({ timeout: 30_000 })
  await expect(page.getByRole('button', { name: 'Changer d’emplacement' })).toBeEnabled()
  await expect(used).toHaveText(before!)
  await expect(page.getByText('Les dépôts et les modifications')).toHaveCount(0)

  // The files still open from the new storage: the image of the project previews.
  await page.getByRole('link', { name: 'Refonte du site web' }).first().click()
  await page.getByRole('link', { name: 'Fichiers', exact: true }).click()
  await page
    .getByRole('list', { name: 'Fichiers du projet' })
    .getByRole('button', { name: /^Livrables/ })
    .click()
  await page.getByRole('button', { name: /^Écrans/ }).click()
  await page.getByRole('button', { name: /^accueil\.png/ }).click()
  const image = page.getByRole('dialog', { name: 'accueil.png' }).getByRole('img')
  await expect(image).toBeVisible()
  await expect
    .poll(() => image.evaluate((el) => (el as unknown as { naturalWidth: number }).naturalWidth))
    .toBe(1)
  await page.keyboard.press('Escape')
  await signOut(page)
})

test('sign-in link: the emailed link opens a session, once', async ({ page }) => {
  await page.goto('/connexion')
  const sendLink = page.getByRole('button', { name: 'Recevoir un lien de connexion par e-mail' })
  // The address is needed first.
  await sendLink.click()
  await expect(page.getByLabel('E-mail professionnel')).toHaveAttribute('aria-invalid', 'true')

  await page.getByLabel('E-mail professionnel').fill(admin.email)
  await sendLink.click()
  await expect(page.getByRole('status')).toContainText(
    'un lien de connexion vient de lui être envoyé',
  )

  const email = await latestEmail(admin.email, 'lien de connexion')
  await page.goto(email.link)
  await expectHome(page, 'Claire')

  await signOut(page)
  await page.goto(email.link)
  await expect(page).toHaveURL(/\/connexion\?error=INVALID_TOKEN/)
  await expect(page.getByRole('alert')).toContainText(
    'Ce lien de connexion a expiré ou a déjà servi',
  )
})

/** A 1×1 PNG: enough for the browser to frame and redraw at 256 px. */
const ONE_PIXEL_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

let secret = ''
let backupCodes: string[] = []

test('two-factor authentication: set up from the account page', async ({ page }) => {
  await page.goto('/connexion')
  await signIn(page, admin.email, newPassword)
  await accountMenu(page, 'Mon compte')
  await expect(page.getByRole('heading', { level: 1, name: admin.name })).toBeVisible()

  // The name is shown, then edited on demand; Escape cancels.
  const editName = page.getByRole('button', { name: 'Modifier le nom' })
  await editName.click()
  await page.getByRole('textbox', { name: 'Nom' }).fill('Claire Dupont-Martin')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('heading', { level: 1, name: admin.name })).toBeVisible()
  await editName.click()
  await page.getByRole('textbox', { name: 'Nom' }).fill('Claire Dupont-Martin')
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Claire Dupont-Martin' })).toBeVisible()
  // Back to the name the next steps expect.
  await editName.click()
  await page.getByRole('textbox', { name: 'Nom' }).fill(admin.name)
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByRole('heading', { level: 1, name: admin.name })).toBeVisible()

  // A profile photo: framed, then shown in the side menu at once; removable.
  await page.getByLabel('Choisir une photo').setInputFiles({
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(ONE_PIXEL_PNG, 'base64'),
  })
  const frame = page.getByRole('dialog', { name: 'Cadrer votre photo' })
  await expect(frame.getByRole('img', { name: 'Aperçu de votre photo' })).toBeVisible()
  await frame.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(frame).toBeHidden()
  const menuPhoto = page.getByRole('button', { name: `Compte de ${admin.name}` }).locator('img')
  await expect(menuPhoto).toHaveAttribute('src', /\/api\/users\/.+\/avatar\?v=\d+/)
  await page.getByRole('button', { name: 'Changer la photo de profil' }).click()
  await page.getByRole('menuitem', { name: 'Retirer la photo' }).click()
  await expect(menuPhoto).toBeHidden()

  await page.getByRole('link', { name: 'Connexion et sécurité' }).click()
  await expect(page.getByText('Désactivée')).toBeVisible()

  await page.getByRole('button', { name: 'Activer', exact: true }).click()
  await page.getByLabel('Mot de passe', { exact: true }).fill(newPassword)
  await page.getByRole('button', { name: 'Continuer' }).click()

  await expect(page.getByRole('img', { name: /QR code/ })).toBeVisible()
  secret = (await page.locator('code').textContent())!.replace(/\s/g, '')
  // The six digits submit the form on their own.
  await page.getByLabel('Code affiché').fill('000000')
  await expect(page.getByRole('alert')).toContainText('Code incorrect')
  await page.getByLabel('Code affiché').fill(totp(secret))

  const codes = page.getByRole('list', { name: 'Codes de secours' }).getByRole('listitem')
  await expect(codes).toHaveCount(10)
  backupCodes = await codes.allTextContents()
  await page.getByRole('button', { name: 'J’ai conservé mes codes' }).click()
  await expect(page.getByText('Activée', { exact: true })).toBeVisible()
})

test('two-factor authentication: a code is asked after the password', async ({ page }) => {
  await page.goto('/?vue=tableau')
  await signIn(page, admin.email, newPassword)
  await expect(page).toHaveURL(/\/verification\?redirect=/)
  await expect(page.getByRole('heading', { name: 'Vérification en deux étapes' })).toBeVisible()

  // A backup code works once instead of the app.
  await page.getByRole('button', { name: 'Utiliser un code de secours' }).click()
  await page.getByLabel('Code de secours').fill(backupCodes[0]!)
  await page.getByRole('button', { name: 'Vérifier' }).click()
  await expect(page).toHaveURL(/\/\?vue=tableau$/)

  await signOut(page)
  await signIn(page, admin.email, newPassword)
  await expect(page).toHaveURL(/\/verification/)
  await page.getByLabel('Code de vérification').fill(totp(secret))
  await expectHome(page, 'Claire')

  // Signed in with a code: no sign-in link for this account any more.
  await signOut(page)
  await page.getByLabel('E-mail professionnel').fill(admin.email)
  await page.getByRole('button', { name: 'Recevoir un lien de connexion par e-mail' }).click()
  const email = await latestEmail(admin.email, 'utilisez votre mot de passe')
  expect(email.link).toMatch(/\/connexion$/)
})

test('required two-factor authentication: members set it up before anything else', async ({
  page,
  browser,
}) => {
  await page.goto('/connexion')
  await signIn(page, admin.email, newPassword)
  await page.getByLabel('Code de vérification').fill(totp(secret))
  await accountMenu(page, 'Paramètres')

  // Setting up a company sign-in: the values to paste at the provider are ready to copy.
  await page.getByRole('button', { name: 'Configurer', exact: true }).click()
  const setup = page.getByRole('dialog', { name: 'Connexion avec un compte d’entreprise' })
  await expect(setup.getByRole('textbox', { name: 'URI de redirection autorisé' })).toHaveValue(
    /\/api\/auth\/callback\/google$/,
  )
  await setup.getByText('Microsoft 365').click()
  await expect(setup.getByRole('textbox', { name: 'URI de redirection' })).toHaveValue(
    /\/api\/auth\/callback\/microsoft$/,
  )
  // The footer button (the corner cross has the same name).
  await setup.getByRole('button', { name: 'Fermer' }).last().click()
  await expect(setup).toBeHidden()

  const required = page.getByRole('switch', { name: 'Double authentification obligatoire' })
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/organization/security'))
  await required.click()
  expect((await saved).ok()).toBe(true)
  await expect(required).toBeChecked()

  const context = await browser.newContext()
  const guestPage = await context.newPage()
  await guestPage.goto('/connexion')
  await signIn(guestPage, guest.email, guest.password)
  await expect(guestPage).toHaveURL(/\/compte\/securite$/)
  await expect(guestPage.getByRole('alert')).toContainText(
    `${admin.organization} exige la double authentification`,
  )
  await guestPage.goto('/')
  await expect(guestPage).toHaveURL(/\/compte\/securite$/)
  await context.close()
})
