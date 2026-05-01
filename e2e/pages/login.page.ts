import type { Locator, Page } from "@playwright/test";

import { BasePage } from "./base.page";

/**
 * Login page object — Clerk + custom email/password UI.
 *
 * Layout:
 *   ┌─ Email input
 *   ├─ Password input
 *   ├─ Forgot password? button (small ghost button)
 *   ├─ Sign in button
 *   └─ Error alert (only when sign-in fails, below submit)
 *
 * Field-level errors render inline directly below their associated input
 * with role="alert" and ids: email-error, password-error.
 */
export class LoginPage extends BasePage {
  readonly emailInput: Locator;
  readonly passwordInput: Locator;
  readonly submitButton: Locator;
  readonly forgotPasswordButton: Locator;
  readonly globalErrorAlert: Locator;
  readonly emailFieldError: Locator;
  readonly passwordFieldError: Locator;

  constructor(page: Page) {
    super(page);
    this.emailInput = page.locator("#email");
    this.passwordInput = page.locator("#password");
    this.submitButton = page.locator('button[type="submit"]', { hasText: /sign in/i });
    this.forgotPasswordButton = page.getByRole("button", { name: /forgot password/i });
    this.globalErrorAlert = page.locator('div[role="alert"]');
    this.emailFieldError = page.locator("#email-error");
    this.passwordFieldError = page.locator("#password-error");
  }

  async goto(): Promise<void> {
    await this.page.goto("/login");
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

  async clickForgotPassword(): Promise<void> {
    await this.forgotPasswordButton.click();
  }
}
