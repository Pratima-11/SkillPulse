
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
  EmptyChart,
  DistributionChart,
  DemandChart,
} from "./AdminAnalytics";

import "./AdminAnalytics.css";
import "./ContractorAnalytics.css";
export default function ContractorAnalytics() {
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

    setLoading(true);
    setError("");

    api.contractorAnalytics({
      days: Number(days),
      skill_id: skillId,
      location,
    })
      .then((result) => {
        if (!active) return;

        setData(result);
        setLastUpdated(new Date());
      })
      .catch((err) => {
        if (!active) return;

        setData(null);
        setError(
          err.message || "Unable to load contractor analytics."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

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
    if (!data || loading) return;

    const rows = [
      ["SkillPulse Contractor Analytics"],
      ["Generated", new Date().toISOString()],
      ["Date range", days === "0" ? "All time" : `${days} days`],
      ["Skill ID", skillId || "All skills"],
      ["Location", location || "All locations"],
      [],
    ];

    const sections = [
      ["Job performance", data.job_kpis],
      ["Recruitment performance", data.recruitment_kpis],
      ["Wage estimates", data.wage_kpis],
      ["Emergency replacement", data.replacement_kpis],
      ["Worker ratings", data.rating_kpis],
    ];

    sections.forEach(([title, values]) => {
      rows.push([title]);
      rows.push(["Metric", "Value"]);

      Object.entries(values || {}).forEach(([key, value]) => {
        rows.push([
          key.replaceAll("_", " "),
          value ?? "Not available",
        ]);
      });

      rows.push([]);
    });

    const tables = [
      ["Job statuses", data.job_status_distribution],
      ["Application statuses", data.application_distribution],
      ["Replacement statuses", data.replacement_distribution],
      ["Skill demand", data.skill_demand],
      ["Location demand", data.location_demand],
      ["Monthly trends", data.job_trends],
      ["Offered wages", data.wage_analysis],
    ];

    tables.forEach(([title, records]) => {
      rows.push([title]);

      if (records?.length) {
        const keys = Object.keys(records[0]);

        rows.push(keys);

        records.forEach((record) => {
          rows.push(keys.map((key) => record[key] ?? ""));
        });
      }

      rows.push([]);
    });

    rows.push([
      "Note",
      "Offered wages and estimated commitments are not verified payments.",
    ]);

    const escapeCell = (value) => {
      let text = String(value ?? "");

      if (/^[\s]*[=+\-@\t\r]/.test(text)) {
        text = "'" + text;
      }

      return `"${text.replaceAll('"', '""')}"`;
    };

    const csv = rows
      .map((row) => row.map(escapeCell).join(","))
      .join("\r\n");

    const blob = new Blob(["\uFEFF", csv], {
      type: "text/csv;charset=utf-8;",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download =
      `SkillPulse_Contractor_Analytics_${new Date()
        .toISOString()
        .slice(0, 10)}.csv`;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const jobs = data?.job_kpis || {};
  const recruitment = data?.recruitment_kpis || {};
  const wages = data?.wage_kpis || {};
  const replacements = data?.replacement_kpis || {};
  const ratings = data?.rating_kpis || {};

  const skills = data?.filters?.available_skills || [];
  const locations = data?.filters?.available_locations || [];

  const trends = (data?.job_trends || []).map((item) => ({
    ...item,
    label: formatMonth(item.month),
  }));

  const recruitmentStages = [
    {
      label: "Applications",
      count: jobs.total_applications || 0,
    },
    {
      label: "Selected or beyond",
      count: recruitment.successful_applications || 0,
    },
    {
      label: "Confirmed or completed",
      count:
        (recruitment.confirmed_workers || 0) +
        (recruitment.completed_assignments || 0),
    },
    {
      label: "Completed",
      count: recruitment.completed_assignments || 0,
    },
  ];

  return (
    <div className="contractor-analytics">

      <header className="ca-header">
        <div>
          <span className="ca-eyebrow">
            SKILLPULSE · CONTRACTOR INTELLIGENCE
          </span>

          <h1>Hiring Analytics</h1>

          <p>
            Understand your hiring performance, workforce demand,
            recruitment outcomes and offered wages.
          </p>
        </div>

        <div className="ca-header-actions">
          <button
            type="button"
            className="ca-refresh"
            disabled={loading}
            onClick={() => setRefreshKey((value) => value + 1)}
          >
            Refresh
          </button>

          <button
            type="button"
            className="ca-export"
            disabled={!data || loading}
            onClick={exportCSV}
          >
            Export CSV
          </button>
        </div>
      </header>

      <div className="ca-filters">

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
            onChange={(event) => setSkillId(event.target.value)}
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
            onChange={(event) => setLocation(event.target.value)}
          >
            <option value="">All locations</option>

            {locations.map((area) => (
              <option key={area} value={area}>
                {area}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          className="ca-reset"
          onClick={resetFilters}
        >
          Reset filters
        </button>
      </div>

      {lastUpdated && !loading && !error && (
        <p className="ca-updated">
          Last updated: {lastUpdated.toLocaleString("en-IN")}
          {" · "}Your account records only
        </p>
      )}

      {loading && (
        <div className="ca-state" role="status">
          Loading your hiring analytics...
        </div>
      )}

      {error && (
        <div className="ca-state ca-error" role="alert">
          <strong>Unable to load analytics</strong>
          <p>{error}</p>

          <button
            type="button"
            onClick={() => setRefreshKey((value) => value + 1)}
          >
            Try again
          </button>
        </div>
      )}

      {!loading && !error && data && (
        <>
          <section className="aa-section-heading">
            <h2>Hiring overview</h2>
            <p>Performance of your filtered job postings.</p>
          </section>

          <div className="aa-kpi-grid">
            <KpiCard
              label="Total jobs"
              value={formatNumber(jobs.total_jobs)}
              description="Job postings created"
              symbol="07"
            />

            <KpiCard
              label="Active jobs"
              value={formatNumber(jobs.active_jobs)}
              description="Currently active postings"
              symbol="08"
            />

            <KpiCard
              label="Worker positions"
              value={formatNumber(jobs.total_positions)}
              description="Total requested positions"
              symbol="09"
            />

            <KpiCard
              label="Applications"
              value={formatNumber(jobs.total_applications)}
              description="Applications received"
              symbol="10"
            />

            <KpiCard
              label="Completed jobs"
              value={formatNumber(jobs.completed_jobs)}
              description="Successfully completed postings"
              symbol="11"
            />

            <KpiCard
              label="Average match score"
              value={formatNumber(jobs.average_match_score)}
              description="Across scored applications"
              symbol="12"
            />
          </div>

          <section className="aa-section-heading">
            <h2>Recruitment performance</h2>
            <p>Current application and assignment outcomes.</p>
          </section>

          <div className="aa-kpi-grid">
            <KpiCard
              label="Unique applicants"
              value={formatNumber(recruitment.unique_applicants)}
              description="Distinct workers who applied"
              symbol="01"
            />

            <KpiCard
              label="Selected applications"
              value={formatNumber(recruitment.selected_workers)}
              description="Currently selected assignments"
              symbol="02"
            />

            <KpiCard
              label="Confirmed assignments"
              value={formatNumber(recruitment.confirmed_workers)}
              description="Applications marked confirmed"
              symbol="03"
            />

            <KpiCard
              label="Completed assignments"
              value={formatNumber(recruitment.completed_assignments)}
              description="Completed worker assignments"
              symbol="04"
            />

            <KpiCard
              label="Recruitment success"
              value={formatPercent(
                recruitment.recruitment_success_rate
              )}
              description="Selected, confirmed or completed"
              symbol="05"
            />

            <KpiCard
              label="Average worker rating"
              value={formatNumber(ratings.average_rating)}
              description={`${ratings.total_ratings || 0} ratings given`}
              symbol="06"
            />
          </div>

          {jobs.total_jobs === 0 && (
            <div className="ca-state">
              <strong>No matching job records</strong>
              <p>
                Try changing the date, skill or location filters.
              </p>

              <button type="button" onClick={resetFilters}>
                Reset filters
              </button>
            </div>
          )}

          {jobs.total_jobs > 0 && (
            <>
              <section className="aa-section-heading">
                <h2>Hiring intelligence</h2>
                <p>Explore recruitment patterns and job demand.</p>
              </section>

              <div className="aa-chart-grid">

                <ChartCard
                  title="Monthly hiring trends"
                  subtitle="Job postings grouped by creation month"
                  wide
                >
                  {trends.length ? (
                    <div className="aa-chart-container">
                      <ResponsiveContainer width="100%" height={280}>
                        <AreaChart data={trends}>
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke={COLORS.grid}
                          />

                          <XAxis dataKey="label" />
                          <YAxis allowDecimals={false} />
                          <Tooltip contentStyle={tooltipStyle} />

                          <Area
                            type="monotone"
                            dataKey="jobs_posted"
                            name="Jobs posted"
                            stroke={COLORS.orange}
                            fill={COLORS.lightOrange}
                            strokeWidth={3}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  ) : <EmptyChart />}
                </ChartCard>

                <ChartCard
                  title="Job status distribution"
                  subtitle="Current status of your job postings"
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
                  title="Recruitment stages"
                  subtitle="Current cumulative application outcomes"
                >
                  {jobs.total_applications > 0 ? (
                    <div className="ca-funnel">
                      {recruitmentStages.map((stage) => (
                        <div key={stage.label}>
                          <div className="ca-funnel-label">
                            <span>{stage.label}</span>
                            <strong>{stage.count}</strong>
                          </div>

                          <div className="ca-funnel-track">
                            <div
                              className="ca-funnel-bar"
                              style={{
                                width: `${
                                  stage.count /
                                  jobs.total_applications * 100
                                }%`,
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : <EmptyChart />}
                </ChartCard>

                <ChartCard
                  title="Job performance summary"
                  subtitle="Completion and cancellation indicators"
                >
                  <div className="ca-summary">
                    <div>
                      <span>Completion rate</span>
                      <strong>
                        {formatPercent(jobs.completion_rate)}
                      </strong>
                    </div>

                    <div>
                      <span>Cancellation rate</span>
                      <strong>
                        {formatPercent(jobs.cancellation_rate)}
                      </strong>
                    </div>

                    <div>
                      <span>Cancelled jobs</span>
                      <strong>
                        {formatNumber(jobs.cancelled_jobs)}
                      </strong>
                    </div>

                    <div>
                      <span>Pending applications</span>
                      <strong>
                        {formatNumber(
                          recruitment.pending_applications
                        )}
                      </strong>
                    </div>

                    <div>
                      <span>Rejected applications</span>
                      <strong>
                        {formatNumber(
                          recruitment.rejected_applications
                        )}
                      </strong>
                    </div>
                  </div>
                </ChartCard>

                <ChartCard
                  title="Skill-wise workforce demand"
                  subtitle="Requested workers and job postings"
                >
                  <DemandChart
                    data={data.skill_demand}
                    categoryKey="skill"
                  />
                </ChartCard>

                <ChartCard
                  title="Location-wise workforce demand"
                  subtitle="Top 10 recorded hiring areas"
                >
                  <DemandChart
                    data={data.location_demand.slice(0, 10)}
                    categoryKey="location"
                  />
                </ChartCard>
              </div>

              <section className="aa-section-heading">
                <h2>Wage intelligence</h2>
                <p>Analyse your offered wages and hiring estimates.</p>
              </section>

              <div className="ca-finance-grid">
                <KpiCard
                  label="Average offered wage"
                  value={formatCurrency(wages.average_offered_wage)}
                  description="Average wage per job posting"
                  symbol="07"
                />

                <KpiCard
                            label="Estimated offered wage budget"
                            value={formatCurrency(
                                wages.estimated_wage_commitment
                            )}
                            description="Estimated hiring cost for requested positions, excluding cancelled jobs"
                            symbol="08"
                            />
              </div>

              <div className="aa-chart-grid">
                <ChartCard
                  title="Offered wage comparison"
                  subtitle="Minimum, average and maximum offered wages"
                  wide
                >
                  {data.wage_analysis.length ? (
                    <div className="aa-chart-container">
                      <ResponsiveContainer width="100%" height={290}>
                        <BarChart data={data.wage_analysis}>
                          <CartesianGrid
                            strokeDasharray="3 3"
                            stroke={COLORS.grid}
                          />

                          <XAxis dataKey="skill" />
                          <YAxis tickFormatter={(value) => `₹${value}`} />

                          <Tooltip
                            contentStyle={tooltipStyle}
                            formatter={(value) => formatCurrency(value)}
                          />

                          <Legend />

                          <Bar
                            dataKey="minimum_wage"
                            name="Minimum"
                            fill={COLORS.lightOrange}
                          />

                          <Bar
                            dataKey="average_wage"
                            name="Average"
                            fill={COLORS.orange}
                          />

                          <Bar
                            dataKey="maximum_wage"
                            name="Maximum"
                            fill={COLORS.black}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  ) : <EmptyChart />}
                </ChartCard>
              </div>

              <section className="ca-table-card">
                <h3>Detailed wage analysis</h3>

                <div className="ca-table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Skill</th>
                        <th>Minimum</th>
                        <th>Average</th>
                        <th>Maximum</th>
                        <th>Job samples</th>
                      </tr>
                    </thead>

                    <tbody>
                      {data.wage_analysis.map((row) => (
                        <tr key={row.skill}>
                          <td>{row.skill}</td>
                          <td>{formatCurrency(row.minimum_wage)}</td>
                          <td>{formatCurrency(row.average_wage)}</td>
                          <td>{formatCurrency(row.maximum_wage)}</td>
                          <td>{row.sample_size}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}

          <section className="aa-section-heading">
            <h2>Emergency replacement analytics</h2>
            <p>Monitor recorded replacement invitation outcomes.</p>
          </section>

          <div className="aa-kpi-grid">
            <KpiCard
              label="Total invitations"
              value={formatNumber(replacements.total_invitations)}
              description="Replacement invitations sent"
              symbol="10"
            />

            <KpiCard
              label="Accepted invitations"
              value={formatNumber(replacements.accepted_invitations)}
              description="Invitations marked accepted"
              symbol="11"
            />

            <KpiCard
              label="Acceptance rate"
              value={formatPercent(replacements.acceptance_rate)}
              description="Accepted out of all invitations"
              symbol="12"
            />
          </div>

          <div className="aa-chart-grid">
            <ChartCard
              title="Replacement invitation outcomes"
              subtitle="Distribution of recorded invitation statuses"
            >
              <DistributionChart
                data={data.replacement_distribution}
                centerLabel="Invitations"
              />
            </ChartCard>

            <ChartCard
              title="Replacement activity"
              subtitle="Detailed invitation status counts"
            >
              <div className="ca-summary">
                {[
                  ["Pending", replacements.pending_invitations],
                  ["Accepted", replacements.accepted_invitations],
                  ["Rejected", replacements.rejected_invitations],
                  ["Expired", replacements.expired_invitations],
                  ["Cancelled", replacements.cancelled_invitations],
                ].map(([label, value]) => (
                  <div key={label}>
                    <span>{label}</span>
                    <strong>{formatNumber(value)}</strong>
                  </div>
                ))}
              </div>
            </ChartCard>
          </div>

          <footer className="ca-note">
            <strong>About these analytics</strong>

            <p>
              All metrics are restricted to your contractor account.
              Date filters refer to job creation dates. Recruitment
              stages represent current statuses, not historical
              conversion events. Offered wages and estimated wage budgets
              do not represent actual or verified payments.
              Replacement metrics use recorded invitation statuses.
            </p>
          </footer>
        </>
      )}
    </div>
  );
}
