
import { useEffect, useState } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
    Tooltip,
  Legend,
  Label,
} from "recharts";

import { api } from "./services/api";
import "./AdminAnalytics.css";

const COLORS = {
  orange: "#EA8525",
  darkOrange: "#C65D16",
  black: "#292522",
  cream: "#F8EFE2",
  muted: "#827568",
  lightOrange: "#F4BD7C",
  grid: "#E9E0D4",
};

const CHART_COLORS = [
  "#EA8525",
  "#292522",
  "#F4BD7C",
  "#A38A72",
  "#C65D16",
  "#D8C5AE",
  "#766B61",
  "#B49D85",
];

const tooltipStyle = {
  backgroundColor: "#FFFFFF",
  border: "1px solid #E9E0D4",
  borderRadius: "10px",
  color: "#292522",
};

function formatNumber(value) {
  return value == null
    ? "—"
    : Number(value).toLocaleString("en-IN", {
        maximumFractionDigits: 2,
      });
}

function formatPercent(value) {
  return value == null ? "—" : `${formatNumber(value)}%`;
}

function formatCurrency(value) {
  return value == null ? "—" : `₹${formatNumber(value)}`;
}

function formatStatus(value) {
  return String(value || "")
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function formatMonth(value) {
  const [year, month] = value.split("-");

  return new Date(
    Number(year),
    Number(month) - 1,
    1
  ).toLocaleDateString("en-IN", {
    month: "short",
    year: "numeric",
  });
}

function KpiCard({ label, value, description, symbol }) {
  return (
    <div className="aa-kpi-card">
      <div className="aa-kpi-top">
        <span>{label}</span>
        <span className="aa-kpi-symbol" aria-hidden="true">
          {symbol}
        </span>
      </div>

      <div className="aa-kpi-value">{value}</div>

      <div className="aa-kpi-description">
        {description}
      </div>
    </div>
  );
}

function ChartCard({ title, subtitle, children, wide = false }) {
  return (
    <section
      className={`aa-chart-card ${wide ? "aa-chart-wide" : ""}`}
    >
      <div className="aa-chart-heading">
        <h3>{title}</h3>
        <p>{subtitle}</p>
      </div>

      {children}
    </section>
  );
}

function EmptyChart() {
  return (
    <div className="aa-empty-chart">
      <span aria-hidden="true">—</span>
      <strong>No records available</strong>
      <p>Try selecting a different filter.</p>
    </div>
  );
}

function DistributionChart({ data, centerLabel = "Total" }) {
  const chartData = data
    .filter((item) => item.count > 0)
    .map((item) => ({
      ...item,
      name: formatStatus(item.status),
    }));

  const total = chartData.reduce(
    (sum, item) => sum + item.count,
    0
  );

  if (!total) return <EmptyChart />;

  return (
    <div className="aa-chart-container">
      <ResponsiveContainer width="100%" height={290}>
        <PieChart>
          <Pie
            data={chartData}
            dataKey="count"
            nameKey="name"
            innerRadius={60}
            outerRadius={92}
            paddingAngle={3}
            stroke="none"
          >

            {chartData.map((item, index) => (
              <Cell
                key={item.name}
                fill={CHART_COLORS[index % CHART_COLORS.length]}
              />
            ))}

            <Label
              position="center"
              content={({ viewBox }) => {
                if (!viewBox || viewBox.cx == null) return null;

                const { cx, cy } = viewBox;

                return (
                  <text x={cx} y={cy} textAnchor="middle">
                    <tspan
                      x={cx}
                      y={cy - 2}
                      fill="#292522"
                      fontSize="28"
                      fontWeight="750"
                    >
                      {formatNumber(total)}
                    </tspan>

                    <tspan
                      x={cx}
                      y={cy + 19}
                      fill="#786E63"
                      fontSize="11"
                      fontWeight="500"
                    >
                      {centerLabel}
                    </tspan>
                  </text>
                );
              }}
            />
          </Pie>


          <Tooltip contentStyle={tooltipStyle} />

          <Legend
            verticalAlign="bottom"
            iconType="circle"
            wrapperStyle={{ fontSize: "12px" }}
          />
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}

function DemandChart({ data, categoryKey }) {
  if (!data.length) return <EmptyChart />;

  return (
    <div className="aa-chart-container">
      <ResponsiveContainer
        width="100%"
        height={Math.max(260, data.length * 42)}
      >
        <BarChart
          data={data}
          layout="vertical"
          margin={{
            top: 10,
            right: 20,
            bottom: 10,
            left: 10,
          }}
        >
          <CartesianGrid
            strokeDasharray="3 3"
            stroke={COLORS.grid}
            horizontal={false}
          />

          <XAxis type="number" allowDecimals={false} />

          <YAxis
            type="category"
            dataKey={categoryKey}
            width={125}
            tick={{ fontSize: 11 }}
            tickFormatter={(value) =>
              value.length > 19
                ? `${value.slice(0, 19)}…`
                : value
            }
          />

          <Tooltip contentStyle={tooltipStyle} />

          <Legend wrapperStyle={{ fontSize: "12px" }} />

          <Bar
            dataKey="jobs"
            name="Jobs posted"
            fill={COLORS.black}
            radius={[0, 5, 5, 0]}
            maxBarSize={18}
          />

          <Bar
            dataKey="workers_required"
            name="Worker positions"
            fill={COLORS.orange}
            radius={[0, 5, 5, 0]}
            maxBarSize={18}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export default function AdminAnalytics() {
  const [data, setData] = useState(null);
  const [days, setDays] = useState("0");
  const [skillId, setSkillId] = useState("");
  const [location, setLocation] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [lastUpdated, setLastUpdated] = useState(null);

  useEffect(() => {
    let active = true;

    async function loadAnalytics() {
      setLoading(true);
      setError("");

      try {
        const result = await api.adminAnalytics({
          days: Number(days),
          skill_id: skillId,
          location,
        });

        if (active) {
          setData(result);
          setLastUpdated(new Date());
        }
      } catch (err) {
        if (active) {
          setError(
            err.message || "Unable to load analytics."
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

  function exportCSV() {
    if (!data || loading || error) return;

    const rows = [
      ["SkillPulse Admin Analytics"],
      ["Exported at", new Date().toISOString()],
      ["Date range (days; 0 = all time)", data.filters.days],
      ["Skill ID", data.filters.skill_id ?? "All"],
      ["Location", data.filters.location ?? "All"],
      [],
      ["Platform KPI", "Value"],
      ...Object.entries(data.platform_kpis),
      [],
      ["Job KPI", "Value"],
      ...Object.entries(data.job_kpis),
      [],
      ["Job status", "Count"],
      ...data.job_status_distribution.map((item) => [
        item.status,
        item.count,
      ]),
      [],
      ["Month", "Jobs posted"],
      ...data.job_trends.map((item) => [
        item.month,
        item.jobs_posted,
      ]),
      [],
      ["Skill", "Jobs", "Worker positions"],
      ...data.skill_demand.map((item) => [
        item.skill,
        item.jobs,
        item.workers_required,
      ]),
      [],
      [
        "Skill",
        "Average offered wage",
        "Minimum",
        "Maximum",
        "Sample size",
      ],
      ...data.wage_analysis.map((item) => [
        item.skill,
        item.average_wage,
        item.minimum_wage,
        item.maximum_wage,
        item.sample_size,
      ]),
      [],
      ["Location", "Jobs", "Worker positions"],
      ...data.location_demand.map((item) => [
        item.location,
        item.jobs,
        item.workers_required,
      ]),
      [],
      ["Application status", "Count"],
      ...data.application_distribution.map((item) => [
        item.status,
        item.count,
      ]),
      [],
      ["Verification status", "Count"],
      ...data.verification_distribution.map((item) => [
        item.status,
        item.count,
      ]),
    ];

    function escapeCSV(value) {
      let text = String(value ?? "");

      // Prevent spreadsheet formula injection.
      if (
        typeof value === "string" &&
        /^[\s]*[=+\-@]/.test(text)
      ) {
        text = "'" + text;
      }

      return `"${text.replaceAll('"', '""')}"`;
    }

    const csv = rows
      .map((row) => row.map(escapeCSV).join(","))
      .join("\r\n");

    const blob = new Blob(["\uFEFF", csv], {
      type: "text/csv;charset=utf-8;",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download =
      `SkillPulse_Analytics_${new Date()
        .toISOString()
        .slice(0, 10)}.csv`;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const platform = data?.platform_kpis || {};
  const jobs = data?.job_kpis || {};

  const trends = (data?.job_trends || []).map((item) => ({
    ...item,
    label: formatMonth(item.month),
  }));

  const skills = data?.filters?.available_skills || [];
  const locations = data?.filters?.available_locations || [];

  return (
    <div className="aa-dashboard">
      {/* Dashboard header */}

      <header className="aa-header">
        <div>
          <div className="aa-eyebrow">
            SKILLPULSE INTELLIGENCE
          </div>

          <h1>Analytics Dashboard</h1>

          <p>
            Monitor workforce demand, recruitment activity
            and platform performance.
          </p>

          <div className="aa-live-label">
            <span className="aa-live-dot" />
            {lastUpdated
              ? `Last updated: ${lastUpdated.toLocaleString("en-IN")}`
              : "Live database analytics"}
          </div>
        </div>

        <div className="aa-header-actions">
          <button
            type="button"
            className="aa-btn aa-btn-outline"
            disabled={loading}
            onClick={() => setRefreshKey((value) => value + 1)}
          >
            Refresh
          </button>

          <button
            type="button"
            className="aa-btn aa-btn-primary"
            disabled={!data || loading || Boolean(error)}
            onClick={exportCSV}
          >
            Export CSV
          </button>
        </div>
      </header>

      {/* Dashboard filters */}

      <section className="aa-filter-panel">
        <div className="aa-filter-title">
          <h3>Analytics filters</h3>
          <p>Filter job-related statistics.</p>
        </div>

        <div className="aa-filter-controls">
          <label>
            Date range
            <select
              value={days}
              onChange={(event) => setDays(event.target.value)}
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
              <option value="">All skills</option>

              {skills.map((skill) => (
                <option key={skill.id} value={skill.id}>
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
              <option value="">All locations</option>

              {locations.map((area) => (
                <option key={area} value={area}>
                  {formatStatus(area)}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            className="aa-btn aa-btn-reset"
            onClick={resetFilters}
          >
            Reset filters
          </button>
        </div>
      </section>

      {/* Loading and error states */}

      {loading && (
        <div className="aa-loading" role="status">
          <div className="aa-spinner" />
          Loading workforce analytics...
        </div>
      )}

      {error && !loading && (
        <div className="aa-error" role="alert">
          <strong>Unable to load analytics</strong>
          <p>{error}</p>

          <button
            type="button"
            className="aa-btn aa-btn-primary"
            onClick={() => setRefreshKey((value) => value + 1)}
          >
            Try again
          </button>
        </div>
      )}

      {data && !loading && !error && (
        <>
          {/* Platform overview */}

          <div className="aa-section-heading">
            <h2>Workforce overview</h2>
            <p>
              Platform-wide statistics across all registered
              workers and contractors.
            </p>
          </div>

          <div className="aa-kpi-grid">
            <KpiCard
              label="Registered workers"
              value={formatNumber(platform.total_workers)}
              description="Total worker profiles"
              symbol="01"
            />

            <KpiCard
              label="Verified workers"
              value={formatNumber(platform.verified_workers)}
              description={`${formatPercent(
                platform.verification_rate
              )} verification rate`}
              symbol="02"
            />

            <KpiCard
              label="Active contractors"
              value={formatNumber(platform.active_contractors)}
              description={`${formatNumber(
                platform.total_contractors
              )} registered contractors`}
              symbol="03"
            />

            <KpiCard
              label="Average reliability"
              value={formatPercent(
                platform.average_reliability
              )}
              description="Mean worker reliability score"
              symbol="04"
            />

            <KpiCard
              label="Average experience"
              value={
                platform.average_experience == null
                  ? "—"
                  : `${formatNumber(
                      platform.average_experience
                    )} yrs`
              }
              description="Across worker profiles"
              symbol="05"
            />

            <KpiCard
              label="Average rating"
              value={
                platform.average_rating == null
                  ? "Not rated"
                  : `${formatNumber(
                      platform.average_rating
                    )}/5`
              }
              description="Based on recorded ratings"
              symbol="06"
            />
          </div>

          {/* Job analytics */}

          <div className="aa-section-heading">
            <h2>Recruitment & job performance</h2>
            <p>
              Statistics for jobs matching the selected filters.
            </p>
          </div>

          <div className="aa-kpi-grid">
            <KpiCard
              label="Total jobs"
              value={formatNumber(jobs.total_jobs)}
              description="Recorded job postings"
              symbol="07"
            />

            <KpiCard
              label="Active jobs"
              value={formatNumber(jobs.active_jobs)}
              description="Non-terminal job statuses"
              symbol="08"
            />

            <KpiCard
              label="Worker positions"
              value={formatNumber(jobs.total_positions)}
              description="Total requested workers"
              symbol="09"
            />

            <KpiCard
              label="Applications"
              value={formatNumber(jobs.total_applications)}
              description="Recorded job applications"
              symbol="10"
            />

            <KpiCard
              label="Completed jobs"
              value={formatNumber(jobs.completed_jobs)}
              description={`${formatPercent(
                jobs.completion_rate
              )} completion rate`}
              symbol="11"
            />

            <KpiCard
              label="Average match score"
              value={formatNumber(jobs.average_match_score)}
              description="Stored application match scores"
              symbol="12"
            />
          </div>

          {/* Interactive charts */}

          <div className="aa-section-heading">
            <h2>Workforce intelligence</h2>
            <p>
              Explore demand, hiring outcomes and wage patterns.
            </p>
          </div>

          <div className="aa-chart-grid">
            {jobs.total_jobs === 0 && (
  <div className="aa-no-jobs">
                <h3>No matching job records</h3>
                <p>
                  No job postings match the selected date range,
                  skill or location. Try adjusting your filters.
                </p>
                <button
                  type="button"
                  className="aa-btn aa-btn-reset"
                  onClick={resetFilters}
                >
                  Reset filters
                </button>
              </div>
            )}
            <ChartCard
              title="Monthly job posting trends"
              subtitle="Job postings grouped by creation month"
              wide
            >
              {trends.length ? (
                <div className="aa-chart-container">
                  <ResponsiveContainer width="100%" height={320}>
                    <AreaChart
                      data={trends}
                      margin={{
                        top: 20,
                        right: 25,
                        left: 0,
                        bottom: 10,
                      }}
                    >
                      <defs>
                        <linearGradient
                          id="aaTrendGradient"
                          x1="0"
                          y1="0"
                          x2="0"
                          y2="1"
                        >
                          <stop
                            offset="0%"
                            stopColor={COLORS.orange}
                            stopOpacity={0.35}
                          />

                          <stop
                            offset="100%"
                            stopColor={COLORS.orange}
                            stopOpacity={0.02}
                          />
                        </linearGradient>
                      </defs>

                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke={COLORS.grid}
                        vertical={false}
                      />

                      <XAxis dataKey="label" />

                      <YAxis allowDecimals={false} />

                      <Tooltip contentStyle={tooltipStyle} />

                      <Area
                        type="monotone"
                        dataKey="jobs_posted"
                        name="Jobs posted"
                        stroke={COLORS.orange}
                        strokeWidth={3}
                        fill="url(#aaTrendGradient)"
                        dot={{ r: 4 }}
                        activeDot={{ r: 7 }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyChart />
              )}
            </ChartCard>

            <ChartCard
              title="Job status distribution"
              subtitle="Current status of filtered job postings"
            >
              <DistributionChart
                data={data.job_status_distribution}
                centerLabel="Total jobs"
                />
            </ChartCard>

            <ChartCard
              title="Application outcomes"
              subtitle="Current recruitment application statuses"
            >
              <DistributionChart
                data={data.application_distribution}
                centerLabel="Applications"
                />
            </ChartCard>

            <ChartCard
              title="Skill-wise workforce demand"
              subtitle="Jobs and requested positions by skill"
            >
              <DemandChart
                data={data.skill_demand}
                categoryKey="skill"
              />
            </ChartCard>

            <ChartCard
              title="Location-wise demand"
              subtitle="Top 10 recorded areas by job postings"
            >
              <DemandChart
                data={data.location_demand.slice(0, 10)}
                categoryKey="location"
              />
            </ChartCard>

            <ChartCard
              title="Offered wage comparison"
              subtitle="Minimum, average and maximum offered wages"
              wide
            >
              {data.wage_analysis.length ? (
                <div className="aa-chart-container">
                  <ResponsiveContainer width="100%" height={330}>
                    <BarChart
                      data={data.wage_analysis}
                      margin={{
                        top: 15,
                        right: 20,
                        left: 10,
                        bottom: 10,
                      }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        stroke={COLORS.grid}
                        vertical={false}
                      />

                      <XAxis dataKey="skill" />

                      <YAxis
                        tickFormatter={(value) => `₹${value}`}
                      />

                      <Tooltip
                        contentStyle={tooltipStyle}
                        formatter={(value) =>
                          formatCurrency(value)
                        }
                      />

                      <Legend />

                      <Bar
                        dataKey="minimum_wage"
                        name="Minimum"
                        fill={COLORS.lightOrange}
                        radius={[5, 5, 0, 0]}
                      />

                      <Bar
                        dataKey="average_wage"
                        name="Average"
                        fill={COLORS.orange}
                        radius={[5, 5, 0, 0]}
                      />

                      <Bar
                        dataKey="maximum_wage"
                        name="Maximum"
                        fill={COLORS.black}
                        radius={[5, 5, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <EmptyChart />
              )}
            </ChartCard>

            <ChartCard
              title="Worker verification"
              subtitle="Platform-wide verification status"
            >
              <DistributionChart
                data={data.verification_distribution}
                centerLabel="Workers"
                />
            </ChartCard>

            <ChartCard
              title="Recruitment summary"
              subtitle="Additional job performance indicators"
            >
              <div className="aa-summary-list">
                <div>
                  <span>Completed assignments</span>
                  <strong>
                    {formatNumber(jobs.completed_assignments)}
                  </strong>
                </div>

                <div>
                  <span>Cancelled jobs</span>
                  <strong>
                    {formatNumber(jobs.cancelled_jobs)}
                  </strong>
                </div>

                <div>
                  <span>Cancellation rate</span>
                  <strong>
                    {formatPercent(jobs.cancellation_rate)}
                  </strong>
                </div>

                <div>
                  <span>Skills with recorded demand</span>
                  <strong>{data.skill_demand.length}</strong>
                </div>

                <div>
                  <span>Areas with recorded demand</span>
                  <strong>{data.location_demand.length}</strong>
                </div>
              </div>
            </ChartCard>
          </div>

          {/* Detailed wage analysis */}

          <section className="aa-chart-card aa-table-card">
            <div className="aa-chart-heading">
              <h3>Detailed wage analysis</h3>
              <p>
                Historical offered wages and supporting sample sizes.
              </p>
            </div>

            <div className="aa-table-scroll">
              <table className="aa-table">
                <thead>
                  <tr>
                    <th>Skill</th>
                    <th>Job samples</th>
                    <th>Minimum wage</th>
                    <th>Average wage</th>
                    <th>Maximum wage</th>
                  </tr>
                </thead>

                <tbody>
                  {data.wage_analysis.length ? (
                    data.wage_analysis.map((item) => (
                      <tr key={item.skill}>
                        <td>{item.skill}</td>
                        <td>{item.sample_size}</td>
                        <td>
                          {formatCurrency(item.minimum_wage)}
                        </td>
                        <td className="aa-wage-highlight">
                          {formatCurrency(item.average_wage)}
                        </td>
                        <td>
                          {formatCurrency(item.maximum_wage)}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5}>
                        No wage records match the selected filters.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <footer className="aa-footer-note">
            <strong>About these analytics</strong>

            <p>
              All statistics are calculated from existing
              SkillPulse database records. Offered wages are
              not verified payments. Historical workforce
              demand does not represent current vacancies.
              Workforce overview statistics remain platform-wide.
            </p>
          </footer>
        </>
      )}
    </div>
  );
}




export {
  COLORS,
  CHART_COLORS,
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
  DemandChart,
};
