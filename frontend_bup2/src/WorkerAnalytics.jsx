import { useEffect, useState } from "react";

import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";

import { api } from "./services/api";

import {
  COLORS,
  tooltipStyle,
  formatNumber,
  formatPercent,
  formatCurrency,
  formatStatus,
  formatMonth,
  KpiCard,
  ChartCard,
  EmptyChart,
  DistributionChart,
} from "./AdminAnalytics";

import "./AdminAnalytics.css";
import "./WorkerAnalytics.css";

// =========================================================
// REUSABLE WORKER ANALYTICS COMPONENTS
// =========================================================

function WorkerIcon({ type }) {
  const paths = {
    shield: (
      <>
        <path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" />
        <path d="m9 12 2 2 4-4" />
      </>
    ),
    wallet: (
      <>
        <rect x="3" y="5" width="18" height="15" rx="2" />
        <path d="M21 10h-6a3 3 0 0 0 0 6h6" />
        <path d="M16 13h.01" />
      </>
    ),
    briefcase: (
      <>
        <rect x="3" y="7" width="18" height="14" rx="2" />
        <path d="M8 7V4h8v3M3 13h18" />
      </>
    ),
    check: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="m8 12 3 3 5-6" />
      </>
    ),
    clipboard: (
      <>
        <rect x="5" y="5" width="14" height="16" rx="2" />
        <rect x="9" y="3" width="6" height="4" rx="1" />
        <path d="M9 12h6M9 16h6" />
      </>
    ),
    target: (
      <>
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="5" />
        <circle cx="12" cy="12" r="1" />
      </>
    ),
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3 2" />
      </>
    ),
    star: (
      <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9Z" />
    ),
    calendar: (
      <>
        <rect x="3" y="5" width="18" height="16" rx="2" />
        <path d="M7 3v4M17 3v4M3 10h18" />
      </>
    ),
    activity: (
      <path d="M2 12h5l3-8 4 16 3-8h5" />
    ),
    refresh: (
      <>
        <path d="M20 7v5h-5M4 17v-5h5" />
        <path d="M5 9a8 8 0 0 1 13-4l2 3M19 15a8 8 0 0 1-13 4l-2-3" />
      </>
    ),
    download: (
      <>
        <path d="M12 3v12m-5-5 5 5 5-5" />
        <path d="M4 16v5h16v-5" />
      </>
    ),
  };

  return (
    <svg
      width="21"
      height="21"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {paths[type] || paths.activity}
    </svg>
  );
}

function WorkerKpi({
  label,
  value,
  description,
  icon,
}) {
  return (
    <KpiCard
      label={label}
      value={value}
      description={description}
      symbol={<WorkerIcon type={icon} />}
    />
  );
}

function SummaryRow({ label, value }) {
  return (
    <div className="wa-summary-row">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function TrendChart({
  data,
  dataKey,
  label,
  color = COLORS.orange,
}) {
  if (!data?.length) {
    return <EmptyChart />;
  }

  const chartData = data.map((item) => ({
    ...item,
    monthLabel: formatMonth(item.month),
  }));

  return (
    <div className="aa-chart-container">
      <ResponsiveContainer width="100%" height={280}>
        <AreaChart
          data={chartData}
          margin={{
            top: 15,
            right: 20,
            left: 0,
            bottom: 5,
          }}
        >
          <CartesianGrid
            stroke={COLORS.grid}
            strokeDasharray="4 4"
            vertical={false}
          />

          <XAxis
            dataKey="monthLabel"
            tickLine={false}
            axisLine={false}
          />

          <YAxis
            allowDecimals={false}
            tickLine={false}
            axisLine={false}
          />

          <Tooltip contentStyle={tooltipStyle} />

          <Area
            type="monotone"
            dataKey={dataKey}
            name={label}
            stroke={color}
            fill={color}
            fillOpacity={0.15}
            strokeWidth={3}
            dot={{ r: 4 }}
            activeDot={{ r: 6 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function PerformanceChart({
  data,
  categoryKey,
  showSuccessful = false,
}) {
  if (!data?.length) {
    return <EmptyChart />;
  }

  return (
    <div className="aa-chart-container">
      <ResponsiveContainer
        width="100%"
        height={Math.max(260, data.length * 65)}
      >
        <BarChart
          data={data}
          layout="vertical"
          margin={{
            top: 10,
            right: 15,
            left: 5,
            bottom: 5,
          }}
        >
          <CartesianGrid
            stroke={COLORS.grid}
            strokeDasharray="4 4"
            horizontal={false}
          />

          <XAxis
            type="number"
            allowDecimals={false}
            axisLine={false}
            tickLine={false}
          />

          <YAxis
            type="category"
            dataKey={categoryKey}
            width={110}
            axisLine={false}
            tickLine={false}
          />

          <Tooltip contentStyle={tooltipStyle} />

          <Legend />

          <Bar
            dataKey="applications"
            name="Applications"
            fill={COLORS.black}
            radius={[0, 5, 5, 0]}
          />

          {showSuccessful && (
            <Bar
              dataKey="successful_applications"
              name="Successful"
              fill={COLORS.lightOrange}
              radius={[0, 5, 5, 0]}
            />
          )}

          <Bar
            dataKey="completed_assignments"
            name="Completed"
            fill={COLORS.orange}
            radius={[0, 5, 5, 0]}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

// =========================================================
// MAIN WORKER ANALYTICS COMPONENT
// =========================================================

export default function WorkerAnalytics() {
  const [data, setData] = useState(null);

  const [days, setDays] = useState("0");
  const [skillId, setSkillId] = useState("");
  const [location, setLocation] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [refreshKey, setRefreshKey] = useState(0);
  const [lastUpdated, setLastUpdated] = useState(null);

  // =======================================================
  // FETCH AUTHENTICATED WORKER ANALYTICS
  // =======================================================

  useEffect(() => {
    let active = true;

    async function loadAnalytics() {
      setLoading(true);
      setError("");

      try {
        const result = await api.workerAnalytics({
          days,
          skill_id: skillId,
          location,
        });

        if (active) {
          setData(result);
          setLastUpdated(new Date());
        }
      } catch (err) {
        if (active) {
          setData(null);
          setError(
            err.message || "Unable to load worker analytics."
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadAnalytics();

    return () => {
      active = false;
    };
  }, [days, skillId, location, refreshKey]);

  function resetFilters() {
    setDays("0");
    setSkillId("");
    setLocation("");
  }

  function refreshAnalytics() {
    setRefreshKey((previous) => previous + 1);
  }

  // =======================================================
  // CSV EXPORT
  // =======================================================

  function exportCSV() {
    if (!data || loading) return;

    const rows = [];

    function addSection(title, records) {
      rows.push([title]);

      if (Array.isArray(records)) {
        if (!records.length) {
          rows.push(["No records available"]);
        } else {
          const keys = Object.keys(records[0]);

          rows.push(keys);

          records.forEach((record) => {
            rows.push(keys.map((key) => record[key]));
          });
        }
      } else {
        rows.push(["Metric", "Value"]);

        Object.entries(records || {}).forEach(
          ([key, value]) => {
            rows.push([
              key,
              Array.isArray(value)
                ? value.join("; ")
                : value,
            ]);
          }
        );
      }

      rows.push([]);
    }

    rows.push(["SkillPulse Worker Analytics"]);

    rows.push([
      "Exported at",
      new Date().toISOString(),
    ]);

    rows.push(["Date range in days", days]);
    rows.push(["Skill ID", skillId || "All"]);
    rows.push(["Location", location || "All"]);
    rows.push([]);

    addSection("Profile KPIs", data.profile_kpis);
    addSection("Application KPIs", data.application_kpis);
    addSection("Wage KPIs", data.wage_kpis);
    addSection("Rating KPIs", data.rating_kpis);
    addSection("Availability KPIs", data.availability_kpis);
    addSection("Replacement KPIs", data.replacement_kpis);

    addSection(
      "Application Distribution",
      data.application_distribution
    );

    addSection("Skill Analysis", data.skill_analysis);

    addSection(
      "Location Analysis",
      data.location_analysis
    );

    addSection(
      "Application Trends",
      data.application_trends
    );

    addSection(
      "Completed Work Trends",
      data.completed_work_trends
    );

    addSection(
      "Rating Distribution",
      data.rating_distribution
    );

    addSection(
      "Availability Distribution",
      data.availability_distribution
    );

    addSection(
      "Replacement Distribution",
      data.replacement_distribution
    );

    rows.push([
      "Note",
      "Estimated earnings are based on offered wages, not verified payments.",
    ]);

    function escapeCSV(value) {
      let text = String(value ?? "");

      // Prevent spreadsheet formula injection.
      if (/^[\s]*[=+\-@]/.test(text)) {
        text = "'" + text;
      }

      return '"' + text.replace(/"/g, '""') + '"';
    }

    const csv = rows
      .map((row) => row.map(escapeCSV).join(","))
      .join("\r\n");

    const blob = new Blob(
      ["\uFEFF", csv],
      { type: "text/csv;charset=utf-8;" }
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;

    link.download =
      `SkillPulse_Worker_Analytics_` +
      `${new Date().toISOString().slice(0, 10)}.csv`;

    document.body.appendChild(link);

    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const profile = data?.profile_kpis || {};
  const applications = data?.application_kpis || {};
  const wages = data?.wage_kpis || {};
  const ratings = data?.rating_kpis || {};
  const availability = data?.availability_kpis || {};
  const replacement = data?.replacement_kpis || {};

  const filters = data?.filters || {};

  const tomorrowStatus =
    availability.tomorrow_available === true
      ? "Available"
      : availability.tomorrow_available === false
        ? "Unavailable"
        : "Not recorded";

  // =======================================================
  // DASHBOARD UI
  // =======================================================

  return (
    <div className="worker-analytics">

      {/* HEADER */}

      <header className="wa-header">

        <div>
          <div className="wa-eyebrow">
            SKILLPULSE / WORKER INTELLIGENCE
          </div>

          <h2>My Performance Analytics</h2>

          <p>
            Understand your work opportunities, application
            performance, reliability and earning potential.
          </p>
        </div>

        <div className="wa-header-actions">

          <button
            type="button"
            className="wa-primary-button"
            onClick={refreshAnalytics}
            disabled={loading}
          >
            <WorkerIcon type="refresh" />
            Refresh
          </button>

          <button
            type="button"
            className="wa-secondary-button"
            onClick={exportCSV}
            disabled={!data || loading}
          >
            <WorkerIcon type="download" />
            Export CSV
          </button>

        </div>

      </header>

      {/* FILTERS */}

      <section
        className="wa-filters"
        aria-label="Worker analytics filters"
      >

        <label>
          Date range

          <select
            value={days}
            onChange={(e) => setDays(e.target.value)}
          >
            <option value="0">All time</option>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
            <option value="180">Last 180 days</option>
            <option value="365">Last 365 days</option>
          </select>

        </label>

        <label>
          Skill

          <select
            value={skillId}
            onChange={(e) => setSkillId(e.target.value)}
          >
            <option value="">All skills</option>

            {(filters.available_skills || []).map(
              (skill) => (
                <option key={skill.id} value={skill.id}>
                  {skill.name}
                </option>
              )
            )}

          </select>
        </label>

        <label>
          Location

          <select
            value={location}
            onChange={(e) => setLocation(e.target.value)}
          >
            <option value="">All locations</option>

            {(filters.available_locations || []).map(
              (item) => (
                <option key={item} value={item}>
                  {formatStatus(item)}
                </option>
              )
            )}

          </select>
        </label>

        <button
          type="button"
          className="wa-reset-button"
          onClick={resetFilters}
        >
          Reset filters
        </button>

      </section>

      {lastUpdated && (
        <div className="wa-updated">
          Last updated:{" "}
          {lastUpdated.toLocaleString("en-IN")}
        </div>
      )}

      {/* LOADING AND ERROR STATES */}

      {loading && (
        <div className="wa-state" role="status">
          <div className="wa-spinner" />
          Loading your performance analytics...
        </div>
      )}

      {!loading && error && (
        <div className="wa-state wa-error" role="alert">

          <strong>Unable to load analytics</strong>

          <p>{error}</p>

          <button
            type="button"
            className="wa-reset-button"
            onClick={refreshAnalytics}
          >
            Try again
          </button>

        </div>
      )}

      {!loading && !error && data && (
        <>

          {/* PROFILE OVERVIEW */}

          <section className="wa-section">

            <div className="wa-section-heading">
              <h3>Profile & reliability overview</h3>

              <p>
                Lifetime profile statistics, independent of
                the selected filters.
              </p>
            </div>

            <div className="aa-kpi-grid">

              <WorkerKpi
                label="Reliability score"
                value={formatPercent(
                  profile.reliability_score
                )}
                description="Current reliability model score"
                icon="shield"
              />

              <WorkerKpi
                label="Expected daily wage"
                value={formatCurrency(
                  profile.expected_wage
                )}
                description="Your registered wage preference"
                icon="wallet"
              />

              <WorkerKpi
                label="Experience"
                value={
                  `${formatNumber(profile.experience_years)} years`
                }
                description="Registered work experience"
                icon="briefcase"
              />

              <WorkerKpi
                label="Lifetime accepted jobs"
                value={formatNumber(
                  profile.lifetime_jobs_accepted
                )}
                description="Stored profile counter"
                icon="clipboard"
              />

              <WorkerKpi
                label="Lifetime completed jobs"
                value={formatNumber(
                  profile.lifetime_jobs_completed
                )}
                description="Stored profile counter"
                icon="check"
              />

              <WorkerKpi
                label="Verification status"
                value={formatStatus(
                  profile.verification_status
                )}
                description="Current profile verification"
                icon="shield"
              />

            </div>

            <div className="wa-profile-details">

              <div>
                <strong>Registered skills</strong>

                <div className="wa-skill-tags">

                  {(profile.skills || []).length ? (
                    profile.skills.map((skill) => (
                      <span key={skill}>{skill}</span>
                    ))
                  ) : (
                    <span>No skills registered</span>
                  )}

                </div>
              </div>

              <div>
                <strong>Lifetime cancelled jobs</strong>

                <p>
                  {formatNumber(
                    profile.lifetime_jobs_cancelled
                  )}
                </p>
              </div>

            </div>

          </section>

          {/* APPLICATION PERFORMANCE */}

          <section className="wa-section">

            <div className="wa-section-heading">
              <h3>Application performance</h3>

              <p>
                Recorded applications and assignment outcomes
                for the selected filters.
              </p>
            </div>

            <div className="aa-kpi-grid">

              <WorkerKpi
                label="Total applications"
                value={formatNumber(
                  applications.total_applications
                )}
                description="Recorded job applications"
                icon="clipboard"
              />

              <WorkerKpi
                label="Active assignments"
                value={formatNumber(
                  applications.active_assignments
                )}
                description="Selected and confirmed applications"
                icon="briefcase"
              />

              <WorkerKpi
                label="Completed assignments"
                value={formatNumber(
                  applications.completed_assignments
                )}
                description="Recorded completed applications"
                icon="check"
              />

              <WorkerKpi
                label="Selection rate"
                value={formatPercent(
                  applications.selection_rate
                )}
                description="Successful application status share"
                icon="target"
              />

              <WorkerKpi
                label="Completion rate"
                value={formatPercent(
                  applications.completion_rate
                )}
                description="Completed applications / total"
                icon="activity"
              />

              <WorkerKpi
                label="Average match score"
                value={formatNumber(
                  applications.average_match_score
                )}
                description="Average recorded matching score"
                icon="target"
              />

            </div>

            {applications.total_applications === 0 && (
              <div className="wa-empty-notice">

                <strong>No matching application records</strong>

                <p>
                  Your application analytics will appear when
                  matching records are available. Lifetime
                  profile counters are displayed separately.
                </p>

                <button
                  type="button"
                  className="wa-reset-button"
                  onClick={resetFilters}
                >
                  Reset filters
                </button>

              </div>
            )}

            <div className="aa-chart-grid">

              <ChartCard
                title="Application outcomes"
                subtitle="Current application status distribution"
              >
                <DistributionChart
                  data={data.application_distribution}
                  centerLabel="Applications"
                />
              </ChartCard>

              <ChartCard
                title="Application summary"
                subtitle="Detailed recruitment outcomes"
              >
                <div className="wa-summary">

                  <SummaryRow
                    label="Pending"
                    value={applications.pending_applications}
                  />

                  <SummaryRow
                    label="Selected"
                    value={applications.selected_applications}
                  />

                  <SummaryRow
                    label="Confirmed"
                    value={applications.confirmed_assignments}
                  />

                  <SummaryRow
                    label="Completed"
                    value={applications.completed_assignments}
                  />

                  <SummaryRow
                    label="Rejected"
                    value={applications.rejected_applications}
                  />

                  <SummaryRow
                    label="Cancelled"
                    value={applications.cancelled_applications}
                  />

                </div>
              </ChartCard>

              <ChartCard
                title="Monthly application activity"
                subtitle="Applications grouped by submission month"
                wide
              >
                <TrendChart
                  data={data.application_trends}
                  dataKey="applications"
                  label="Applications"
                />
              </ChartCard>

              <ChartCard
                title="Completed work trends"
                subtitle="Completed assignments by scheduled job month"
                wide
              >
                <TrendChart
                  data={data.completed_work_trends}
                  dataKey="completed_assignments"
                  label="Completed assignments"
                  color={COLORS.black}
                />
              </ChartCard>

            </div>

          </section>

          {/* SKILL AND LOCATION INTELLIGENCE */}

          <section className="wa-section">

            <div className="wa-section-heading">
              <h3>Skill & location intelligence</h3>

              <p>
                Understand where and how you have applied
                for work.
              </p>
            </div>

            <div className="aa-chart-grid">

              <ChartCard
                title="Skill-wise performance"
                subtitle="Applications and assignments by skill"
              >
                <PerformanceChart
                  data={data.skill_analysis}
                  categoryKey="skill"
                  showSuccessful
                />
              </ChartCard>

              <ChartCard
                title="Location-wise performance"
                subtitle="Application activity by job location"
              >
                <PerformanceChart
                  data={data.location_analysis?.slice(0, 10)}
                  categoryKey="location"
                />
              </ChartCard>

            </div>

          </section>

          {/* WAGE INTELLIGENCE */}

          <section className="wa-section">

            <div className="wa-section-heading">
              <h3>Wage & earning intelligence</h3>

              <p>
                Offered wages and estimated earnings from
                recorded assignments.
              </p>
            </div>

            <div className="aa-kpi-grid">

              <WorkerKpi
                label="Average offered wage"
                value={formatCurrency(
                  wages.average_offered_wage
                )}
                description="Average wage across applications"
                icon="wallet"
              />

              <WorkerKpi
                label="Estimated completed earnings"
                value={formatCurrency(
                  wages.estimated_completed_earnings
                )}
                description="Sum of completed assignment offers"
                icon="wallet"
              />

              <WorkerKpi
                label="Average completed job wage"
                value={formatCurrency(
                  wages.average_completed_job_wage
                )}
                description="Average offered wage for completed work"
                icon="briefcase"
              />

            </div>

            <div className="aa-chart-grid">

              <ChartCard
                title="Offered wage range"
                subtitle="Minimum, average and maximum offers"
              >
                <div className="wa-summary">

                  <SummaryRow
                    label="Minimum offered wage"
                    value={formatCurrency(
                      wages.minimum_offered_wage
                    )}
                  />

                  <SummaryRow
                    label="Average offered wage"
                    value={formatCurrency(
                      wages.average_offered_wage
                    )}
                  />

                  <SummaryRow
                    label="Maximum offered wage"
                    value={formatCurrency(
                      wages.maximum_offered_wage
                    )}
                  />

                  <SummaryRow
                    label="Your expected wage"
                    value={formatCurrency(
                      profile.expected_wage
                    )}
                  />

                </div>
              </ChartCard>

              <ChartCard
                title="Skill-wise offered wages"
                subtitle="Average wage by applied skill"
              >

                {data.skill_analysis?.length ? (

                  <div className="aa-chart-container">

                    <ResponsiveContainer
                      width="100%"
                      height={280}
                    >
                      <BarChart data={data.skill_analysis}>

                        <CartesianGrid
                          stroke={COLORS.grid}
                          strokeDasharray="4 4"
                          vertical={false}
                        />

                        <XAxis
                          dataKey="skill"
                          tickLine={false}
                          axisLine={false}
                        />

                        <YAxis
                          tickFormatter={(value) => `₹${value}`}
                        />

                        <Tooltip
                          contentStyle={tooltipStyle}
                          formatter={(value) =>
                            formatCurrency(value)
                          }
                        />

                        <Bar
                          dataKey="average_offered_wage"
                          name="Average offered wage"
                          fill={COLORS.orange}
                          radius={[6, 6, 0, 0]}
                        />

                      </BarChart>
                    </ResponsiveContainer>

                  </div>

                ) : (
                  <EmptyChart />
                )}

              </ChartCard>

            </div>

            <ChartCard
              title="Detailed skill analysis"
              subtitle="Application performance and offered wages"
              wide
            >

              {data.skill_analysis?.length ? (

                <div className="wa-table-scroll">

                  <table className="wa-table">

                    <thead>
                      <tr>
                        <th>Skill</th>
                        <th>Applications</th>
                        <th>Successful</th>
                        <th>Completed</th>
                        <th>Average wage</th>
                        <th>Estimated earnings</th>
                      </tr>
                    </thead>

                    <tbody>

                      {data.skill_analysis.map((item) => (
                        <tr key={item.skill}>

                          <td>{item.skill}</td>

                          <td>{item.applications}</td>

                          <td>
                            {item.successful_applications}
                          </td>

                          <td>
                            {item.completed_assignments}
                          </td>

                          <td>
                            {formatCurrency(
                              item.average_offered_wage
                            )}
                          </td>

                          <td>
                            {formatCurrency(
                              item.estimated_earnings
                            )}
                          </td>

                        </tr>
                      ))}

                    </tbody>

                  </table>

                </div>

              ) : (
                <EmptyChart />
              )}

            </ChartCard>

          </section>

          {/* RATINGS */}

          <section className="wa-section">

            <div className="wa-section-heading">
              <h3>Ratings & work quality</h3>

              <p>
                Feedback received for recorded applications.
              </p>
            </div>

            <div className="aa-kpi-grid">

              <WorkerKpi
                label="Average rating"
                value={
                  ratings.average_rating == null
                    ? "—"
                    : `${formatNumber(ratings.average_rating)} / 5`
                }
                description="Average recorded rating"
                icon="star"
              />

              <WorkerKpi
                label="Total ratings"
                value={formatNumber(ratings.total_ratings)}
                description="Recorded feedback entries"
                icon="clipboard"
              />

              <WorkerKpi
                label="Five-star ratings"
                value={formatNumber(
                  ratings.five_star_ratings
                )}
                description="Highest rating received"
                icon="star"
              />

            </div>

            <ChartCard
              title="Rating distribution"
              subtitle="Number of ratings at each star level"
              wide
            >

              {ratings.total_ratings > 0 ? (

                <div className="wa-rating-bars">

                  {[...(data.rating_distribution || [])]
                    .reverse()
                    .map((item) => (

                      <div
                        className="wa-rating-row"
                        key={item.rating}
                      >

                        <span>
                          {item.rating} ★
                        </span>

                        <div className="wa-progress-track">

                          <div
                            className="wa-progress-fill"
                            style={{
                              width:
                                `${item.count / ratings.total_ratings * 100}%`,
                            }}
                          />

                        </div>

                        <strong>{item.count}</strong>

                      </div>

                    ))}

                </div>

              ) : (
                <EmptyChart />
              )}

            </ChartCard>

          </section>

          {/* AVAILABILITY */}

          <section className="wa-section">

            <div className="wa-section-heading">
              <h3>Availability intelligence</h3>

              <p>
                Your explicitly recorded availability.
                Skill and location filters do not affect
                these statistics.
              </p>
            </div>

            <div className="aa-kpi-grid">

              <WorkerKpi
                label="Recorded days"
                value={formatNumber(
                  availability.recorded_days
                )}
                description="Explicit availability entries"
                icon="calendar"
              />

              <WorkerKpi
                label="Availability rate"
                value={formatPercent(
                  availability.availability_rate
                )}
                description="Available days / recorded days"
                icon="activity"
              />

              <WorkerKpi
                label="Tomorrow's availability"
                value={tomorrowStatus}
                description="Next-day availability setting"
                icon="clock"
              />

            </div>

            <div className="aa-chart-grid">

              <ChartCard
                title="Availability distribution"
                subtitle="Available and unavailable recorded days"
              >
                <DistributionChart
                  data={data.availability_distribution}
                  centerLabel="Recorded days"
                />
              </ChartCard>

              <ChartCard
                title="Availability summary"
                subtitle="Your recorded availability breakdown"
              >

                <div className="wa-summary">

                  <SummaryRow
                    label="Available days"
                    value={availability.available_days}
                  />

                  <SummaryRow
                    label="Unavailable days"
                    value={availability.unavailable_days}
                  />

                  <SummaryRow
                    label="Total recorded days"
                    value={availability.recorded_days}
                  />

                  <SummaryRow
                    label="Tomorrow"
                    value={tomorrowStatus}
                  />

                </div>

                <p className="wa-chart-note">
                  Missing availability entries are not
                  classified as unavailable.
                </p>

              </ChartCard>

            </div>

          </section>

          {/* EMERGENCY REPLACEMENT */}

          <section className="wa-section">

            <div className="wa-section-heading">
              <h3>Emergency replacement opportunities</h3>

              <p>
                Track replacement invitations and recorded
                responses.
              </p>
            </div>

            <div className="aa-kpi-grid">

              <WorkerKpi
                label="Total invitations"
                value={formatNumber(
                  replacement.total_invitations
                )}
                description="Received replacement invitations"
                icon="clipboard"
              />

              <WorkerKpi
                label="Accepted invitations"
                value={formatNumber(
                  replacement.accepted_invitations
                )}
                description="Accepted replacement opportunities"
                icon="check"
              />

              <WorkerKpi
                label="Acceptance rate"
                value={formatPercent(
                  replacement.acceptance_rate
                )}
                description="Accepted / total invitations"
                icon="target"
              />

            </div>

            <div className="aa-chart-grid">

              <ChartCard
                title="Replacement invitation outcomes"
                subtitle="Recorded invitation status distribution"
              >
                <DistributionChart
                  data={data.replacement_distribution}
                  centerLabel="Invitations"
                />
              </ChartCard>

              <ChartCard
                title="Replacement summary"
                subtitle="Detailed invitation outcomes"
              >

                <div className="wa-summary">

                  <SummaryRow
                    label="Pending"
                    value={replacement.pending_invitations}
                  />

                  <SummaryRow
                    label="Accepted"
                    value={replacement.accepted_invitations}
                  />

                  <SummaryRow
                    label="Rejected"
                    value={replacement.rejected_invitations}
                  />

                  <SummaryRow
                    label="Expired"
                    value={replacement.expired_invitations}
                  />

                  <SummaryRow
                    label="Cancelled"
                    value={replacement.cancelled_invitations}
                  />

                </div>

              </ChartCard>

            </div>

          </section>

          {/* DISCLAIMER */}

          <footer className="aa-footer-note">

            <strong>About these analytics</strong>

            <p>
              Analytics are calculated from your existing
              SkillPulse records. Lifetime profile counters
              may differ from recorded application history.
              Offered wages and estimated earnings are not
              verified payments. Completed work trends use
              scheduled job dates. Reliability is a model
              score, not a guarantee of future performance.
              Selection and completion rates represent
              current application status shares.
            </p>

          </footer>

        </>
      )}

    </div>
  );
}