
import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

const contractor = {
  id: 2,
  email: "contractor@example.test",
  role: "contractor",
  is_active: true,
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
    application: "PENDING",
    score: 80,
  },
  {
    skill_id: "1",
    skill: "Painter",
    location: "bengaluru",
    wage: 700,
    positions: 1,
    status: "COMPLETED",
    age: 10,
    application: "COMPLETED",
    score: 90,
  },
  {
    skill_id: "2",
    skill: "Plumber",
    location: "mysuru",
    wage: 900,
    positions: 3,
    status: "CANCELLED",
    age: 60,
    application: null,
    score: null,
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
    (job) => job.application !== null
  );

  const pending = applications.filter(
    (job) => job.application === "PENDING"
  ).length;

  const completedAssignments = applications.filter(
    (job) => job.application === "COMPLETED"
  ).length;

  const positions = jobs.reduce(
    (sum, job) => sum + job.positions,
    0
  );

  const skills = [
    ...new Set(jobs.map((job) => job.skill)),
  ];

  const locations = [
    ...new Set(jobs.map((job) => job.location)),
  ];

  const invitations = jobs.some(
    (job) => job === records[0]
  ) ? 1 : 0;

  const percentage = (value, total) =>
    total
      ? Number(((value / total) * 100).toFixed(2))
      : null;

  return {
    job_kpis: {
      total_jobs: total,
      active_jobs: total - completed - cancelled,
      completed_jobs: completed,
      cancelled_jobs: cancelled,
      total_positions: positions,
      completion_rate: percentage(completed, total),
      cancellation_rate: percentage(cancelled, total),
      total_applications: applications.length,
      completed_assignments: completedAssignments,
      average_match_score: applications.length
        ? applications.reduce(
            (sum, job) => sum + job.score,
            0
          ) / applications.length
        : null,
    },

    recruitment_kpis: {
      pending_applications: pending,
      selected_workers: 0,
      confirmed_workers: 0,
      completed_assignments: completedAssignments,
      successful_applications: completedAssignments,
      unique_applicants: applications.length ? 1 : 0,
      recruitment_success_rate: percentage(
        completedAssignments,
        applications.length
      ),
      rejected_applications: 0,
      cancelled_applications: 0,
    },

    wage_kpis: {
      average_offered_wage: total
        ? jobs.reduce(
            (sum, job) => sum + job.wage,
            0
          ) / total
        : null,

      estimated_wage_commitment: jobs
        .filter((job) => job.status !== "CANCELLED")
        .reduce(
          (sum, job) =>
            sum + job.wage * job.positions,
          0
        ),
    },

    replacement_kpis: {
      total_invitations: invitations,
      accepted_invitations: invitations,
      pending_invitations: 0,
      rejected_invitations: 0,
      expired_invitations: 0,
      cancelled_invitations: 0,
      acceptance_rate: invitations ? 100 : null,
    },

    rating_kpis: {
      average_rating: null,
      total_ratings: 0,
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
      count: jobs.filter(
        (job) => job.status === status
      ).length,
    })),

    application_distribution: [
      "PENDING",
      "SELECTED",
      "REJECTED",
      "CONFIRMED",
      "COMPLETED",
      "CANCELLED",
    ].map((status) => ({
      status,
      count: applications.filter(
        (job) => job.application === status
      ).length,
    })),

    replacement_distribution: [
      { status: "PENDING", count: 0 },
      { status: "ACCEPTED", count: invitations },
      { status: "REJECTED", count: 0 },
      { status: "EXPIRED", count: 0 },
      { status: "CANCELLED", count: 0 },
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
      ],

      available_locations: [
        "bengaluru",
        "mysuru",
      ],
    },
  };
}


async function mockBackend(page, options = {}) {
  const state = {
    analyticsRequests: 0,
    failAnalytics: options.failAnalytics || false,
    delay: options.delay || 0,
  };

  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;

    let response = {};
    let status = 200;

    if (path === "/api/auth/login") {
      response = {
        access_token: "mock-contractor-token",
        user: contractor,
      };

    } else if (path === "/api/auth/me") {
      response = { user: contractor };

    } else if (path === "/api/contractor/analytics") {
      state.analyticsRequests += 1;

      if (state.delay) {
        await new Promise((resolve) =>
          setTimeout(resolve, state.delay)
        );
      }

      if (state.failAnalytics) {
        status = 500;
        response = {
          error: "Analytics temporarily unavailable",
        };
      } else {
        response = analyticsResponse(url.searchParams);
      }

    } else if (
      path === "/api/contractor/dashboard-stats"
    ) {
      response = {
        posted_jobs: 3,
        open_jobs: 1,
        completed_jobs: 1,
        workers_selected: 0,
      };

    } else if (
      path === "/api/contractor/jobs" ||
      path === "/api/jobs"
    ) {
      response = { jobs: [] };

    } else if (path === "/api/contractor/profile") {
  response = {
    profile: {
      id: 1,
      user_id: 2,
      company_name: "Test Construction",
      area_text: "Bengaluru",
    },
  };

} else if (path === "/api/notifications") {
  response = { notifications: [] };

    } else if (path === "/api/skills") {
      response = {
        skills: [
          { id: 1, name: "Painter" },
          { id: 2, name: "Plumber" },
        ],
      };

    } else if (path === "/api/stats") {
      response = {
        verified_workers: 6,
        active_contractors: 4,
        completed_jobs: 1,
        average_rating: 4.5,
      };

    } else if (path === "/api/health") {
      response = { status: "ok" };

    } else {
      status = 404;
      response = {
        error: "Unmocked test endpoint",
      };
    }

    await route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(response),
    });
  });

  return state;
}


async function openDashboard(page, options = {}) {
  const state = await mockBackend(page, options);

  await page.addInitScript(() => {
    localStorage.setItem(
      "skillpulse_token",
      "mock-contractor-token"
    );
  });

  await page.goto("/");

  await expect(
    page.getByRole("button", {
      name: "Job Management",
      exact: true,
    })
  ).toBeVisible();

  return state;
}


async function openAnalytics(page, options = {}) {
  const state = await openDashboard(page, options);

  await page.getByRole("button", {
    name: "Analytics Dashboard",
    exact: true,
  }).click();

  await expect(
    page.getByRole("heading", {
      name: "Hiring Analytics",
      exact: true,
    })
  ).toBeVisible();

  if (!options.failAnalytics && !options.delay) {
    await expect(
      page.getByRole("heading", {
        name: "Hiring overview",
        exact: true,
      })
    ).toBeVisible();
  }

  return state;
}


function kpi(page, label) {
  return page
    .locator(".contractor-analytics .aa-kpi-card")
    .filter({
      has: page.getByText(label, { exact: true }),
    })
    .locator(".aa-kpi-value");
}


function filters(page) {
  const selects = page.locator(".ca-filters select");

  return {
    days: selects.nth(0),
    skill: selects.nth(1),
    location: selects.nth(2),
  };
}


test.describe("SkillPulse Contractor Analytics", () => {

  // 1. Login

  test("Contractor login opens dashboard", async ({ page }) => {
    await mockBackend(page);
    await page.goto("/");

    await page.locator(".login-btn").click();

    await page.getByPlaceholder("Email", {
      exact: true,
    }).fill("contractor@example.test");

    await page.locator('input[type="password"]')
      .fill("TestPassword123");

    await page.locator(
      ".auth-form button[type='submit']"
    ).click();

    await expect(
      page.getByRole("button", {
        name: "Job Management",
        exact: true,
      })
    ).toBeVisible();
  });


  // 2. Analytics navigation

  test("Analytics dashboard opens", async ({ page }) => {
    await openAnalytics(page);

    await expect(
      page.getByRole("heading", {
        name: "Recruitment performance",
      })
    ).toBeVisible();
  });


  // 3. Hiring KPIs

  test("Hiring KPI values are correct", async ({ page }) => {
    await openAnalytics(page);

    await expect(kpi(page, "Total jobs"))
      .toHaveText("3");

    await expect(kpi(page, "Active jobs"))
      .toHaveText("1");

    await expect(kpi(page, "Worker positions"))
      .toHaveText("6");

    await expect(kpi(page, "Applications"))
      .toHaveText("2");

    await expect(kpi(page, "Completed jobs"))
      .toHaveText("1");

    await expect(kpi(page, "Average match score"))
      .toHaveText("85");
  });


  // 4. Recruitment KPIs

  test("Recruitment KPI values are correct", async ({ page }) => {
    await openAnalytics(page);

    await expect(kpi(page, "Unique applicants"))
      .toHaveText("1");

    await expect(kpi(page, "Completed assignments"))
      .toHaveText("1");

    await expect(kpi(page, "Recruitment success"))
      .toHaveText("50%");
  });


  // 5. Duplicate statistics

  test("Original statistics are hidden in analytics", async ({ page }) => {
    await openDashboard(page);

    await expect(
      page.locator(".dashboard-stats")
    ).toBeVisible();

    await page.getByRole("button", {
      name: "Analytics Dashboard",
      exact: true,
    }).click();

    await expect(
      page.locator(".dashboard-stats")
    ).toHaveCount(0);
  });


  // 6. Date filter

  test("Date filter updates results", async ({ page }) => {
    await openAnalytics(page);

    await filters(page).days.selectOption("7");

    await expect(kpi(page, "Total jobs"))
      .toHaveText("1");
  });


  // 7. Skill filter

  test("Skill filter updates results", async ({ page }) => {
    await openAnalytics(page);

    await filters(page).skill.selectOption("1");

    await expect(kpi(page, "Total jobs"))
      .toHaveText("2");
  });


  // 8. Location filter

  test("Location filter updates results", async ({ page }) => {
    await openAnalytics(page);

    await filters(page).location.selectOption("mysuru");

    await expect(kpi(page, "Total jobs"))
      .toHaveText("1");

    await expect(kpi(page, "Worker positions"))
      .toHaveText("3");
  });


  // 9. Combined filters

  test("Combined filters update results", async ({ page }) => {
    await openAnalytics(page);

    await filters(page).days.selectOption("30");

    await expect(kpi(page, "Total jobs"))
      .toHaveText("2");

    await filters(page).skill.selectOption("1");
    await filters(page).location.selectOption("bengaluru");

    await expect(kpi(page, "Total jobs"))
      .toHaveText("2");

    await expect(kpi(page, "Worker positions"))
      .toHaveText("3");
  });


  // 10. Reset filters

  test("Reset restores original statistics", async ({ page }) => {
    await openAnalytics(page);

    await filters(page).days.selectOption("7");

    await expect(kpi(page, "Total jobs"))
      .toHaveText("1");

    await page.locator(".ca-reset").click();

    await expect(kpi(page, "Total jobs"))
      .toHaveText("3");

    await expect(filters(page).days)
      .toHaveValue("0");
  });


  // 11. Empty results

  test("Empty filters show empty state", async ({ page }) => {
    await openAnalytics(page);

    await filters(page).days.selectOption("7");

    await expect(kpi(page, "Total jobs"))
      .toHaveText("1");

    await filters(page).skill.selectOption("2");

    await expect(
      page.getByText("No matching job records", {
        exact: true,
      })
    ).toBeVisible();

    await expect(kpi(page, "Total jobs"))
      .toHaveText("0");
  });


  // 12. Wage analytics

  test("Wage calculations display correctly", async ({ page }) => {
    await openAnalytics(page);

    await expect(kpi(page, "Average offered wage"))
      .toHaveText("₹700");

    await expect(
      kpi(page, "Estimated offered wage budget")
    ).toHaveText("₹1,700");
  });


  // 13. Replacement analytics

  test("Replacement KPI values are correct", async ({ page }) => {
    await openAnalytics(page);

    await expect(kpi(page, "Total invitations"))
      .toHaveText("1");

    await expect(kpi(page, "Accepted invitations"))
      .toHaveText("1");

    await expect(kpi(page, "Acceptance rate"))
      .toHaveText("100%");
  });


  // 14. Charts

  test("Analytics charts render", async ({ page }) => {
    await openAnalytics(page);

    await expect(
      page.locator(
        ".contractor-analytics .aa-chart-card svg"
      ).first()
    ).toBeVisible();

    await expect(
      page.getByRole("heading", {
        name: "Detailed wage analysis",
      })
    ).toBeVisible();
  });


  // 15. CSV export

  test("CSV export downloads analytics data", async ({ page }) => {
    await openAnalytics(page);

    const downloadPromise =
      page.waitForEvent("download");

    await page.locator(".ca-export").click();

    const download = await downloadPromise;

    expect(download.suggestedFilename())
      .toMatch(
        /^SkillPulse_Contractor_Analytics_.*\.csv$/
      );

    const path = await download.path();
    const content = await readFile(path, "utf8");

    expect(content).toContain("Painter");
    expect(content).toContain("Plumber");
    expect(content).toContain("1700");
  });


  // 16. Refresh

  test("Refresh requests fresh analytics", async ({ page }) => {
    const state = await openAnalytics(page);

    const before = state.analyticsRequests;

    await page.locator(".ca-refresh").click();

    await expect.poll(
      () => state.analyticsRequests
    ).toBeGreaterThan(before);

    await expect(kpi(page, "Total jobs"))
      .toHaveText("3");
  });


  // 17. Error handling and recovery

  test("API errors display and retry recovers", async ({ page }) => {
    const state = await openAnalytics(page, {
      failAnalytics: true,
    });

    await expect(
      page.getByText(
        "Analytics temporarily unavailable",
        { exact: false }
      )
    ).toBeVisible();

    state.failAnalytics = false;

    await page.getByRole("button", {
      name: /retry|try again/i,
    }).click();

    await expect(kpi(page, "Total jobs"))
      .toHaveText("3");
  });


  // 18. Return to Job Management

  test("Job Management remains accessible", async ({ page }) => {
    await openAnalytics(page);

    await page.getByRole("button", {
      name: "Job Management",
      exact: true,
    }).click();

    await expect(
      page.locator(".contractor-analytics")
    ).toHaveCount(0);

    await expect(
      page.locator(".dashboard-stats")
    ).toBeVisible();
  });


  // 19. Mobile layout

  test("Analytics is accessible on mobile", async ({ page }) => {
    await page.setViewportSize({
      width: 390,
      height: 844,
    });

    await openAnalytics(page);

    await expect(kpi(page, "Total jobs"))
      .toBeVisible();

    await expect(page.locator(".ca-export"))
      .toBeVisible();

    await expect(
      page.locator(".contractor-analytics")
    ).toBeVisible();
  });


  // 20. Loading state

  test("Loading state appears during API request", async ({ page }) => {
    await openAnalytics(page, {
      delay: 2000,
    });

    await expect(
      page.locator(".ca-refresh")
    ).toBeDisabled();

    await expect(kpi(page, "Total jobs"))
      .toHaveText("3");

    await expect(
      page.locator(".ca-refresh")
    ).toBeEnabled();
  });

});
