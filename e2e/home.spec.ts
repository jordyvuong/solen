import { expect, test } from '@playwright/test'

test.describe('home', () => {
  test('renders in the dark theme by default', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('heading', { level: 1, name: 'Ariane' })).toBeVisible()
    await expect(page.locator('html')).toHaveClass(/dark/)
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(20, 20, 22)')
  })

  test('the primary action is reachable from the keyboard', async ({ page }) => {
    await page.goto('/')
    const primary = page.getByRole('button', { name: 'Nouveau projet', exact: true })
    await expect(primary).toBeVisible()
    await expect(primary).toHaveAttribute('aria-keyshortcuts', 'N')
    await page.keyboard.press('Tab')
    await expect(primary).toBeFocused()
  })
})
