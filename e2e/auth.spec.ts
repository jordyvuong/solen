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

test.beforeAll(resetInstance)

async function signOut(page: Page) {
  await page.getByRole('button', { name: 'Se déconnecter' }).click()
  await expect(page).toHaveURL(/\/connexion$/)
}

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel('E-mail professionnel').fill(email)
  await page.getByLabel('Mot de passe', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Se connecter' }).click()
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

  await expect(page.getByRole('heading', { name: 'Bonjour Claire' })).toBeVisible()
  await expect(page.getByRole('banner')).toContainText(admin.organization)
  await expect(page.getByRole('banner')).toContainText('Administrateur')

  // Setup is a one-time screen.
  await page.goto('/installation')
  await expect(page).toHaveURL(/\/$/)
})

test('sign-out, protected pages and sign-in', async ({ page }) => {
  await page.goto('/connexion')
  await signIn(page, admin.email, admin.password)
  await page.getByRole('button', { name: 'Se déconnecter' }).click()
  await expect(page).toHaveURL(/\/connexion$/)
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
  await expect(page.getByRole('heading', { name: 'Bonjour Claire' })).toBeVisible()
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
  await expect(page.getByRole('heading', { name: 'Bonjour Claire' })).toBeVisible()
})

test('invitation: a new member creates their account from the email', async ({ page, browser }) => {
  // Inviting from the interface comes with the members screen; the API is enough here.
  await page.goto('/connexion')
  await signIn(page, admin.email, newPassword)
  await expect(page.getByRole('heading', { name: 'Bonjour Claire' })).toBeVisible()
  const invite = await page.request.post('/api/auth/organization/invite-member', {
    headers: { Origin: APP_URL },
    data: { email: guest.email, role: 'executive' },
  })
  expect(invite.ok()).toBe(true)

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

  await expect(guestPage.getByRole('heading', { name: 'Bonjour Marc' })).toBeVisible()
  await expect(guestPage.getByRole('banner')).toContainText('Direction')

  // The link is spent.
  await guestPage.goto(email.link)
  await expect(guestPage.getByRole('heading', { name: 'Invitation introuvable' })).toBeVisible()
  await context.close()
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
  await expect(page.getByRole('heading', { name: 'Bonjour Claire' })).toBeVisible()

  await signOut(page)
  await page.goto(email.link)
  await expect(page).toHaveURL(/\/connexion\?error=INVALID_TOKEN/)
  await expect(page.getByRole('alert')).toContainText(
    'Ce lien de connexion a expiré ou a déjà servi',
  )
})

let secret = ''
let backupCodes: string[] = []

test('two-factor authentication: set up from the account page', async ({ page }) => {
  await page.goto('/connexion')
  await signIn(page, admin.email, newPassword)
  await page.getByRole('link', { name: 'Mon compte' }).click()
  await expect(page.getByRole('heading', { name: 'Mon compte' })).toBeVisible()
  await expect(page.getByText('Désactivée')).toBeVisible()

  await page.getByRole('button', { name: 'Activer la double authentification' }).click()
  await page.getByLabel('Mot de passe', { exact: true }).fill(newPassword)
  await page.getByRole('button', { name: 'Continuer' }).click()

  await expect(page.getByRole('img', { name: /QR code/ })).toBeVisible()
  secret = (await page.locator('code').textContent())!.replace(/\s/g, '')
  await page.getByLabel('Code affiché').fill('000000')
  await page.getByRole('button', { name: 'Activer', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Code incorrect')
  await page.getByLabel('Code affiché').fill(totp(secret))
  await page.getByRole('button', { name: 'Activer', exact: true }).click()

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
  await page.getByRole('button', { name: 'Vérifier' }).click()
  await expect(page.getByRole('heading', { name: 'Bonjour Claire' })).toBeVisible()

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
  await page.getByRole('button', { name: 'Vérifier' }).click()
  await page.getByRole('link', { name: 'Paramètres' }).click()

  const required = page.getByRole('switch', { name: 'Exiger la double authentification' })
  const saved = page.waitForResponse((r) => r.url().endsWith('/api/organization/security'))
  await required.click()
  expect((await saved).ok()).toBe(true)
  await expect(required).toBeChecked()

  const context = await browser.newContext()
  const guestPage = await context.newPage()
  await guestPage.goto('/connexion')
  await signIn(guestPage, guest.email, guest.password)
  await expect(guestPage).toHaveURL(/\/compte$/)
  await expect(guestPage.getByRole('alert')).toContainText(
    `${admin.organization} exige la double authentification`,
  )
  await guestPage.goto('/')
  await expect(guestPage).toHaveURL(/\/compte$/)
  await context.close()
})
