
import { test, expect } from "@playwright/test";

const admin = {
  id: 1,
  email: "admin@example.test",
  role: "admin",
  is_active: true,
};

const platform = {
  total_workers: 7,
  verified_workers: 6,
  verification_rate: 85.71,
  total_contractors: 4,
  active_contractors: 4,
  average_rating: 4.5,
  average_experience: 2.5,
  average_reliability: 80,
};

const records = [
  {
    skill_id: "1",
    skill: "Painter",
    location: "bengaluru",
    wage: 500,
    positions: 2,
    status: "POSTED",
    age: 1,
  },
  {
    skill_id: "1",
    skill: "Painter",
    location: "bengaluru",
    wage: 700,
    positions: 1,
    status: "COMPLETED",
    age: 10,
  },
  {
    skill_id: "2",
    skill: "Plumber",
    location: "mysuru",
    wage: 900,
    positions: 3,
    status: "CANCELLED",
    age: 60,
  },
];

function analyticsResponse(params) {
  const days = Number(params.get("days") || 0);
  const skillId = params.get("skill_id") || "";
  const location = params.get("location") || "";

  const jobs = records.filter(
    (job) =>
      (!days || job.age <= days) &&
      (!skillId || job.skill_id === skillId) &&
      (!location || job.location === location)
  );

  const total = jobs.length;
  const completed = jobs.filter(
    (job) => job.status === "COMPLETED"
  ).length;

  const cancelled = jobs.filter(
    (job) => job.status === "CANCELLED"
  ).length;

  const applications = jobs.filter(
    (job) => job.status === "POSTED"
  ).length;

  const positions = jobs.reduce(
    (sum, job) => sum + job.positions,
    0
  );

  const skills = [...new Set(jobs.map((job) => job.skill))];

  const locations = [
    ...new Set(jobs.map((job) => job.location)),
  ];

  return {
    platform_kpis: platform,

    job_kpis: {
      total_jobs: total,
      active_jobs: total - completed - cancelled,
      completed_jobs: completed,
      cancelled_jobs: cancelled,
      total_positions: positions,
      completion_rate: total
        ? (completed / total) * 100
        : null,
      cancellation_rate: total
        ? (cancelled / total) * 100
        : null,
      total_applications: applications,
      completed_assignments: 0,
      average_match_score: applications ? 80 : null,
    },

    job_status_distribution: [
      "POSTED",
      "MATCHING",
      "APPLICANTS",
      "WORKER_SELECTED",
      "CONFIRMED",
      "IN_PROGRESS",
      "COMPLETED",
      "CANCELLED",
    ].map((status) => ({
      status,
      count: jobs.filter((job) => job.status === status).length,
    })),

    application_distribution: [
      { status: "PENDING", count: applications },
      { status: "SELECTED", count: 0 },
      { status: "REJECTED", count: 0 },
      { status: "CONFIRMED", count: 0 },
      { status: "COMPLETED", count: 0 },
      { status: "CANCELLED", count: 0 },
    ],

    verification_distribution: [
      { status: "verified", count: 6 },
      { status: "pending", count: 1 },
      { status: "rejected", count: 0 },
    ],

    skill_demand: skills.map((skill) => {
      const matching = jobs.filter(
        (job) => job.skill === skill
      );

      return {
        skill,
        jobs: matching.length,
        workers_required: matching.reduce(
          (sum, job) => sum + job.positions,
          0
        ),
      };
    }),

    location_demand: locations.map((area) => {
      const matching = jobs.filter(
        (job) => job.location === area
      );

      return {
        location: area,
        jobs: matching.length,
        workers_required: matching.reduce(
          (sum, job) => sum + job.positions,
          0
        ),
      };
    }),

    wage_analysis: skills.map((skill) => {
      const wages = jobs
        .filter((job) => job.skill === skill)
        .map((job) => job.wage);

      return {
        skill,
        minimum_wage: Math.min(...wages),
        maximum_wage: Math.max(...wages),
        average_wage:
          wages.reduce((sum, wage) => sum + wage, 0) /
          wages.length,
        sample_size: wages.length,
      };
    }),

    job_trends: total
      ? [{ month: "2026-11", jobs_posted: total }]
      : [],

    filters: {
      days,
      skill_id: skillId || null,
      location: location || null,

      available_skills: [
        { id: 1, name: "Painter" },
        { id: 2, name: "Plumber" },
        { id: 5, name: "Carpenter" },
      ],

      available_locations: [
        "bengaluru",
        "mysuru",
      ],
    },
  };
}

async function mockBackend(page) {
  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;

    let response = {};
    let status = 200;

    if (path === "/api/auth/login") {
      response = {
        access_token: "mock-admin-token",
        user: admin,
      };
    } else if (path === "/api/auth/me") {
      response = { user: admin };
    } else if (path === "/api/admin/analytics") {
      response = analyticsResponse(url.searchParams);
    } else if (
      path === "/api/admin/stats" ||
      path === "/api/stats"
    ) {
      response = {
        verified_workers: 6,
        active_contractors: 4,
        completed_jobs: 1,
        average_rating: 4.5,
      };
    } else if (path === "/api/admin/workers") {
      response = { workers: [] };
    } else if (path === "/api/jobs") {
      response = { jobs: [] };
    } else if (path === "/api/notifications") {
      response = { notifications: [] };
    } else if (path === "/api/health") {
      response = { status: "ok" };
    } else {
      status = 404;
      response = { error: "Unmocked test endpoint" };
    }

    await route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(response),
    });
  });
}

async function openAnalytics(page) {
  await mockBackend(page);

  await page.addInitScript(() => {
    localStorage.setItem(
      "skillpulse_token",
      "mock-admin-token"
    );
  });

  await page.goto("/");

  await page
    .getByRole("button", {
      name: "Analytics Dashboard",
      exact: true,
    })
    .click();

  await expect(
    page.getByRole("heading", {
      name: "Analytics Dashboard",
      exact: true,
    })
  ).toBeVisible();

  await expect(
    page.getByRole("heading", {
      name: "Workforce overview",
      exact: true,
    })
  ).toBeVisible();
}

function kpi(page, label) {
  return page
    .locator(".aa-kpi-card")
    .filter({
      has: page.getByText(label, { exact: true }),
    })
    .locator(".aa-kpi-value");
}

test.describe("SkillPulse Admin Analytics", () => {

  test("Admin login opens the dashboard", async ({ page }) => {
    await mockBackend(page);
    await page.goto("/");

    await page.locator(".login-btn").click();

    await page.getByPlaceholder("Email", {
      exact: true,
    }).fill("admin@example.test");

    await page.locator('input[type="password"]')
      .fill("TestPassword123");

    await page.locator(".auth-form button[type='submit']")
      .click();

    await expect(
      page.getByRole("button", {
        name: "Analytics Dashboard",
        exact: true,
      })
    ).toBeVisible();
  });

  test("Analytics dashboard loads", async ({ page }) => {
    await openAnalytics(page);

    await expect(
      page.getByRole("heading", {
        name: "Recruitment & job performance",
      })
    ).toBeVisible();
  });

  test("Platform KPI values are correct", async ({ page }) => {
    await openAnalytics(page);

    await expect(kpi(page, "Registered workers"))
      .toHaveText("7");

    await expect(kpi(page, "Verified workers"))
      .toHaveText("6");

    await expect(kpi(page, "Active contractors"))
      .toHaveText("4");
  });

  test("Recruitment KPI values are correct", async ({ page }) => {
    await openAnalytics(page);

    await expect(kpi(page, "Total jobs"))
      .toHaveText("3");

    await expect(kpi(page, "Worker positions"))
      .toHaveText("6");

    await expect(kpi(page, "Completed jobs"))
      .toHaveText("1");
  });

  test("Charts render successfully", async ({ page }) => {
    await openAnalytics(page);

    await expect(
      page.getByRole("heading", {
        name: "Monthly job posting trends",
      })
    ).toBeVisible();

    await expect(
      page.getByRole("heading", {
        name: "Job status distribution",
      })
    ).toBeVisible();

    await expect(
      page.locator(".aa-chart-card svg").first()
    ).toBeVisible();
  });

  test("Skill filter updates job statistics", async ({ page }) => {
    await openAnalytics(page);

    await page.getByLabel("Skill").selectOption("1");

    await expect(kpi(page, "Total jobs"))
      .toHaveText("2");
  });

  test("Location filter updates job statistics", async ({ page }) => {
    await openAnalytics(page);

    await page.getByLabel("Location").selectOption("mysuru");

    await expect(kpi(page, "Total jobs"))
      .toHaveText("1");
  });

  test("Date filter updates job statistics", async ({ page }) => {
    await openAnalytics(page);

    await page.getByLabel("Date range")
      .selectOption("7");

    await expect(kpi(page, "Total jobs"))
      .toHaveText("1");
  });

  test("Combined filters work correctly", async ({ page }) => {
    await openAnalytics(page);

    await page.getByLabel("Date range")
      .selectOption("30");

    await page.getByLabel("Skill").selectOption("1");

    await page.getByLabel("Location").selectOption("bengaluru");

    await expect(kpi(page, "Total jobs"))
      .toHaveText("2");

    await expect(kpi(page, "Worker positions"))
      .toHaveText("3");
  });

  test("Platform KPIs remain unchanged by job filters", async ({ page }) => {
    await openAnalytics(page);

    await page.getByLabel("Skill").selectOption("5");

    await expect(kpi(page, "Total jobs"))
      .toHaveText("0");

    await expect(kpi(page, "Registered workers"))
      .toHaveText("7");
  });

  test("Empty results display a helpful message", async ({ page }) => {
    await openAnalytics(page);

    await page.getByLabel("Skill").selectOption("5");

    await expect(
      page.getByRole("heading", {
        name: "No matching job records",
      })
    ).toBeVisible();
  });

  test("Reset filters restores all job records", async ({ page }) => {
    await openAnalytics(page);

    await page.getByLabel("Skill").selectOption("5");

    await expect(kpi(page, "Total jobs"))
      .toHaveText("0");

    await page.locator(".aa-no-jobs button").click();

    await expect(kpi(page, "Total jobs"))
      .toHaveText("3");

    await expect(page.getByLabel("Skill")).toHaveValue("");
  });

  test("Refresh requests updated analytics", async ({ page }) => {
    await openAnalytics(page);

    const response = page.waitForResponse(
      (response) =>
        response.url().includes("/api/admin/analytics") &&
        response.status() === 200
    );

    await page.locator(".aa-btn-outline").first().click();

    await response;

    await expect(kpi(page, "Total jobs"))
      .toHaveText("3");
  });

  test("CSV report downloads successfully", async ({ page }) => {
    await openAnalytics(page);

    const downloadPromise = page.waitForEvent("download");

    await page.locator(".aa-btn-primary").first().click();

    const download = await downloadPromise;

    expect(download.suggestedFilename())
      .toMatch(/^SkillPulse_Analytics_.*\.csv$/);

    expect(await download.failure()).toBeNull();
  });

  test("Return to Admin Overview works", async ({ page }) => {
    await openAnalytics(page);

    await page.getByRole("button", {
      name: "Overview & Worker Verification",
      exact: true,
    }).click();

    await expect(
      page.getByRole("heading", {
        name: "Analytics Dashboard",
        exact: true,
      })
    ).toHaveCount(0);
  });

  test("Analytics displays on mobile screens", async ({ page }) => {
    await page.setViewportSize({
      width: 390,
      height: 844,
    });

    await openAnalytics(page);

    await expect(kpi(page, "Registered workers"))
      .toBeVisible();

    await expect(page.getByLabel("Date range"))
      .toBeVisible();
  });

});
