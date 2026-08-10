import type { Locator, Page } from "@playwright/test";

import { AUTH_BASE_URL } from "../config";
import { BasePage } from "./base.page";

/**
 * Login page object — auth app email/password UI (`apps/auth`).
 *
 * Default view is password sign-in. Passcode is a secondary path via
 * "Email me a one-time code instead".
 */
export class LoginPage extends BasePage {
  readonly emailInput: Locator;
  readonly passwordInput: Locator;
  readonly submitButton: Locator;
  readonly passcodeToggleButton: Locator;
  readonly globalErrorAlert: Locator;
  readonly emailFieldError: Locator;
  readonly passwordFieldError: Locator;

  constructor(page: Page) {
    super(page);
    this.emailInput = page.locator("#email");
    this.passwordInput = page.locator("#password");
    this.submitButton = page.locator('button[type="submit"]', { hasText: /sign in/i });
    this.passcodeToggleButton = page.getByRole("button", { name: /email me a one-time code/i });
    this.globalErrorAlert = page.locator('[role="alert"]');
    this.emailFieldError = page.locator("#email-error");
    this.passwordFieldError = page.locator("#password-error");
  }

  async goto(): Promise<void> {
    await this.page.goto(`${AUTH_BASE_URL}/login`);
  }

  async waitForLoad(): Promise<void> {
    await this.emailInput.waitFor({ state: "visible" });
    await this.passwordInput.waitFor({ state: "visible" });
  }

  async signIn(email: string, password: string): Promise<void> {
    await this.emailInput.fill(email);
    await this.passwordInput.fill(password);
    await this.submitButton.click();
  }

  async clickPasscodeToggle(): Promise<void> {
    await this.passcodeToggleButton.click();
  }
}
