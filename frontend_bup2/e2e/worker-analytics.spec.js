import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

// =========================================================
// MOCK WORKER ACCOUNT
// =========================================================

const worker = {
  id: 1,
  email: "worker@example.com",
  role: "worker",
  is_active: true,
  full_name: "Test Worker",
};

const profile = {
  id: 1,
  user_id: 1,
  full_name: "Test Worker",
  phone: "9999999999",
  area_text: "Bengaluru",
  latitude: 12.9716,
  longitude: 77.5946,
  expected_wage: 600,
  experience_years: 3,
  verification_status: "verified",
  reliability_score: 0.85,
  average_rating: 5,
  jobs_accepted: 5,
  jobs_completed: 3,
  jobs_cancelled: 1,
  skills: [{ id: 1, name: "Painter" }],
};

// =========================================================
// MOCK ANALYTICS RECORDS
// =========================================================

const records = [
  {
    skill_id: 1,
    skill: "Painter",
    location: "bengaluru",
    wage: 500,
    status: "PENDING",
    score: 80,
    age: 1,
    month: "2026-12",
  },
  {
    skill_id: 1,
    skill: "Painter",
    location: "bengaluru",
    wage: 700,
    status: "COMPLETED",
    score: 90,
    age: 2,
    month: "2026-11",
    rating: 5,
  },
  {
    skill_id: 2,
    skill: "Plumber",
    location: "mysuru",
    wage: 900,
    status: "CANCELLED",
    score: 60,
    age: 60,
    month: "2026-10",
  },
  {
    skill_id: 1,
    skill: "Painter",
    location: "bengaluru",
    wage: 800,
    status: "CONFIRMED",
    score: 90,
    age: 3,
    month: "2026-11",
  },
];

const applicationStatuses = [
  "PENDING",
  "SELECTED",
  "REJECTED",
  "CONFIRMED",
  "COMPLETED",
  "CANCELLED",
];

const invitationStatuses = [
  "PENDING",
  "ACCEPTED",
  "REJECTED",
  "EXPIRED",
  "CANCELLED",
];

const invitations = [
  {
    skill_id: 1,
    location: "bengaluru",
    status: "ACCEPTED",
    age: 2,
  },
  {
    skill_id: 1,
    location: "bengaluru",
    status: "PENDING",
    age: 0,
  },
];

function average(values) {
  return values.length
    ? Number(
        (
          values.reduce((a, b) => a + b, 0) /
          values.length
        ).toFixed(2)
      )
    : null;
}

function percentage(numerator, denominator) {
  return denominator
    ? Number(
        ((numerator / denominator) * 100).toFixed(2)
      )
    : null;
}

function successful(record) {
  return [
    "SELECTED",
    "CONFIRMED",
    "COMPLETED",
  ].includes(record.status);
}

function distribution(items, statuses) {
  return statuses.map((status) => ({
    status,
    count: items.filter(
      (item) => item.status === status
    ).length,
  }));
}

// =========================================================
// BUILD FILTERED ANALYTICS RESPONSE
// =========================================================

function buildAnalytics(url, options = {}) {
  const days = Number(
    url.searchParams.get("days") || 0
  );

  const skillId = Number(
    url.searchParams.get("skill_id") || 0
  );

  const location = (
    url.searchParams.get("location") || ""
  ).toLowerCase();

  function matches(record) {
    return (
      (!days || record.age <= days) &&
      (!skillId || record.skill_id === skillId) &&
      (!location || record.location === location)
    );
  }

  const applications = options.empty
    ? []
    : records.filter(matches);

  const filteredInvitations = options.empty
    ? []
    : invitations.filter(matches);

  const count = (status) =>
    applications.filter(
      (record) => record.status === status
    ).length;

  const completed = applications.filter(
    (record) => record.status === "COMPLETED"
  );

  const successfulApplications =
    applications.filter(successful);

  const wages = applications.map(
    (record) => record.wage
  );

  const ratings = applications
    .map((record) => record.rating)
    .filter((rating) => rating != null);

  const total = applications.length;

  const skillAnalysis = [
    ...new Set(
      applications.map((record) => record.skill)
    ),
  ].map((skill) => {
    const items = applications.filter(
      (record) => record.skill === skill
    );

    const finished = items.filter(
      (record) => record.status === "COMPLETED"
    );

    return {
      skill,
      applications: items.length,
      successful_applications:
        items.filter(successful).length,
      completed_assignments: finished.length,
      average_offered_wage: average(
        items.map((record) => record.wage)
      ),
      estimated_earnings: finished.reduce(
        (sum, record) => sum + record.wage,
        0
      ),
    };
  });

  const locationAnalysis = [
    ...new Set(
      applications.map(
        (record) => record.location
      )
    ),
  ].map((location) => {
    const items = applications.filter(
      (record) => record.location === location
    );

    return {
      location,
      applications: items.length,
      completed_assignments: items.filter(
        (record) => record.status === "COMPLETED"
      ).length,
    };
  });

  function monthlyTrends(items, key) {
    const months = {};

    for (const item of items) {
      const month = options.singleMonth
        ? "2026-11"
        : item.month;

      months[month] = (months[month] || 0) + 1;
    }

    return Object.keys(months)
      .sort()
      .map((month) => ({
        month,
        [key]: months[month],
      }));
  }

  const availabilityRecords = options.empty
    ? []
    : [
        { age: 0, available: true },
        { age: 1, available: false },
        { age: 6, available: true },
        { age: 7, available: true },
        { age: 60, available: false },
      ].filter(
        (record) => !days || record.age < days
      );

  const availableDays =
    availabilityRecords.filter(
      (record) => record.available
    ).length;

  const unavailableDays =
    availabilityRecords.length - availableDays;

  const acceptedInvitations =
    filteredInvitations.filter(
      (record) => record.status === "ACCEPTED"
    ).length;

  const pendingInvitations =
    filteredInvitations.filter(
      (record) => record.status === "PENDING"
    ).length;

  return {
    profile_kpis: {
      verification_status: "verified",
      experience_years: 3,
      expected_wage: 600,
      reliability_score: 85,
      registered_skills: 1,
      skills: ["Painter"],
      lifetime_jobs_accepted: 5,
      lifetime_jobs_completed: 3,
      lifetime_jobs_cancelled: 1,
    },

    application_kpis: {
      total_applications: total,
      pending_applications: count("PENDING"),
      selected_applications: count("SELECTED"),
      confirmed_assignments: count("CONFIRMED"),
      active_assignments:
        count("SELECTED") + count("CONFIRMED"),
      completed_assignments: completed.length,
      rejected_applications: count("REJECTED"),
      cancelled_applications: count("CANCELLED"),
      successful_applications:
        successfulApplications.length,
      selection_rate: percentage(
        successfulApplications.length,
        total
      ),
      completion_rate: percentage(
        completed.length,
        total
      ),
      average_match_score: average(
        applications.map(
          (record) => record.score
        )
      ),
    },

    wage_kpis: {
      average_offered_wage: average(wages),
      minimum_offered_wage: wages.length
        ? Math.min(...wages)
        : null,
      maximum_offered_wage: wages.length
        ? Math.max(...wages)
        : null,
      average_completed_job_wage: average(
        completed.map(
          (record) => record.wage
        )
      ),
      estimated_completed_earnings:
        completed.reduce(
          (sum, record) => sum + record.wage,
          0
        ),
    },

    rating_kpis: {
      average_rating: average(ratings),
      total_ratings: ratings.length,
      five_star_ratings: ratings.filter(
        (rating) => rating === 5
      ).length,
    },

    availability_kpis: {
      recorded_days: availabilityRecords.length,
      available_days: availableDays,
      unavailable_days: unavailableDays,
      availability_rate: percentage(
        availableDays,
        availabilityRecords.length
      ),
      tomorrow_available: options.empty
        ? null
        : true,
    },

    replacement_kpis: {
      total_invitations:
        filteredInvitations.length,
      accepted_invitations:
        acceptedInvitations,
      pending_invitations:
        pendingInvitations,
      rejected_invitations: 0,
      expired_invitations: 0,
      cancelled_invitations: 0,
      acceptance_rate: percentage(
        acceptedInvitations,
        filteredInvitations.length
      ),
    },

    application_distribution: distribution(
      applications,
      applicationStatuses
    ),

    skill_analysis: skillAnalysis,

    location_analysis: locationAnalysis,

    application_trends: monthlyTrends(
      applications,
      "applications"
    ),

    completed_work_trends: monthlyTrends(
      completed,
      "completed_assignments"
    ),

    rating_distribution: [1, 2, 3, 4, 5].map(
      (rating) => ({
        rating,
        count: ratings.filter(
          (value) => value === rating
        ).length,
      })
    ),

    availability_distribution: [
      {
        status: "AVAILABLE",
        count: availableDays,
      },
      {
        status: "UNAVAILABLE",
        count: unavailableDays,
      },
    ],

    replacement_distribution: distribution(
      filteredInvitations,
      invitationStatuses
    ),

    filters: {
      days,
      skill_id: skillId || null,
      location: location || null,
      available_skills: options.empty
        ? []
        : [
            { id: 1, name: "Painter" },
            { id: 2, name: "Plumber" },
          ],
      available_locations: options.empty
        ? []
        : ["bengaluru", "mysuru"],
    },
  };
}

// =========================================================
// API MOCKING
// =========================================================

async function mockApi(page, options = {}) {
  const state = {
    analyticsRequests: 0,
    queries: [],
    failAnalytics: options.failAnalytics || false,
  };

  await page.route("**/api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;

    const json = (body, status = 200) =>
      route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });

    if (path === "/api/auth/login") {
      return json({
        access_token: "mock-worker-token",
        user: worker,
      });
    }

    if (path === "/api/auth/me") {
      return json({ user: worker });
    }

    if (path === "/api/worker/analytics") {
      state.analyticsRequests += 1;

      state.queries.push(
        Object.fromEntries(
          url.searchParams.entries()
        )
      );

      if (options.delay) {
        await new Promise((resolve) =>
          setTimeout(resolve, options.delay)
        );
      }

      if (state.failAnalytics) {
        return json(
          {
            error:
              "Unable to load worker analytics",
          },
          500
        );
      }

      return json(buildAnalytics(url, options));
    }

    if (path === "/api/worker/profile") {
      return json({ profile });
    }

    if (path === "/api/worker/dashboard-stats") {
      return json({
        accepted_jobs: 1,
        completed_jobs: 3,
        available_jobs: 5,
        average_rating: 5,
        reliability_score: 0.85,
      });
    }

    if (path === "/api/worker/jobs/recommended") {
      return json({
        jobs: [],
        recommended_jobs: [],
      });
    }

    if (path === "/api/worker/applications") {
      return json({ applications: [] });
    }

    if (
      path ===
      "/api/worker/replacement-invitations"
    ) {
      return json({ invitations: [] });
    }

    if (path === "/api/worker/availability") {
      return json({
        available_date:
          url.searchParams.get("available_date"),
        is_available: true,
        availability: {
          is_available: true,
        },
      });
    }

    if (path === "/api/notifications") {
      return json({
        notifications: [],
        unread_count: 0,
      });
    }

    if (path === "/api/skills") {
      return json({
        skills: [
          { id: 1, name: "Painter" },
          { id: 2, name: "Plumber" },
        ],
      });
    }

    if (path === "/api/stats") {
      return json({
        verified_workers: 6,
        active_contractors: 4,
        completed_jobs: 3,
        average_rating: 4.4,
      });
    }

    if (path === "/api/jobs") {
      return json({ jobs: [] });
    }

    if (path === "/api/health") {
      return json({ status: "ok" });
    }

    if (path.startsWith("/api/worker-photos/")) {
      return json({ error: "No photo" }, 404);
    }

    return json(
      { error: `Unmocked endpoint: ${path}` },
      404
    );
  });

  return state;
}

// =========================================================
// NAVIGATION HELPERS
// =========================================================

async function openDashboard(page, options = {}) {
  const state = await mockApi(page, options);

  await page.addInitScript(() => {
    localStorage.setItem(
      "skillpulse_token",
      "mock-worker-token"
    );
  });

  await page.goto("/");

  await expect(
    page.getByRole("button", {
      name: "Work Management",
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
      name: "My Performance Analytics",
      exact: true,
    })
  ).toBeVisible();

  if (!options.failAnalytics && !options.delay) {
    await expect(
      kpi(page, "Reliability score")
    ).toBeVisible();
  }

  return state;
}

function kpi(page, label) {
  return page
    .locator(".worker-analytics .aa-kpi-card")
    .filter({
      has: page.getByText(label, { exact: true }),
    })
    .locator(".aa-kpi-value");
}

function dateFilter(page) {
  return page.locator(".wa-filters select").nth(0);
}

function skillFilter(page) {
  return page.locator(".wa-filters select").nth(1);
}

function locationFilter(page) {
  return page.locator(".wa-filters select").nth(2);
}

function chart(page, title) {
  return page
    .locator(".worker-analytics .aa-chart-card")
    .filter({
      has: page.getByRole("heading", {
        name: title,
        exact: true,
      }),
    });
}

// =========================================================
// 1. DASHBOARD NAVIGATION
// =========================================================

test("worker dashboard opens normally", async ({
  page,
}) => {
  await openDashboard(page);

  await expect(
    page.getByRole("button", {
      name: "Analytics Dashboard",
      exact: true,
    })
  ).toBeVisible();

  await expect(
    page.locator(".worker-analytics")
  ).toHaveCount(0);
});

test("worker analytics opens successfully", async ({
  page,
}) => {
  await openAnalytics(page);

  await expect(
    page.locator(".worker-analytics")
  ).toBeVisible();
});

test("worker can return to work management", async ({
  page,
}) => {
  await openAnalytics(page);

  await page.getByRole("button", {
    name: "Work Management",
    exact: true,
  }).click();

  await expect(
    page.locator(".worker-analytics")
  ).toHaveCount(0);

  await expect(
    page.getByRole("button", {
      name: "Work Management",
      exact: true,
    })
  ).toHaveAttribute("aria-pressed", "true");
});

// =========================================================
// 2. PROFILE AND APPLICATION KPIs
// =========================================================

test("profile analytics displays correct values", async ({
  page,
}) => {
  await openAnalytics(page);

  await expect(
    kpi(page, "Reliability score")
  ).toHaveText("85%");

  await expect(
    kpi(page, "Expected daily wage")
  ).toContainText("600");

  await expect(
    kpi(page, "Experience")
  ).toContainText("3 years");

  await expect(
    kpi(page, "Lifetime accepted jobs")
  ).toHaveText("5");

  await expect(
    kpi(page, "Lifetime completed jobs")
  ).toHaveText("3");

  await expect(
    kpi(page, "Verification status")
  ).toHaveText(/verified/i);
});

test("application performance KPIs are accurate", async ({
  page,
}) => {
  await openAnalytics(page);

  await expect(
    kpi(page, "Total applications")
  ).toHaveText("4");

  await expect(
    kpi(page, "Active assignments")
  ).toHaveText("1");

  await expect(
    kpi(page, "Completed assignments")
  ).toHaveText("1");

  await expect(
    kpi(page, "Selection rate")
  ).toHaveText("50%");

  await expect(
    kpi(page, "Completion rate")
  ).toHaveText("25%");

  await expect(
    kpi(page, "Average match score")
  ).toHaveText("80");
});

// =========================================================
// 3. FILTERS
// =========================================================

test("date filter updates application analytics", async ({
  page,
}) => {
  const state = await openAnalytics(page);

  await dateFilter(page).selectOption("7");

  await expect(
    kpi(page, "Total applications")
  ).toHaveText("3");

  await expect.poll(
    () => state.queries.at(-1)?.days
  ).toBe("7");
});

test("skill filter updates analytics", async ({
  page,
}) => {
  const state = await openAnalytics(page);

  await skillFilter(page).selectOption("2");

  await expect(
    kpi(page, "Total applications")
  ).toHaveText("1");

  await expect.poll(
    () => state.queries.at(-1)?.skill_id
  ).toBe("2");
});

test("location filter updates analytics", async ({
  page,
}) => {
  const state = await openAnalytics(page);

  await locationFilter(page).selectOption("mysuru");

  await expect(
    kpi(page, "Total applications")
  ).toHaveText("1");

  await expect.poll(
    () => state.queries.at(-1)?.location
  ).toBe("mysuru");
});

test("combined filters are submitted correctly", async ({
  page,
}) => {
  const state = await openAnalytics(page);

  await dateFilter(page).selectOption("7");

  await expect(
    kpi(page, "Total applications")
  ).toHaveText("3");

  await skillFilter(page).selectOption("1");

  await expect(
    kpi(page, "Total applications")
  ).toHaveText("3");

  await locationFilter(page).selectOption(
    "bengaluru"
  );

  await expect.poll(
    () => state.queries.at(-1)
  ).toEqual({
    days: "7",
    skill_id: "1",
    location: "bengaluru",
  });

  await expect(
    kpi(page, "Total applications")
  ).toHaveText("3");
});

test("reset restores all analytics filters", async ({
  page,
}) => {
  await openAnalytics(page);

  await skillFilter(page).selectOption("2");

  await expect(
    kpi(page, "Total applications")
  ).toHaveText("1");

  await page
    .locator(".wa-filters .wa-reset-button")
    .click();

  await expect(dateFilter(page)).toHaveValue("0");

  await expect(skillFilter(page)).toHaveValue("");

  await expect(locationFilter(page)).toHaveValue("");

  await expect(
    kpi(page, "Total applications")
  ).toHaveText("4");
});

test("profile KPIs remain independent of filters", async ({
  page,
}) => {
  await openAnalytics(page);

  await skillFilter(page).selectOption("2");

  await expect(
    kpi(page, "Total applications")
  ).toHaveText("1");

  await expect(
    kpi(page, "Reliability score")
  ).toHaveText("85%");

  await expect(
    kpi(page, "Lifetime completed jobs")
  ).toHaveText("3");
});

// =========================================================
// 4. EMPTY STATES
// =========================================================

test("unmatched filters display an empty state", async ({
  page,
}) => {
  await openAnalytics(page);

  await dateFilter(page).selectOption("7");

  await expect(
    kpi(page, "Total applications")
  ).toHaveText("3");

  await skillFilter(page).selectOption("2");

  await expect(
    kpi(page, "Total applications")
  ).toHaveText("0");

  await expect(
    page.getByText(
      "No matching application records",
      { exact: true }
    )
  ).toBeVisible();
});

test("worker with no history renders safely", async ({
  page,
}) => {
  await openAnalytics(page, { empty: true });

  await expect(
    kpi(page, "Total applications")
  ).toHaveText("0");

  await expect(
    kpi(page, "Total ratings")
  ).toHaveText("0");

  await expect(
    kpi(page, "Recorded days")
  ).toHaveText("0");

  await expect(
    kpi(page, "Tomorrow's availability")
  ).toHaveText("Not recorded");

  await expect(
    kpi(page, "Total invitations")
  ).toHaveText("0");
});

// =========================================================
// 5. WAGE AND RATING ANALYTICS
// =========================================================

test("wage and estimated earnings are displayed", async ({
  page,
}) => {
  await openAnalytics(page);

  await expect(
    kpi(page, "Average offered wage")
  ).toContainText("725");

  await expect(
    kpi(page, "Estimated completed earnings")
  ).toContainText("700");

  await expect(
    kpi(page, "Average completed job wage")
  ).toContainText("700");
});

test("worker rating analytics is accurate", async ({
  page,
}) => {
  await openAnalytics(page);

  await expect(
    kpi(page, "Average rating")
  ).toContainText("5");

  await expect(
    kpi(page, "Total ratings")
  ).toHaveText("1");

  await expect(
    kpi(page, "Five-star ratings")
  ).toHaveText("1");
});

// =========================================================
// 6. AVAILABILITY AND REPLACEMENT
// =========================================================

test("availability KPIs display historical data", async ({
  page,
}) => {
  await openAnalytics(page);

  await expect(
    kpi(page, "Recorded days")
  ).toHaveText("5");

  await expect(
    kpi(page, "Availability rate")
  ).toHaveText("60%");

  await expect(
    kpi(page, "Tomorrow's availability")
  ).toHaveText("Available");
});

test("availability responds to date filters", async ({
  page,
}) => {
  await openAnalytics(page);

  await dateFilter(page).selectOption("7");

  await expect(
    kpi(page, "Recorded days")
  ).toHaveText("3");

  await expect(
    kpi(page, "Availability rate")
  ).toHaveText("66.67%");
});

test("availability ignores job skill filters", async ({
  page,
}) => {
  await openAnalytics(page);

  await skillFilter(page).selectOption("2");

  await expect(
    kpi(page, "Total applications")
  ).toHaveText("1");

  await expect(
    kpi(page, "Recorded days")
  ).toHaveText("5");

  await expect(
    kpi(page, "Availability rate")
  ).toHaveText("60%");
});

test("replacement analytics displays correct counts", async ({
  page,
}) => {
  await openAnalytics(page);

  await expect(
    kpi(page, "Total invitations")
  ).toHaveText("2");

  await expect(
    kpi(page, "Accepted invitations")
  ).toHaveText("1");

  await expect(
    kpi(page, "Acceptance rate")
  ).toHaveText("50%");
});

// =========================================================
// 7. CHARTS
// =========================================================

test("analytics charts render with populated data", async ({
  page,
}) => {
  await openAnalytics(page);

  const titles = [
    "Application outcomes",
    "Monthly application activity",
    "Completed work trends",
    "Skill-wise performance",
    "Location-wise performance",
    "Skill-wise offered wages",
    "Availability distribution",
    "Replacement invitation outcomes",
  ];

  for (const title of titles) {
    const card = chart(page, title);

    await expect(card).toBeVisible();

    await expect(
      card.locator("svg.recharts-surface").first()
    ).toBeVisible();
  }
});

test("single-month application chart renders", async ({
  page,
}) => {
  await openAnalytics(page, {
    singleMonth: true,
  });

  const card = chart(
    page,
    "Monthly application activity"
  );

  await expect(card).toBeVisible();

  await expect(
    card.locator("svg.recharts-surface").first()
  ).toBeVisible();

  await expect(
    kpi(page, "Total applications")
  ).toHaveText("4");
});

test("detailed skill analysis is available", async ({
  page,
}) => {
  await openAnalytics(page);

  const card = chart(
    page,
    "Detailed skill analysis"
  );

  await expect(card).toBeVisible();

  await expect(
    card.getByText("Painter", { exact: true })
  ).toBeVisible();

  await expect(
    card.getByText("Plumber", { exact: true })
  ).toBeVisible();
});

// =========================================================
// 8. CSV EXPORT
// =========================================================

test("worker analytics CSV exports successfully", async ({
  page,
}) => {
  await openAnalytics(page);

  const downloadPromise =
    page.waitForEvent("download");

  await page.getByRole("button", {
    name: /export csv/i,
  }).click();

  const download = await downloadPromise;

  expect(
    download.suggestedFilename()
  ).toMatch(
    /^SkillPulse_Worker_Analytics_.*\.csv$/
  );

  const path = await download.path();

  expect(path).toBeTruthy();

  const content = await readFile(path, "utf8");

  expect(content.length).toBeGreaterThan(100);

  expect(content).toMatch(/Painter/i);

  expect(content).toMatch(/Plumber/i);

  expect(content).toContain("700");
});

// =========================================================
// 9. REFRESH AND ERROR HANDLING
// =========================================================

test("refresh fetches fresh analytics data", async ({
  page,
}) => {
  const state = await openAnalytics(page);

  const previous = state.analyticsRequests;

  await page.getByRole("button", {
    name: /refresh/i,
  }).click();

  await expect.poll(
    () => state.analyticsRequests
  ).toBeGreaterThan(previous);

  await expect(
    kpi(page, "Total applications")
  ).toHaveText("4");
});

test("analytics error can recover through retry", async ({
  page,
}) => {
  const state = await openAnalytics(page, {
    failAnalytics: true,
  });

  await expect(
    page.getByText(
      "Unable to load worker analytics",
      { exact: false }
    ).first()
  ).toBeVisible();

  state.failAnalytics = false;

  await page.getByRole("button", {
    name: /retry|try again/i,
  }).click();

  await expect(
    kpi(page, "Total applications")
  ).toHaveText("4");
});

test("loading state resolves successfully", async ({
  page,
}) => {
  await openAnalytics(page, {
    delay: 1200,
  });

  await expect(
    page.getByRole("button", {
      name: /export csv/i,
    })
  ).toBeDisabled();

  await expect(
    kpi(page, "Total applications")
  ).toHaveText("4");

  await expect(
    page.getByRole("button", {
      name: /export csv/i,
    })
  ).toBeEnabled();
});

// =========================================================
// 10. MOBILE RESPONSIVENESS
// =========================================================

test("worker analytics is accessible on mobile", async ({
  page,
}) => {
  await page.setViewportSize({
    width: 390,
    height: 844,
  });

  await openAnalytics(page);

  await expect(
    page.getByRole("heading", {
      name: "My Performance Analytics",
      exact: true,
    })
  ).toBeVisible();

  await expect(
    kpi(page, "Reliability score")
  ).toBeVisible();

  await expect(
    dateFilter(page)
  ).toBeVisible();

  await expect(
    skillFilter(page)
  ).toBeVisible();

  await expect(
    locationFilter(page)
  ).toBeVisible();

  await expect(
    page.getByRole("button", {
      name: /export csv/i,
    })
  ).toBeVisible();
});