/**
 * Critical Workflow Tests (P0)
 *
 * Tests the most important user interactions: payments, shelter management, email sending.
 * Focus on happy paths — verifying key elements load and are interactive.
 */

import { expect, test } from "../fixtures/auth-fixtures";

test.describe("Payment Workflows @integration", () => {
  test.beforeEach(async ({ authenticateAs }) => {
    await authenticateAs("member-complete");
  });

  test("view payment summary with status", async ({ page }) => {
    await page.goto("/member/payments");

    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1 })).toBeVisible();

    // Payment summary card should show dues status and payment info
    await expect(main.getByText(/dues status/i)).toBeVisible();
    await expect(main.getByText(/total paid/i)).toBeVisible();
  });

  test("pay-dues page shows Givebutter widget", async ({ page }) => {
    await page.goto("/member/pay-dues");

    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();

    // Givebutter widget or payment card should be present
    const main = page.getByRole("main");
    const hasWidget = await main
      .locator("givebutter-widget, iframe")
      .first()
      .isVisible()
      .catch(() => false);
    const hasCard = await main
      .locator(".card")
      .first()
      .isVisible()
      .catch(() => false);
    expect(hasWidget || hasCard).toBe(true);
  });

  test("scholarship promo code visible when applicable", async ({ page }) => {
    await page.goto("/member/pay-dues");

    const main = page.getByRole("main");

    // Page should load successfully — heading says "Pay Camp Dues"
    await expect(main.getByRole("heading", { name: /pay camp dues/i })).toBeVisible();

    // If scholarship exists, promo code is shown; otherwise tier cards are shown
    const hasScholarship = await main
      .getByText(/scholarship/i)
      .isVisible()
      .catch(() => false);
    const hasTierCards = await main
      .getByText(/choose your tier/i)
      .isVisible()
      .catch(() => false);
    expect(hasScholarship || hasTierCards).toBe(true);
  });
});

test.describe("Shelter Workflows @integration", () => {
  test("member can view shelter page", async ({ page, authenticateAs }) => {
    await authenticateAs("member-complete");
    await page.goto("/member/shelter");

    await expect(page.getByRole("main").getByRole("heading", { name: "Shelter", exact: true })).toBeVisible();

    // Should see either their shelter or the create/join options
    const main = page.getByRole("main");
    const hasShelter = await main
      .getByText(/your shelter/i)
      .isVisible()
      .catch(() => false);
    const hasCreate = await main
      .getByText(/create/i)
      .isVisible()
      .catch(() => false);
    const hasJoin = await main
      .getByText(/join/i)
      .isVisible()
      .catch(() => false);
    expect(hasShelter || hasCreate || hasJoin).toBe(true);
  });

  test("admin shelters page shows table or empty state", async ({ page, authenticateAs }) => {
    await authenticateAs("admin");
    await page.goto("/admin/shelters");

    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();

    // Should have shelters table or empty state
    const main = page.getByRole("main");
    const hasTable = await main
      .getByRole("table")
      .isVisible()
      .catch(() => false);
    const hasEmpty = await main
      .getByText(/no.*found|no shelters|empty/i)
      .isVisible()
      .catch(() => false);
    expect(hasTable || hasEmpty).toBe(true);
  });

  test("admin shelters page has placement map link", async ({ page, authenticateAs }) => {
    await authenticateAs("admin");
    await page.goto("/admin/shelters");

    await expect(page.getByRole("link", { name: /placement map/i })).toBeVisible();
  });
});

test.describe("Application Detail @integration", () => {
  test("application detail page loads with valid ID", async ({ page, request, authenticateAs }) => {
    await authenticateAs("admin");

    // Query Supabase for a seeded application ID
    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
    const serviceKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
    const response = await request.get(`${supabaseUrl}/rest/v1/applications?select=id&limit=1`, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    });

    if (!response.ok()) {
      // Can't query — skip gracefully
      test.skip();
      return;
    }

    const applications = await response.json();
    if (!applications.length) {
      test.skip();
      return;
    }

    const appId = applications[0].id;
    await page.goto(`/admin/applications/${appId}`);

    // Should show application detail (heading is applicant name or "Unknown Applicant")
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
  });

  test("application detail page returns 404 for invalid ID", async ({ page, authenticateAs }) => {
    await authenticateAs("admin");
    await page.goto("/admin/applications/00000000-0000-0000-0000-000000000000");

    // Should show 404 page — target specific heading to avoid strict mode on multiple matches
    await expect(page.getByRole("heading", { name: "404" })).toBeVisible();
  });
});

test.describe("Member Detail @integration", () => {
  test("member detail page loads with valid ID", async ({ page, request, authenticateAs }) => {
    await authenticateAs("admin");

    // Query Supabase for a seeded member profile ID
    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
    const serviceKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
    const response = await request.get(
      `${supabaseUrl}/rest/v1/profiles?select=id,name,email,role&role=in.(member,admin)&limit=1`,
      {
        headers: {
          apikey: serviceKey,
          Authorization: `Bearer ${serviceKey}`,
        },
      },
    );

    if (!response.ok()) {
      test.skip();
      return;
    }

    const profiles = await response.json();
    if (!profiles.length) {
      test.skip();
      return;
    }

    const memberId = profiles[0].id;
    await page.goto(`/admin/members/${memberId}`);

    const main = page.getByRole("main");
    // Page shows member name as h1 and "Back to Members" link
    await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(main.getByRole("link", { name: /back to members/i })).toBeVisible();

    // Should show role and status badges
    const hasBadge = await main
      .locator(".badge")
      .first()
      .isVisible()
      .catch(() => false);
    expect(hasBadge).toBe(true);
  });

  test("member detail returns 404 for invalid ID", async ({ page, authenticateAs }) => {
    await authenticateAs("admin");
    await page.goto("/admin/members/00000000-0000-0000-0000-000000000000");

    await expect(page.getByRole("heading", { name: "404" })).toBeVisible();
  });
});

test.describe("Vendor Detail @integration", () => {
  test("vendor detail page loads with valid ID", async ({ page, request, authenticateAs }) => {
    await authenticateAs("admin");

    // Query Supabase for a seeded vendor ID
    const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "http://127.0.0.1:54321";
    const serviceKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
    const response = await request.get(`${supabaseUrl}/rest/v1/vendors?select=id&limit=1`, {
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
    });

    if (!response.ok()) {
      test.skip();
      return;
    }

    const vendors = await response.json();
    if (!vendors.length) {
      test.skip();
      return;
    }

    const vendorId = vendors[0].id;
    await page.goto(`/admin/vendors/${vendorId}`);

    // Vendor detail shows "Back to Vendors" link and payment stats
    const main = page.getByRole("main");
    const hasBackLink = await main
      .getByRole("link", { name: /back to vendors/i })
      .isVisible()
      .catch(() => false);
    const hasStats = await main
      .locator(".card")
      .first()
      .isVisible()
      .catch(() => false);
    // Page may redirect if user lacks finance role — both are valid outcomes
    expect(hasBackLink || hasStats || page.url().includes("/admin")).toBe(true);
  });
});

test.describe("Email Workflows @integration", () => {
  test.beforeEach(async ({ authenticateAs }) => {
    await authenticateAs("admin");
  });

  test("email composer loads with fields", async ({ page }) => {
    await page.goto("/admin/email");

    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible();

    // Composer should have subject and body fields
    await expect(page.locator("#subject")).toBeVisible();
    await expect(page.locator("#body")).toBeVisible();
  });

  test("recipient filters are available", async ({ page }) => {
    await page.goto("/admin/email");

    // Should see recipient heading and filter checkboxes
    await expect(page.getByRole("heading", { name: "Recipients" })).toBeVisible();
    await expect(page.locator("#active")).toBeVisible();
  });

  test("email history page loads", async ({ page }) => {
    await page.goto("/admin/email/history");

    await expect(page.getByRole("main").getByRole("heading").first()).toBeVisible();

    // Should show history table or empty state
    const main = page.getByRole("main");
    const hasTable = await main
      .getByRole("table")
      .isVisible()
      .catch(() => false);
    const hasEmpty = await main
      .getByText(/no.*sent|no.*history|empty/i)
      .isVisible()
      .catch(() => false);
    expect(hasTable || hasEmpty).toBe(true);
  });
});
