import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

const ENDPOINT = "/api/public/analytics";

const HEADING = "Workforce & Labour Market Analytics";

// =========================================================
// MOCK DATA
// =========================================================

const JOBS = [
  {
    skill_id: 1,
    skill: "Painter",
    location: "bengaluru",
    contractor: 1,
    wage: 500,
    positions: 2,
    status: "POSTED",
    age: 10,
    month: "2026-11",
    open: true,
  },
  {
    skill_id: 1,
    skill: "Painter",
    location: "bengaluru",
    contractor: 2,
    wage: 700,
    positions: 1,
    status: "COMPLETED",
    age: 12,
    month: "2026-11",
    open: false,
  },
  {
    skill_id: 1,
    skill: "Painter",
    location: "bengaluru",
    contractor: 1,
    wage: 900,
    positions: 3,
    status: "MATCHING",
    age: 15,
    month: "2026-11",
    open: true,
  },
  {
    skill_id: 2,
    skill: "Plumber",
    location: "mysuru",
    contractor: 1,
    wage: 1000,
    positions: 1,
    status: "CANCELLED",
    age: 60,
    month: "2026-10",
    open: false,
  },
  {
    skill_id: 2,
    skill: "Plumber",
    location: "mysuru",
    contractor: 2,
    wage: 1200,
    positions: 2,
    status: "POSTED",
    age: 60,
    month: "2026-10",
    open: false,
  },
  ...[600, 800, 1000].map((wage) => ({
    skill_id: 3,
    skill: "Mason",
    location: "chennai",
    contractor: 1,
    wage,
    positions: 1,
    status: "COMPLETED",
    age: 60,
    month: "2026-10",
    open: false,
  })),
];

const PLATFORM = {
  verified_workers: 2,
  active_contractors: 2,
  completed_jobs: 4,
  open_jobs: 2,
};

function eligible(jobs) {
  return (
    jobs.length >= 3 &&
    new Set(jobs.map((job) => job.contractor)).size >= 2
  );
}

function sum(jobs, key) {
  return jobs.reduce(
    (total, job) => total + job[key],
    0
  );
}

function round(value) {
  return Math.round(value * 100) / 100;
}

function groupBy(jobs, key) {
  const groups = new Map();

  for (const job of jobs) {
    const value = job[key];

    if (!groups.has(value)) {
      groups.set(value, []);
    }

    groups.get(value).push(job);
  }

  return [...groups.entries()].filter(
    ([, rows]) => eligible(rows)
  );
}

// =========================================================
// BUILD MOCK ANALYTICS RESPONSE
// =========================================================

function buildAnalytics(params, options = {}) {
  const days = Number(params.get("days") || 0);

  const skillId = params.get("skill_id")
    ? Number(params.get("skill_id"))
    : null;

  const location = params.get("location") || null;

  const jobs = options.empty
    ? []
    : JOBS.filter((job) => {
        if (days && job.age > days) return false;

        if (skillId && job.skill_id !== skillId) {
          return false;
        }

        if (location && job.location !== location) {
          return false;
        }

        return true;
      });

  const sufficientData = eligible(jobs);

  const completed = jobs.filter(
    (job) => job.status === "COMPLETED"
  );

  const result = {
    platform_kpis: options.empty
      ? {
          verified_workers: 0,
          active_contractors: 0,
          completed_jobs: 0,
          open_jobs: 0,
        }
      : PLATFORM,

    job_kpis: {
      total_jobs: null,
      open_jobs: null,
      completed_jobs: null,
      total_positions: null,
      completion_rate: null,
      average_offered_wage: null,
    },

    skill_demand: [],
    location_demand: [],
    wage_analysis: [],
    job_trends: [],
    completed_work_trends: [],

    filters: {
      days,
      skill_id: skillId,
      location,

      available_skills: options.empty
        ? []
        : [{ id: 1, name: "Painter" }],

      available_locations: options.empty
        ? []
        : ["bengaluru"],
    },

    privacy: {
      minimum_job_records: 3,
      minimum_distinct_contractors: 2,
      sufficient_data: sufficientData,
    },
  };

  if (!sufficientData) return result;

  result.job_kpis = {
    total_jobs: jobs.length,

    open_jobs: jobs.filter(
      (job) => job.open
    ).length,

    completed_jobs: completed.length,

    total_positions: sum(jobs, "positions"),

    completion_rate: round(
      completed.length * 100 / jobs.length
    ),

    average_offered_wage: round(
      sum(jobs, "wage") / jobs.length
    ),
  };

  result.skill_demand = groupBy(jobs, "skill")
    .map(([skill, rows]) => ({
      skill,
      jobs: rows.length,
      workers_required: sum(rows, "positions"),
    }));

  result.location_demand = groupBy(jobs, "location")
    .map(([location, rows]) => ({
      location,
      jobs: rows.length,
      workers_required: sum(rows, "positions"),
    }));

  result.wage_analysis = groupBy(jobs, "skill")
    .map(([skill, rows]) => ({
      skill,
      average_wage: round(
        sum(rows, "wage") / rows.length
      ),
      sample_size: rows.length,
    }));

  result.job_trends = groupBy(jobs, "month")
    .map(([month, rows]) => ({
      month,
      jobs_posted: rows.length,
    }))
    .sort((a, b) => a.month.localeCompare(b.month));

  if (options.singleMonth) {
    result.job_trends = result.job_trends.slice(-1);
  }

  if (options.completedTrend) {
    result.completed_work_trends = [
      {
        month: "2026-11",
        completed_jobs: 3,
      },
    ];
  }

  if (options.formulaText) {
    result.wage_analysis[0].skill = "=TEST";
  }

  return result;
}

// =========================================================
// MOCK API ROUTES
// =========================================================

async function mockApi(page, options = {}) {
  const state = {
    requests: [],
    failAnalytics: Boolean(options.failAnalytics),
  };

  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());

    const respond = (body, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });

    if (url.pathname === ENDPOINT) {
      state.requests.push(
        Object.fromEntries(url.searchParams)
      );

      if (options.delay) {
        await new Promise((resolve) =>
          setTimeout(resolve, options.delay)
        );
      }

      if (state.failAnalytics) {
        return respond(
          { error: "Analytics temporarily unavailable." },
          503
        );
      }

      return respond(
        buildAnalytics(url.searchParams, options)
      );
    }

    if (url.pathname === "/api/stats") {
      return respond({
        verified_workers: 2,
        active_contractors: 2,
        completed_jobs: 4,
        average_rating: 4.4,
      });
    }

    if (url.pathname === "/api/public/stats") {
      return respond({
        verified_workers: 2,
        contractors: 3,
        jobs_completed: 4,
        average_rating: 4.4,
        open_jobs: 2,
      });
    }

    if (url.pathname === "/api/skills") {
      return respond({
        skills: [
          { id: 1, name: "Painter" },
          { id: 2, name: "Plumber" },
          { id: 3, name: "Mason" },
        ],
      });
    }

    if (url.pathname === "/api/jobs") {
      return respond({ jobs: [] });
    }

    if (url.pathname === "/api/health") {
      return respond({ status: "ok" });
    }

    return respond(
      { error: "Mock endpoint not found." },
      404
    );
  });

  return state;
}

// =========================================================
// TEST HELPERS
// =========================================================

async function openAnalytics(page, options = {}) {
  const state = await mockApi(page, options);

  await page.goto("/");

  await page.locator(".nav-links")
    .getByRole("button", {
      name: "Analytics",
      exact: true,
    })
    .click();

  await expect(
    page.getByRole("heading", {
      name: HEADING,
      exact: true,
    })
  ).toBeVisible();

  if (!options.delay && !options.failAnalytics) {
    await expect(
      page.getByRole("heading", {
        name: "Platform overview",
        exact: true,
      })
    ).toBeVisible();
  }

  return state;
}

function kpi(page, label) {
  return page.locator(
    ".public-analytics .aa-kpi-card"
  ).filter({
    has: page.getByText(label, { exact: true }),
  }).locator(".aa-kpi-value");
}

function chart(page, title) {
  return page.locator(
    ".public-analytics .aa-chart-card"
  ).filter({
    has: page.getByRole("heading", {
      name: title,
      exact: true,
    }),
  });
}

function filters(page) {
  const selects = page.locator(".pa-filters select");

  return {
    days: selects.nth(0),
    skill: selects.nth(1),
    location: selects.nth(2),
  };
}

async function resetFilters(page) {
  await page.locator(".pa-filters")
    .getByRole("button", {
      name: "Reset filters",
      exact: true,
    })
    .click();
}

// =========================================================
// PUBLIC ANALYTICS TEST SUITE
// =========================================================

test.describe("SkillPulse Public Analytics", () => {

  // 1. Navigation and access

  test("Analytics is available without login", async ({ page }) => {
    await openAnalytics(page);

    await expect(
      page.getByText("Public aggregated insights", {
        exact: true,
      })
    ).toBeVisible();

    expect(
      await page.evaluate(() =>
        localStorage.getItem("skillpulse_token")
      )
    ).toBeNull();
  });

  test("Analytics navigation is marked active", async ({ page }) => {
    await openAnalytics(page);

    await expect(
      page.locator(".nav-links").getByRole("button", {
        name: "Analytics",
        exact: true,
      })
    ).toHaveClass(/active/);
  });

  test("Can return to the homepage", async ({ page }) => {
    await openAnalytics(page);

    await page.locator(".nav-links")
      .getByRole("button", {
        name: "Home",
        exact: true,
      })
      .click();

    await expect(
      page.locator(".public-analytics")
    ).toHaveCount(0);
  });

  test("Can navigate back to Analytics", async ({ page }) => {
    await openAnalytics(page);

    const navigation = page.locator(".nav-links");

    await navigation.getByRole("button", {
      name: "Home",
      exact: true,
    }).click();

    await navigation.getByRole("button", {
      name: "Analytics",
      exact: true,
    }).click();

    await expect(
      kpi(page, "Historical job postings")
    ).toHaveText("8");
  });

  // 2. KPI rendering

  test("Platform KPIs display correct values", async ({ page }) => {
    await openAnalytics(page);

    await expect(
      kpi(page, "Verified workers")
    ).toHaveText("2");

    await expect(
      kpi(page, "Active contractors")
    ).toHaveText("2");

    await expect(
      kpi(page, "Completed jobs")
    ).toHaveText("4");

    await expect(
      kpi(page, "Current open jobs")
    ).toHaveText("2");
  });

  test("Historical demand KPIs are correct", async ({ page }) => {
    await openAnalytics(page);

    await expect(
      kpi(page, "Historical job postings")
    ).toHaveText("8");

    await expect(
      kpi(page, "Worker positions")
    ).toHaveText("12");

    await expect(
      kpi(page, "Completed jobs in selection")
    ).toHaveText("4");

    await expect(
      kpi(page, "Open jobs in selection")
    ).toHaveText("2");
  });

  test("Completion rate and average wage are correct", async ({ page }) => {
    await openAnalytics(page);

    await expect(
      kpi(page, "Completion rate")
    ).toHaveText(/50(?:\.0+)?%/);

    await expect(
      kpi(page, "Average offered wage")
    ).toContainText("837.5");
  });

  // 3. Filter behaviour

  test("Date range options are available", async ({ page }) => {
    await openAnalytics(page);

    const values = await filters(page).days
      .locator("option")
      .evaluateAll((options) =>
        options.map((option) => option.value)
      );

    expect(values).toEqual([
      "0", "7", "30", "90", "180", "365"
    ]);
  });

  test("Only eligible skills are listed", async ({ page }) => {
    await openAnalytics(page);

    const values = await filters(page).skill
      .locator("option")
      .allTextContents();

    expect(
      values.map((value) => value.trim())
    ).toEqual(["All skills", "Painter"]);
  });

  test("Only eligible locations are listed", async ({ page }) => {
    await openAnalytics(page);

    const values = await filters(page).location
      .locator("option")
      .allTextContents();

    expect(
      values.map((value) => value.trim())
    ).toEqual(["All locations", "Bengaluru"]);
  });

  test("Skill filter updates the dashboard", async ({ page }) => {
    const state = await openAnalytics(page);

    await filters(page).skill.selectOption("1");

    await expect(
      kpi(page, "Historical job postings")
    ).toHaveText("3");

    await expect(
      kpi(page, "Worker positions")
    ).toHaveText("6");

    expect(
      state.requests.at(-1).skill_id
    ).toBe("1");
  });

  test("Location filter updates the dashboard", async ({ page }) => {
    const state = await openAnalytics(page);

    await filters(page).location
      .selectOption("bengaluru");

    await expect(
      kpi(page, "Historical job postings")
    ).toHaveText("3");

    expect(
      state.requests.at(-1).location
    ).toBe("bengaluru");
  });

  test("Date filter updates the dashboard", async ({ page }) => {
    const state = await openAnalytics(page);

    await filters(page).days.selectOption("30");

    await expect(
      kpi(page, "Historical job postings")
    ).toHaveText("3");

    expect(
      state.requests.at(-1).days
    ).toBe("30");
  });

  test("Combined filters reach the API", async ({ page }) => {
    const state = await openAnalytics(page);

    await filters(page).days.selectOption("30");

    await expect(
      kpi(page, "Historical job postings")
    ).toHaveText("3");

    await filters(page).skill.selectOption("1");

    await expect.poll(() =>
      state.requests.at(-1)?.skill_id
    ).toBe("1");

    await filters(page).location
      .selectOption("bengaluru");

    await expect.poll(() =>
      state.requests.at(-1)
    ).toMatchObject({
      days: "30",
      skill_id: "1",
      location: "bengaluru",
    });

    await expect(
      kpi(page, "Historical job postings")
    ).toHaveText("3");
  });

  test("Reset filters restores original values", async ({ page }) => {
    await openAnalytics(page);

    await filters(page).skill.selectOption("1");

    await expect(
      kpi(page, "Historical job postings")
    ).toHaveText("3");

    await resetFilters(page);

    await expect(
      filters(page).days
    ).toHaveValue("0");

    await expect(
      filters(page).skill
    ).toHaveValue("");

    await expect(
      filters(page).location
    ).toHaveValue("");

    await expect(
      kpi(page, "Historical job postings")
    ).toHaveText("8");
  });

  test("Platform KPIs remain unchanged after filtering", async ({ page }) => {
    await openAnalytics(page);

    await filters(page).days.selectOption("30");

    await expect(
      kpi(page, "Historical job postings")
    ).toHaveText("3");

    await expect(
      kpi(page, "Verified workers")
    ).toHaveText("2");

    await expect(
      kpi(page, "Active contractors")
    ).toHaveText("2");
  });

  // 4. Insufficient-data behaviour

  test("Small cohorts display the privacy notice", async ({ page }) => {
    await openAnalytics(page);

    await filters(page).days.selectOption("7");

    const notice = page.locator(".pa-privacy-notice");

    await expect(notice).toBeVisible();

    await expect(notice).toContainText(
      "Insufficient publishable data"
    );

    await expect(notice).toContainText(
      /3\s+job postings from\s+2\s+distinct contractors/
    );
  });

  test("Suppressed KPIs do not display misleading zeros", async ({ page }) => {
    await openAnalytics(page);

    await filters(page).days.selectOption("7");

    await expect(
      page.locator(".pa-privacy-notice")
    ).toBeVisible();

    await expect(
      kpi(page, "Historical job postings")
    ).toHaveText("—");

    await expect(
      kpi(page, "Worker positions")
    ).toHaveText("—");
  });

  test("Detailed charts are hidden for suppressed cohorts", async ({ page }) => {
    await openAnalytics(page);

    await filters(page).days.selectOption("7");

    await expect(
      page.locator(".pa-privacy-notice")
    ).toBeVisible();

    await expect(
      page.getByRole("heading", {
        name: "Workforce market intelligence",
        exact: true,
      })
    ).toHaveCount(0);

    await expect(
      page.getByRole("heading", {
        name: "Offered wage intelligence",
        exact: true,
      })
    ).toHaveCount(0);
  });

  test("Privacy notice reset restores data", async ({ page }) => {
    await openAnalytics(page);

    await filters(page).days.selectOption("7");

    await page.locator(".pa-privacy-notice")
      .getByRole("button", {
        name: "Reset filters",
        exact: true,
      })
      .click();

    await expect(
      kpi(page, "Historical job postings")
    ).toHaveText("8");

    await expect(
      page.locator(".pa-privacy-notice")
    ).toHaveCount(0);
  });

  test("Empty platform is handled gracefully", async ({ page }) => {
    await openAnalytics(page, { empty: true });

    await expect(
      kpi(page, "Verified workers")
    ).toHaveText("0");

    await expect(
      kpi(page, "Active contractors")
    ).toHaveText("0");

    await expect(
      page.locator(".pa-privacy-notice")
    ).toBeVisible();
  });

  // 5. Charts and tables

  test("Monthly posting chart renders", async ({ page }) => {
    await openAnalytics(page);

    await expect(
      chart(page, "Monthly job posting trends")
        .locator("svg.recharts-surface").first()
    ).toBeVisible();
  });

  test("Single-month posting chart renders", async ({ page }) => {
    await openAnalytics(page, { singleMonth: true });

    await expect(
      chart(page, "Monthly job posting trends")
        .locator("svg.recharts-surface").first()
    ).toBeVisible();
  });

  test("Skill and location demand charts render", async ({ page }) => {
    await openAnalytics(page);

    for (const title of [
      "Skill-wise workforce demand",
      "Location-wise workforce demand",
    ]) {
      await expect(
        chart(page, title)
          .locator("svg.recharts-surface").first()
      ).toBeVisible();
    }
  });

  test("Empty completed-work chart displays explanation", async ({ page }) => {
    await openAnalytics(page);

    await expect(
      chart(page, "Completed work trends")
    ).toContainText("Insufficient publishable data");
  });

  test("Completed-work chart renders when data exists", async ({ page }) => {
    await openAnalytics(page, {
      completedTrend: true,
    });

    await expect(
      chart(page, "Completed work trends")
        .locator("svg.recharts-surface").first()
    ).toBeVisible();
  });

  test("Wage comparison chart renders", async ({ page }) => {
    await openAnalytics(page);

    await expect(
      chart(page, "Average offered wage by skill")
        .locator("svg.recharts-surface").first()
    ).toBeVisible();
  });

  test("Wage table contains only publishable skill records", async ({ page }) => {
    await openAnalytics(page);

    const rows = page.locator(".pa-table tbody tr");

    await expect(rows).toHaveCount(1);

    await expect(rows.first()).toContainText("Painter");

    await expect(
      rows.first().locator("td").nth(1)
    ).toContainText("700");

    await expect(
      rows.first().locator("td").nth(2)
    ).toHaveText("3");
  });

  // 6. Refresh and loading

  test("Refresh requests analytics again", async ({ page }) => {
    const state = await openAnalytics(page);

    const before = state.requests.length;

    await page.getByRole("button", {
      name: "Refresh",
      exact: true,
    }).click();

    await expect.poll(() =>
      state.requests.length
    ).toBeGreaterThan(before);

    await expect(
      kpi(page, "Historical job postings")
    ).toHaveText("8");
  });

  test("Loading state disables export", async ({ page }) => {
    await openAnalytics(page, { delay: 1500 });

    await expect(
      page.getByText("Loading workforce insights...", {
        exact: true,
      })
    ).toBeVisible();

    await expect(
      page.getByRole("button", {
        name: "Export CSV",
        exact: true,
      })
    ).toBeDisabled();

    await expect(
      kpi(page, "Historical job postings")
    ).toHaveText("8");
  });

  test("API error is displayed safely", async ({ page }) => {
    await openAnalytics(page, {
      failAnalytics: true,
    });

    await expect(
      page.locator(".pa-error")
    ).toContainText("Unable to load analytics");

    await expect(
      page.getByRole("button", {
        name: "Export CSV",
        exact: true,
      })
    ).toBeDisabled();
  });

  test("Retry recovers from an API error", async ({ page }) => {
    const state = await openAnalytics(page, {
      failAnalytics: true,
    });

    await expect(
      page.locator(".pa-error")
    ).toBeVisible();

    state.failAnalytics = false;

    await page.getByRole("button", {
      name: "Try again",
      exact: true,
    }).click();

    await expect(
      kpi(page, "Historical job postings")
    ).toHaveText("8");

    await expect(
      page.locator(".pa-error")
    ).toHaveCount(0);
  });

  // 7. CSV export

  test("CSV export downloads a correctly named file", async ({ page }) => {
    await openAnalytics(page);

    const downloadPromise = page.waitForEvent("download");

    await page.getByRole("button", {
      name: "Export CSV",
      exact: true,
    }).click();

    const download = await downloadPromise;

    expect(
      download.suggestedFilename()
    ).toMatch(
      /^SkillPulse_Public_Analytics_\d{4}-\d{2}-\d{2}\.csv$/
    );

    expect(await download.failure()).toBeNull();
  });

  test("CSV contains analytics sections and reporting notes", async ({ page }) => {
    await openAnalytics(page);

    const downloadPromise = page.waitForEvent("download");

    await page.getByRole("button", {
      name: "Export CSV",
      exact: true,
    }).click();

    const download = await downloadPromise;

    const csv = await readFile(
      await download.path(),
      "utf8"
    );

    for (const text of [
      "SkillPulse Public Analytics",
      "Platform overview",
      "Filtered job statistics",
      "Skill demand",
      "Location demand",
      "Offered wage analysis",
      "Public reporting thresholds",
      "Offered wages are not verified payments.",
    ]) {
      expect(csv).toContain(text);
    }
  });

  test("CSV neutralises spreadsheet formulas", async ({ page }) => {
    await openAnalytics(page, {
      formulaText: true,
    });

    const downloadPromise = page.waitForEvent("download");

    await page.getByRole("button", {
      name: "Export CSV",
      exact: true,
    }).click();

    const download = await downloadPromise;

    const csv = await readFile(
      await download.path(),
      "utf8"
    );

    expect(csv).toContain("\"'=TEST\"");
    expect(csv).not.toContain('"=TEST"');
  });

  // 8. Responsive layout and interpretation

  test("Analytics remains usable at mobile width", async ({ page }) => {
    await openAnalytics(page);

    await page.setViewportSize({
      width: 390,
      height: 844,
    });

    await expect(
      page.getByRole("heading", {
        name: HEADING,
        exact: true,
      })
    ).toBeVisible();

    await expect(
      filters(page).days
    ).toBeVisible();

    await expect(
      kpi(page, "Historical job postings")
    ).toBeVisible();

    await expect(
      page.getByRole("button", {
        name: "Export CSV",
        exact: true,
      })
    ).toBeVisible();
  });

  test("Data interpretation and wage disclaimers are visible", async ({ page }) => {
    await openAnalytics(page);

    const information = page.locator(".pa-information");

    await expect(information).toBeVisible();

    for (const title of [
      "Historical demand",
      "Offered wages",
      "Public reporting thresholds",
      "Trend interpretation",
    ]) {
      await expect(
        information.getByRole("heading", {
          name: title,
          exact: true,
        })
      ).toBeVisible();
    }

    await expect(information).toContainText(
      "not currently unfilled vacancies"
    );

    await expect(information).toContainText(
      "verified payments"
    );
  });
});