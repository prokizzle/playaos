import type { Locator, Page } from "@playwright/test";

import { BasePage } from "./base.page";

/**
 * Application Wizard Page Object
 */
export class ApplyPage extends BasePage {
  // Navigation
  readonly nextButton: Locator;
  readonly backButton: Locator;
  readonly submitButton: Locator;

  // Progress indicators
  readonly progressSteps: Locator;
  readonly currentStep: Locator;

  // Step 1: Contact
  readonly firstNameInput: Locator;
  readonly lastNameInput: Locator;
  readonly emailInput: Locator;
  readonly phoneInput: Locator;

  // Step 2: Connection
  readonly memberSearchInput: Locator;
  readonly howHeardInput: Locator;

  // Step 3: Logistics
  readonly burningManYes: Locator;
  readonly burningManNo: Locator;
  readonly shelterTypeOptions: Locator;
  readonly ticketStatusOptions: Locator;

  // Step 4: Participation
  readonly buildAvailableCheckbox: Locator;
  readonly strikeAvailableCheckbox: Locator;
  readonly buildSkillsInput: Locator;

  // Step 5: About
  readonly aboutYourselfInput: Locator;
  readonly agreesToPrinciples: Locator;

  constructor(page: Page) {
    super(page);

    // Navigation
    this.nextButton = page.getByRole("button", { name: /next|continue/i });
    this.backButton = page.getByRole("button", { name: /back|previous/i });
    this.submitButton = page.getByRole("button", { name: /submit/i });

    // Progress
    this.progressSteps = page.locator('[aria-label*="step"], [data-step]');
    this.currentStep = page.locator('[aria-current="step"]');

    // Step 1
    this.firstNameInput = page.getByLabel(/first name/i);
    this.lastNameInput = page.getByLabel(/last name/i);
    this.emailInput = page.getByLabel(/email/i);
    this.phoneInput = page.getByLabel(/phone/i);

    // Step 2
    this.memberSearchInput = page.getByPlaceholder(/search.*member/i);
    this.howHeardInput = page.getByLabel(/how.*hear/i);

    // Step 3
    this.burningManYes = page.getByRole("radio", { name: /yes/i }).first();
    this.burningManNo = page.getByRole("radio", { name: /no/i }).first();
    this.shelterTypeOptions = page.locator('[name="shelter_type"]');
    this.ticketStatusOptions = page.locator('[name="ticket_status"]');

    // Step 4
    this.buildAvailableCheckbox = page.getByLabel(/build.*available|available.*build/i);
    this.strikeAvailableCheckbox = page.getByLabel(/strike.*available|available.*strike/i);
    this.buildSkillsInput = page.getByLabel(/skills/i);

    // Step 5
    this.aboutYourselfInput = page.getByLabel(/about yourself|tell us about/i);
    this.agreesToPrinciples = page.getByLabel(/agree.*principles|principles.*agree/i);
  }

  async goto(): Promise<void> {
    await this.page.goto("/apply");
  }

  async waitForLoad(): Promise<void> {
    await this.firstNameInput.waitFor({ timeout: 10000 });
  }

  /**
   * Fill Step 1 - Contact Information
   */
  async fillContactInfo(data: { firstName: string; lastName: string; phone: string }): Promise<void> {
    await this.firstNameInput.fill(data.firstName);
    await this.lastNameInput.fill(data.lastName);
    await this.phoneInput.fill(data.phone);
  }

  /**
   * Fill Step 2 - Connection
   */
  async fillConnection(data: { howHeard: string }): Promise<void> {
    await this.howHeardInput.fill(data.howHeard);
  }

  /**
   * Fill Step 3 - Logistics
   */
  async fillLogistics(data: { burningManBefore: boolean; shelterType: string; ticketStatus: string }): Promise<void> {
    if (data.burningManBefore) {
      await this.burningManYes.check();
    } else {
      await this.burningManNo.check();
    }

    await this.page.getByRole("radio", { name: new RegExp(data.shelterType, "i") }).check();
    await this.page.getByRole("radio", { name: new RegExp(data.ticketStatus, "i") }).check();
  }

  /**
   * Fill Step 4 - Participation
   */
  async fillParticipation(data: {
    buildAvailable?: boolean;
    strikeAvailable?: boolean;
    buildSkills?: string;
  }): Promise<void> {
    if (data.buildAvailable) {
      await this.buildAvailableCheckbox.check();
      if (data.buildSkills) {
        await this.buildSkillsInput.fill(data.buildSkills);
      }
    }
    if (data.strikeAvailable) {
      await this.strikeAvailableCheckbox.check();
    }
  }

  /**
   * Fill Step 5 - About
   */
  async fillAbout(data: { aboutYourself: string }): Promise<void> {
    await this.aboutYourselfInput.fill(data.aboutYourself);
    await this.agreesToPrinciples.check();
  }

  /**
   * Navigate to next step
   */
  async goNext(): Promise<void> {
    await this.nextButton.click();
  }

  /**
   * Navigate to previous step
   */
  async goBack(): Promise<void> {
    await this.backButton.click();
  }

  /**
   * Submit the application
   */
  async submit(): Promise<void> {
    await this.submitButton.click();
  }

  /**
   * Get current step number from progress indicator
   */
  async getCurrentStepNumber(): Promise<number> {
    const currentStep = await this.page.locator('[aria-current="step"]').getAttribute("data-step");
    return currentStep ? parseInt(currentStep, 10) : 1;
  }
}
