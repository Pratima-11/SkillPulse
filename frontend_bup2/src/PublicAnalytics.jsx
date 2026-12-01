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
  formatMonth,
  KpiCard,
  ChartCard,
} from "./AdminAnalytics";

import "./AdminAnalytics.css";
import "./PublicAnalytics.css";


// =========================================================
// PUBLIC ANALYTICS ICONS
// =========================================================

function PublicIcon({ type }) {
  const icons = {
    shield: (
      <>
        <path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11" />
        <path d="m9 12 2 2 4-4" />
      </>
    ),

    users: (
      <>
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <path d="M22 21v-2a4 4 0 0 0-3-4" />
        <path d="M16 3a4 4 0 0 1 0 8" />
      </>
    ),

    briefcase: (
      <>
        <rect x="3" y="7" width="18" height="14" rx="2" />
        <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
        <path d="M3 13h18" />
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
        <rect x="9" y="2" width="6" height="5" rx="1" />
        <path d="M9 12h6M9 16h6" />
      </>
    ),

    wallet: (
      <>
        <rect x="3" y="5" width="18" height="15" rx="2" />
        <path d="M3 9h18M15 13h6v4h-6z" />
      </>
    ),

    target: (
      <>
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="5" />
        <circle cx="12" cy="12" r="1" />
      </>
    ),

    activity: (
      <path d="M3 12h4l3-8 4 16 3-8h4" />
    ),

    refresh: (
      <>
        <path d="M20 11a8 8 0 1 0-2 6" />
        <path d="M20 4v7h-7" />
      </>
    ),

    download: (
      <>
        <path d="M12 3v12m-5-5 5 5 5-5" />
        <path d="M4 16v5h16v-5" />
      </>
    ),

    info: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5M12 7h.01" />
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
      {icons[type] || icons.activity}
    </svg>
  );
}


// =========================================================
// REUSABLE KPI CARD
// =========================================================

function PublicKpi({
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
      symbol={<PublicIcon type={icon} />}
    />
  );
}


// =========================================================
// EMPTY OR SUPPRESSED CHART
// =========================================================

function PublicEmptyChart() {
  return (
    <div className="pa-empty-chart">
      <PublicIcon type="info" />

      <strong>
        Insufficient publishable data
      </strong>

      <p>
        No records are available for this chart,
        or the records do not meet the public
        reporting thresholds.
      </p>
    </div>
  );
}


// =========================================================
// FORMAT LOCATION
// =========================================================

function formatLocation(value) {
  if (!value) return "Unspecified";

  return value.replace(
    /\b\w/g,
    (letter) => letter.toUpperCase()
  );
}


// =========================================================
// WORKFORCE DEMAND CHART
// =========================================================

function PublicDemandChart({
  data,
  categoryKey,
}) {
  if (!data?.length) {
    return <PublicEmptyChart />;
  }

  const chartData = data.map((item) => ({
    ...item,
    category:
      categoryKey === "location"
        ? formatLocation(item[categoryKey])
        : item[categoryKey],
  }));

  return (
    <div className="pa-chart-container">
      <ResponsiveContainer
        width="100%"
        height={Math.max(
          260,
          chartData.length * 58
        )}
      >
        <BarChart
          data={chartData}
          layout="vertical"
          margin={{
            top: 15,
            right: 20,
            left: 0,
            bottom: 10,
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
            stroke={COLORS.muted}
          />

          <YAxis
            type="category"
            dataKey="category"
            width={110}
            stroke={COLORS.muted}
          />

          <Tooltip
            contentStyle={tooltipStyle}
          />

          <Legend />

          <Bar
            dataKey="jobs"
            name="Job postings"
            fill={COLORS.black}
            radius={[0, 5, 5, 0]}
            maxBarSize={30}
          />

          <Bar
            dataKey="workers_required"
            name="Worker positions"
            fill={COLORS.orange}
            radius={[0, 5, 5, 0]}
            maxBarSize={30}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}


// =========================================================
// MONTHLY TREND CHART
// =========================================================

function PublicTrendChart({
  data,
  dataKey,
  label,
  color = COLORS.orange,
}) {
  if (!data?.length) {
    return <PublicEmptyChart />;
  }

  const chartData = data.map((item) => ({
    ...item,
    monthLabel: formatMonth(item.month),
  }));

  // A single observation is displayed as a bar,
  // preventing an invisible single-point area chart.

  if (chartData.length === 1) {
    return (
      <div className="pa-chart-container">
        <ResponsiveContainer
          width="100%"
          height={280}
        >
          <BarChart
            data={chartData}
            margin={{
              top: 20,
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
              stroke={COLORS.muted}
            />

            <YAxis
              allowDecimals={false}
              stroke={COLORS.muted}
              domain={[0, "auto"]}
            />

            <Tooltip
              contentStyle={tooltipStyle}
            />

            <Bar
              dataKey={dataKey}
              name={label}
              fill={color}
              maxBarSize={90}
              radius={[6, 6, 0, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  }

  return (
    <div className="pa-chart-container">
      <ResponsiveContainer
        width="100%"
        height={280}
      >
        <AreaChart
          data={chartData}
          margin={{
            top: 20,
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
            stroke={COLORS.muted}
          />

          <YAxis
            allowDecimals={false}
            stroke={COLORS.muted}
            domain={[0, "auto"]}
          />

          <Tooltip
            contentStyle={tooltipStyle}
          />

          <Area
            type="linear"
            dataKey={dataKey}
            name={label}
            stroke={color}
            fill={color}
            fillOpacity={0.15}
            strokeWidth={3}
            dot={{ r: 5 }}
            activeDot={{ r: 7 }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}


// =========================================================
// PUBLIC ANALYTICS MAIN COMPONENT
// =========================================================

export default function PublicAnalytics() {
  const [data, setData] = useState(null);

  const [days, setDays] = useState("0");
  const [skillId, setSkillId] = useState("");
  const [location, setLocation] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [refreshKey, setRefreshKey] = useState(0);
  const [lastUpdated, setLastUpdated] = useState(null);


  // =======================================================
  // LOAD ANALYTICS
  // =======================================================

  useEffect(() => {
    let active = true;

    async function loadAnalytics() {
      setLoading(true);
      setError("");

      try {
        const response = await api.publicAnalytics({
          days: Number(days),
          skill_id: skillId,
          location,
        });

        if (!active) return;

        setData(response);
        setLastUpdated(new Date());

      } catch (err) {
        if (!active) return;

        setError(
          err?.message ||
          "Unable to load public analytics."
        );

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

  }, [
    days,
    skillId,
    location,
    refreshKey,
  ]);


  // =======================================================
  // RESET FILTERS
  // =======================================================

  function resetFilters() {
    setDays("0");
    setSkillId("");
    setLocation("");
  }


  // =======================================================
  // EXPORT PUBLIC ANALYTICS CSV
  // =======================================================

  function exportCSV() {
    if (!data || loading || error) return;

    const rows = [];

    function addSection(title, records) {
      rows.push([title]);

      if (!records?.length) {
        rows.push(["No publishable records"]);
        rows.push([]);
        return;
      }

      const keys = Object.keys(records[0]);

      rows.push(keys);

      records.forEach((record) => {
        rows.push(
          keys.map((key) => record[key])
        );
      });

      rows.push([]);
    }

    rows.push(["SkillPulse Public Analytics"]);

    rows.push([
      "Exported at",
      new Date().toISOString(),
    ]);

    rows.push([
      "Date range",
      data.filters.days === 0
        ? "All time"
        : `${data.filters.days} days`,
    ]);

    rows.push([
      "Skill ID",
      data.filters.skill_id ?? "All skills",
    ]);

    rows.push([
      "Location",
      data.filters.location ?? "All locations",
    ]);

    rows.push([]);

    addSection(
      "Platform overview",
      [data.platform_kpis]
    );

    addSection(
      "Filtered job statistics",
      [data.job_kpis]
    );

    addSection(
      "Skill demand",
      data.skill_demand
    );

    addSection(
      "Location demand",
      data.location_demand
    );

    addSection(
      "Offered wage analysis",
      data.wage_analysis
    );

    addSection(
      "Monthly job posting trends",
      data.job_trends
    );

    addSection(
      "Completed jobs by scheduled month",
      data.completed_work_trends
    );

    addSection(
      "Public reporting thresholds",
      [data.privacy]
    );

    rows.push([
      "Notes",
      "Offered wages are not verified payments.",
    ]);

    rows.push([
      "Notes",
      "Historical worker positions are not live vacancies.",
    ]);

    rows.push([
      "Notes",
      "Missing values may represent suppressed data.",
    ]);

    function escapeCSV(value) {
      if (value === null || value === undefined) {
        return '""';
      }

      let text = String(value);

      // Protect spreadsheet applications against
      // formula injection from text fields.

      if (
        typeof value === "string" &&
        /^[\s]*[=+\-@]/.test(text)
      ) {
        text = "'" + text;
      }

      return `"${text.replace(/"/g, '""')}"`;
    }

    const csv = rows
      .map((row) =>
        row.map(escapeCSV).join(",")
      )
      .join("\r\n");

    const blob = new Blob(
      ["\uFEFF", csv],
      {
        type: "text/csv;charset=utf-8;",
      }
    );

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;

    link.download =
      `SkillPulse_Public_Analytics_${
        new Date().toISOString().slice(0, 10)
      }.csv`;

    document.body.appendChild(link);

    link.click();
    link.remove();

    URL.revokeObjectURL(url);
  }


  // =======================================================
  // RESPONSE DATA
  // =======================================================

  const platform = data?.platform_kpis || {};
  const jobs = data?.job_kpis || {};

  const skills =
    data?.filters?.available_skills || [];

  const locations =
    data?.filters?.available_locations || [];

  const sufficientData =
    data?.privacy?.sufficient_data === true;


  // =======================================================
  // DASHBOARD UI
  // =======================================================

  return (
    <main className="public-analytics">

      {/* HEADER */}

      <header className="pa-header">

        <div className="pa-header-content">

          <span className="pa-eyebrow">
            SKILLPULSE MARKET INTELLIGENCE
          </span>

          <h1>
            Workforce &amp; Labour Market Analytics
          </h1>

          <p>
            Explore skilled workforce demand,
            historical job opportunities and
            offered wage trends across the
            SkillPulse platform.
          </p>

          <span className="pa-public-label">
            <PublicIcon type="shield" />
            Public aggregated insights
          </span>

        </div>

        <div className="pa-header-actions">

          <button
            type="button"
            className="pa-refresh-button"
            disabled={loading}
            onClick={() =>
              setRefreshKey((value) => value + 1)
            }
          >
            <PublicIcon type="refresh" />
            Refresh
          </button>

          <button
            type="button"
            className="pa-export-button"
            disabled={!data || loading || Boolean(error)}
            onClick={exportCSV}
          >
            <PublicIcon type="download" />
            Export CSV
          </button>

        </div>

      </header>


      {/* FILTERS */}

      <section
        className="pa-filter-panel"
        aria-label="Analytics filters"
      >

        <div className="pa-filters">

          <label>
            Date range

            <select
              value={days}
              onChange={(event) =>
                setDays(event.target.value)
              }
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
              onChange={(event) =>
                setSkillId(event.target.value)
              }
            >
              <option value="">
                All skills
              </option>

              {skills.map((skill) => (
                <option
                  key={skill.id}
                  value={skill.id}
                >
                  {skill.name}
                </option>
              ))}
            </select>
          </label>

          <label>
            Location

            <select
              value={location}
              onChange={(event) =>
                setLocation(event.target.value)
              }
            >
              <option value="">
                All locations
              </option>

              {locations.map((item) => (
                <option
                  key={item}
                  value={item}
                >
                  {formatLocation(item)}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            className="pa-reset-button"
            onClick={resetFilters}
          >
            Reset filters
          </button>

        </div>

        <div className="pa-filter-footer">

          <span>
            Filters apply to historical job
            posting records.
          </span>

          {lastUpdated && (
            <span className="pa-updated">
              Updated:{" "}
              {lastUpdated.toLocaleString("en-IN")}
            </span>
          )}

        </div>

      </section>


      {/* LOADING STATE */}

      {loading && (
        <div
          className="pa-state"
          role="status"
        >
          <div className="pa-spinner" />

          <strong>
            Loading workforce insights...
          </strong>

          <p>
            Retrieving aggregated platform data.
          </p>
        </div>
      )}


      {/* ERROR STATE */}

      {!loading && error && (
        <div
          className="pa-state pa-error"
          role="alert"
        >
          <strong>
            Unable to load analytics
          </strong>

          <p>{error}</p>

          <button
            type="button"
            className="pa-reset-button"
            onClick={() =>
              setRefreshKey((value) => value + 1)
            }
          >
            Try again
          </button>
        </div>
      )}


      {/* DASHBOARD CONTENT */}

      {!loading && !error && data && (
        <>

          {/* PLATFORM OVERVIEW */}

          <section className="pa-section">

            <div className="pa-section-heading">

              <h2>Platform overview</h2>

              <p>
                Current platform-wide statistics,
                independent of the selected filters.
              </p>

            </div>

            <div className="aa-kpi-grid">

              <PublicKpi
                label="Verified workers"
                value={formatNumber(
                  platform.verified_workers
                )}
                description="Verified skilled workforce"
                icon="shield"
              />

              <PublicKpi
                label="Active contractors"
                value={formatNumber(
                  platform.active_contractors
                )}
                description="Active contractor accounts"
                icon="users"
              />

              <PublicKpi
                label="Completed jobs"
                value={formatNumber(
                  platform.completed_jobs
                )}
                description="All-time completed postings"
                icon="check"
              />

              <PublicKpi
                label="Current open jobs"
                value={formatNumber(
                  platform.open_jobs
                )}
                description="Open postings scheduled today or later"
                icon="briefcase"
              />

            </div>

          </section>


          {/* FILTERED JOB STATISTICS */}

          <section className="pa-section">

            <div className="pa-section-heading">

              <h2>Workforce demand overview</h2>

              <p>
                Historical recruitment activity
                matching the selected filters.
              </p>

            </div>

            {!sufficientData && (
              <div className="pa-privacy-notice">

                <PublicIcon type="info" />

                <div>

                  <strong>
                    Insufficient publishable data
                  </strong>

                  <p>
                    Try a broader date range or
                    different filters. Detailed
                    statistics require at least{" "}
                    {data.privacy.minimum_job_records}
                    {" "}job postings from{" "}
                    {
                      data.privacy
                        .minimum_distinct_contractors
                    }
                    {" "}distinct contractors.
                  </p>

                  <button
                    type="button"
                    onClick={resetFilters}
                    className="pa-text-button"
                  >
                    Reset filters
                  </button>

                </div>

              </div>
            )}

            <div className="aa-kpi-grid">

              <PublicKpi
                label="Historical job postings"
                value={formatNumber(
                  jobs.total_jobs
                )}
                description="All matching posted records"
                icon="briefcase"
              />

              <PublicKpi
                label="Worker positions"
                value={formatNumber(
                  jobs.total_positions
                )}
                description="Historical requested positions"
                icon="users"
              />

              <PublicKpi
                label="Open jobs in selection"
                value={formatNumber(
                  jobs.open_jobs
                )}
                description="Current open matching postings"
                icon="clipboard"
              />

              <PublicKpi
                label="Completed jobs in selection"
                value={formatNumber(
                  jobs.completed_jobs
                )}
                description="Matching completed postings"
                icon="check"
              />

              <PublicKpi
                label="Completion rate"
                value={formatPercent(
                  jobs.completion_rate
                )}
                description="Completed share of matching postings"
                icon="target"
              />

              <PublicKpi
                label="Average offered wage"
                value={formatCurrency(
                  jobs.average_offered_wage
                )}
                description="Average advertised daily wage"
                icon="wallet"
              />

            </div>

          </section>


          {/* MARKET INTELLIGENCE */}

          {sufficientData && (
            <>

              <section className="pa-section">

                <div className="pa-section-heading">

                  <h2>
                    Workforce market intelligence
                  </h2>

                  <p>
                    Discover historical demand
                    patterns across skills,
                    locations and time periods.
                  </p>

                </div>

                <div className="aa-chart-grid">

                  <ChartCard
                    title="Monthly job posting trends"
                    subtitle="Published job posting counts by month"
                    wide
                  >
                    <PublicTrendChart
                      data={data.job_trends}
                      dataKey="jobs_posted"
                      label="Job postings"
                    />
                  </ChartCard>

                  <ChartCard
                    title="Skill-wise workforce demand"
                    subtitle="Historical jobs and requested positions"
                  >
                    <PublicDemandChart
                      data={data.skill_demand}
                      categoryKey="skill"
                    />
                  </ChartCard>

                  <ChartCard
                    title="Location-wise workforce demand"
                    subtitle="Published demand by recorded job location"
                  >
                    <PublicDemandChart
                      data={
                        data.location_demand.slice(0, 10)
                      }
                      categoryKey="location"
                    />
                  </ChartCard>

                  <ChartCard
                    title="Completed work trends"
                    subtitle="Completed postings grouped by scheduled work month"
                    wide
                  >
                    <PublicTrendChart
                      data={data.completed_work_trends}
                      dataKey="completed_jobs"
                      label="Completed jobs"
                      color={COLORS.darkOrange}
                    />
                  </ChartCard>

                </div>

              </section>


              {/* WAGE INTELLIGENCE */}

              <section className="pa-section">

                <div className="pa-section-heading">

                  <h2>Offered wage intelligence</h2>

                  <p>
                    Historical advertised wages,
                    not verified worker earnings.
                  </p>

                </div>

                <div className="aa-chart-grid">

                  <ChartCard
                    title="Average offered wage by skill"
                    subtitle="Based on publishable historical job postings"
                    wide
                  >

                    {!data.wage_analysis.length ? (
                      <PublicEmptyChart />
                    ) : (
                      <div className="pa-chart-container">

                        <ResponsiveContainer
                          width="100%"
                          height={290}
                        >

                          <BarChart
                            data={data.wage_analysis}
                            margin={{
                              top: 20,
                              right: 20,
                              left: 10,
                              bottom: 10,
                            }}
                          >

                            <CartesianGrid
                              stroke={COLORS.grid}
                              strokeDasharray="4 4"
                              vertical={false}
                            />

                            <XAxis
                              dataKey="skill"
                              stroke={COLORS.muted}
                            />

                            <YAxis
                              stroke={COLORS.muted}
                              tickFormatter={(value) =>
                                `₹${formatNumber(value)}`
                              }
                            />

                            <Tooltip
                              contentStyle={tooltipStyle}
                              formatter={(value) => [
                                formatCurrency(value),
                                "Average offered wage",
                              ]}
                            />

                            <Bar
                              dataKey="average_wage"
                              name="Average offered wage"
                              fill={COLORS.orange}
                              radius={[6, 6, 0, 0]}
                              maxBarSize={90}
                            />

                          </BarChart>

                        </ResponsiveContainer>

                      </div>
                    )}

                  </ChartCard>

                  <ChartCard
                    title="Detailed wage analysis"
                    subtitle="Published skill-level wage estimates"
                    wide
                  >

                    {!data.wage_analysis.length ? (
                      <PublicEmptyChart />
                    ) : (
                      <div className="pa-table-wrapper">

                        <table className="pa-table">

                          <thead>
                            <tr>
                              <th>Skill</th>
                              <th>Average offered wage</th>
                              <th>Sample job postings</th>
                            </tr>
                          </thead>

                          <tbody>

                            {data.wage_analysis.map(
                              (row) => (
                                <tr key={row.skill}>

                                  <td>
                                    {row.skill}
                                  </td>

                                  <td>
                                    {formatCurrency(
                                      row.average_wage
                                    )}
                                  </td>

                                  <td>
                                    {formatNumber(
                                      row.sample_size
                                    )}
                                  </td>

                                </tr>
                              )
                            )}

                          </tbody>

                        </table>

                      </div>
                    )}

                  </ChartCard>

                </div>

              </section>

            </>
          )}


          {/* DATA INTERPRETATION */}

          <section className="pa-information">

            <div className="pa-information-heading">

              <PublicIcon type="info" />

              <h2>
                Understanding these insights
              </h2>

            </div>

            <div className="pa-information-grid">

              <div>
                <h3>Historical demand</h3>

                <p>
                  Worker positions represent
                  historical recruitment requests,
                  not currently unfilled vacancies.
                </p>
              </div>

              <div>
                <h3>Offered wages</h3>

                <p>
                  Wage estimates reflect advertised
                  job offers and do not represent
                  verified payments or guaranteed
                  market rates.
                </p>
              </div>

              <div>
                <h3>Public reporting thresholds</h3>

                <p>
                  Small groups are excluded from
                  detailed reporting. Published
                  chart totals may therefore differ
                  from overall statistics.
                </p>
              </div>

              <div>
                <h3>Trend interpretation</h3>

                <p>
                  Missing months do not necessarily
                  indicate zero activity. Completed
                  work trends use scheduled job
                  dates rather than actual completion
                  timestamps.
                </p>
              </div>

            </div>

          </section>

          <footer className="pa-footer">

            <PublicIcon type="shield" />

            <span>
              SkillPulse Public Analytics ·
              Aggregated platform statistics
            </span>

          </footer>

        </>
      )}

    </main>
  );
}