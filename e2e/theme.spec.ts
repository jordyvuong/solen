import { expect, test } from '@playwright/test'

test('renders in the dark theme by default', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.locator('html')).toHaveClass(/dark/)
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(20, 20, 22)')
})

test('an unknown address shows a French 404', async ({ page }) => {
  await page.goto('/nulle-part')
  await expect(page.getByRole('heading', { name: 'Page introuvable' })).toBeVisible()
  await expect(page).toHaveTitle('Page introuvable · Ariane')
})
