/**
 * Test Data Fixtures
 *
 * Centralized test data for E2E tests. Use these to ensure consistency
 * across tests and make updates easier.
 */

export const testUsers = {
  /** Standard test user for authenticated tests */
  standard: {
    email: process.env.TEST_USER_EMAIL || "test@example.com",
    password: process.env.TEST_USER_PASSWORD || "testpassword123",
    firstName: "Test",
    lastName: "User",
  },

  /** Admin user for admin-only tests */
  admin: {
    email: process.env.TEST_ADMIN_EMAIL || "admin@example.com",
    password: process.env.TEST_ADMIN_PASSWORD || "adminpassword123",
    firstName: "Admin",
    lastName: "User",
  },

  /** New user for registration tests */
  newUser: {
    email: `test-${Date.now()}@example.com`,
    firstName: "New",
    lastName: "Applicant",
    phone: "555-123-4567",
  },
};

export const applicationData = {
  /** Complete valid application */
  valid: {
    firstName: "John",
    lastName: "Doe",
    phone: "555-867-5309",
    howHeard: "Friend referral",
    burningManBefore: true,
    shelterType: "tent",
    ticketStatus: "Have ticket",
    buildAvailable: true,
    buildSkills: "Carpentry, electrical work, general construction",
    strikeAvailable: true,
    aboutYourself:
      "I am an experienced burner who loves building community and creating art installations. I have been going to Burning Man for 5 years and want to contribute more this year.",
  },

  /** Minimal valid application */
  minimal: {
    firstName: "Jane",
    lastName: "Smith",
    phone: "555-111-2222",
    howHeard: "Social media",
    burningManBefore: false,
    shelterType: "rv",
    ticketStatus: "Need ticket",
    buildAvailable: false,
    strikeAvailable: false,
    aboutYourself: "First time burner excited to join the community.",
  },
};

export const invalidData = {
  /** Invalid email formats */
  emails: ["notanemail", "missing@", "@nodomain.com", "spaces in@email.com"],

  /** Invalid phone formats */
  phones: ["123", "not-a-phone", "555555555555555555"],

  /** Empty required fields */
  emptyStrings: ["", "   ", "\t", "\n"],
};
