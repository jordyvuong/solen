import { expect, test, type Page } from '@playwright/test'
import { resetInstance } from './support/db'
import { APP_URL } from './support/env'
import { latestEmail } from './support/mailpit'

// One story, in order, on a fresh instance: install, sign in, reset a password, invite.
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
