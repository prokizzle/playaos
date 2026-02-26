import type { Locator, Page } from "@playwright/test";

import { BasePage } from "./base.page";

/**
 * Login Page Object - handles magic link authentication
 */
export class LoginPage extends BasePage {
  // Locators
  readonly emailInput: Locator;
  readonly submitButton: Locator;
  readonly errorMessage: Locator;
  readonly cardTitle: Locator;

  constructor(page: Page) {
    super(page);
    // Use placeholder selector since email input uses placeholder instead of label
    this.emailInput = page.getByPlaceholder(/you@example\.com|email/i);
    this.submitButton = page.locator('button[type="submit"]');
    this.errorMessage = page.locator('[role="alert"]');
    this.cardTitle = page.getByText(/waffles.*house/i).first();
  }

  async goto(): Promise<void> {
    await this.page.goto("/login");
  }

  async waitForLoad(): Promise<void> {
    await this.emailInput.waitFor();
  }

  /**
   * Request a magic link
   */
  async requestMagicLink(email: string): Promise<void> {
    await this.emailInput.fill(email);
    await this.submitButton.click();
  }

  /**
   * Get error message text
   */
  async getError(): Promise<string | null> {
    if (await this.errorMessage.isVisible()) {
      return this.errorMessage.textContent();
    }
    return null;
  }
}
