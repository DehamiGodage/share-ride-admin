/*
  P21 ANALYTICS PAGE (route /analytics)
  Purpose: understand how the marketplace behaves and where to act.
  Rules:
    - Cash in Phase 1 -> no revenue or commission chart; show "Estimated cost-shared volume" labelled as Estimate.
    - Aggregates only; groups smaller than 5 are hidden to protect privacy.
    - Every chart has a Table view toggle and a Download button.
*/

import { useEffect, useState } from 'react';
import { BookmarkPlus, Download, Printer } from 'lucide-react';
import {
  ChartCard, DonutChart, ErrorState, FunnelChart, HeatGrid, HorizontalBarChart, KpiCard, LineBarChart, LoadingSkeleton, Tabs, useToast,
} from '../../shared/components';
import { api } from '../../shared/api/client.js';
import { useAuth } from '../../app/AuthContext.jsx';
import './analytics.css';

const TABS = [
  { key: 'growth', label: 'Growth' },
  { key: 'supply', label: 'Supply' },
  { key: 'demand', label: 'Demand' },
  { key: 'marketplace', label: 'Marketplace health' },
  { key: 'quality', label: 'Quality & safety' },
  { key: 'geography', label: 'Geography' },
  { key: 'fares', label: 'Fares' },
];

const SAVED_KEY = 'sr_analytics_saved_reports';

function loadSavedReports(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || '[]');
  } catch {
    return [];
  }
}

function isoDaysAgo(days) {
  return new Date(Date.now() - days * 86400000 + 330 * 60000).toISOString().slice(0, 10);
}

function seriesToRows(labels = [], series = []) {
  return labels.map((lbl, idx) => {
    const row = { label: lbl };
    series.forEach((s) => {
      row[s.name] = s.data?.[idx] ?? '';
    });
    return row;
  });
}

function seriesColumns(series = []) {
  return [{ key: 'label', header: 'Period' }, ...series.map((s) => ({ key: s.name, header: s.name }))];
}

export default function AnalyticsPage() {
  const { user, role } = useAuth();
  const key = `${SAVED_KEY}:${user?.id || 'unknown'}:${role}`;
  return <AnalyticsContent key={key} storageKey={key} />;
}

function AnalyticsContent({ storageKey }) {
  const toast = useToast();
  const [tab, setTab] = useState('growth');
  const [range, setRange] = useState('7d');
  const [from, setFrom] = useState(() => isoDaysAgo(7));
  const [to, setTo] = useState(() => isoDaysAgo(0));
  const [compare, setCompare] = useState(false);
  const [routeFilter, setRouteFilter] = useState('');
  const [cityFilter, setCityFilter] = useState('');
  const [savedReports, setSavedReports] = useState(() => loadSavedReports(storageKey));
  const [attempt, setAttempt] = useState(0);

  const queryParams = {
    from: range === 'custom' ? from : isoDaysAgo(range === '90d' ? 89 : range === '30d' ? 29 : 6),
    to: range === 'custom' ? to : isoDaysAgo(0),
    compare: compare ? 'true' : undefined,
    route: routeFilter || undefined,
    city: cityFilter || undefined,
  };

  const requestKey = `${tab}|${JSON.stringify(queryParams)}|${attempt}`;
  const [state, setState] = useState({ key: null, data: null, error: null });
  const loading = state.key !== requestKey;

  useEffect(() => {
    let stale = false;
    api
      .get(`/admin/analytics/${tab}`, queryParams)
      .then((res) => {
        if (!stale) setState({ key: requestKey, data: res.data, error: null });
      })
      .catch((err) => {
        if (!stale) setState({ key: requestKey, data: null, error: err });
      });
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestKey]);

  function saveCurrentReport() {
    const label = `${TABS.find((t) => t.key === tab)?.label} (${range}${cityFilter ? `, ${cityFilter}` : ''}${routeFilter ? `, ${routeFilter}` : ''})`;
    const next = [
      { id: Date.now(), label, tab, range, from, to, compare, routeFilter, cityFilter },
      ...savedReports.slice(0, 5),
    ];
    setSavedReports(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore storage quota
    }
    toast.success(`Saved report "${label}".`);
  }

  function applySavedReport(r) {
    setTab(r.tab);
    setRange(r.range);
    setFrom(r.from);
    setTo(r.to);
    setCompare(r.compare);
    setRouteFilter(r.routeFilter || '');
    setCityFilter(r.cityFilter || '');
  }

  async function exportReport(format) {
    if (loading || !state.data) return;
    try {
      if (format === 'pdf' && import.meta.env.VITE_USE_MOCKS === 'true') {
        window.print();
        return;
      }
      const blob = await api.get(`/admin/analytics/${tab}`, { ...queryParams, format }, { responseType: 'blob' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `analytics-${tab}.${format}`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      toast.error(error.message || 'Could not export report.');
    }
  }

  const d = state.data;
    if (!d) return;
    const rows = (d.kpis || []).map((k) => `${k.label},"${k.value}"`);
    const blob = new Blob([`Metric,Value\n${rows.join('\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `analytics-${tab}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const d = state.data || {};

  return (
    <section className="an">
      <header className="an__head">
        <div>
          <h1>Analytics</h1>
          <p className="an__sub">
            Aggregated marketplace insights. Groups smaller than 5 are hidden to protect privacy.
          </p>
        </div>

        <div className="an__head-actions an__no-print">
          <button type="button" className="btn" onClick={saveCurrentReport}>
            <BookmarkPlus size={15} aria-hidden="true" /> Save report
          </button>
          <button type="button" className="btn" onClick={() => exportReport('csv')} disabled={loading || !state.data}>
            <Download size={15} aria-hidden="true" /> Export CSV
          </button>
          <button type="button" className="btn btn--primary" onClick={() => exportReport('pdf')} disabled={loading || !state.data}>
            <Printer size={15} aria-hidden="true" /> Export PDF
          </button>
        </div>
      </header>

      <div className="an__controls an__no-print">
        <label className="an__ctrl">
          Date range
          <select value={range} onChange={(e) => setRange(e.target.value)}>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
            <option value="90d">Last 90 days</option>
            <option value="custom">Custom range</option>
          </select>
        </label>

        {range === 'custom' && (
          <>
            <label className="an__ctrl">
              From
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="an__ctrl">
              To
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
          </>
        )}

        <label className="an__ctrl">
          Route
          <select value={routeFilter} onChange={(e) => setRouteFilter(e.target.value)}>
            <option value="">All routes</option>
            <option value="Colombo-Kandy">Colombo ↔ Kandy</option>
            <option value="Matara-Colombo">Matara ↔ Colombo</option>
            <option value="Galle-Colombo">Galle ↔ Colombo</option>
            <option value="Colombo-Anuradhapura">Colombo ↔ Anuradhapura</option>
          </select>
        </label>

        <label className="an__ctrl">
          City
          <select value={cityFilter} onChange={(e) => setCityFilter(e.target.value)}>
            <option value="">All cities</option>
            <option value="Colombo">Colombo</option>
            <option value="Kandy">Kandy</option>
            <option value="Galle">Galle</option>
            <option value="Matara">Matara</option>
            <option value="Negombo">Negombo</option>
          </select>
        </label>

        <label className="an__compare">
          <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} />
          Compare to previous period
        </label>
      </div>

      {savedReports.length > 0 && (
        <div className="an__saved an__no-print">
          <span>Saved reports:</span>
          {savedReports.map((r) => (
            <span className="an__saved-pill" key={r.id}>
              <button type="button" onClick={() => applySavedReport(r)}>{r.label}</button>
            </span>
          ))}
        </div>
      )}

      <Tabs tabs={TABS} active={tab} onChange={setTab} />

      {loading && <LoadingSkeleton lines={10} />}
      {!loading && state.error && (
        <ErrorState message={state.error.message} onRetry={() => setAttempt((n) => n + 1)} />
      )}

      {!loading && !state.error && (
        <>
          {(d.unavailable || []).map(message => <p key={message} className="an__banner" role="note">{message}</p>)}
          {(d.kpis || []).length > 0 && (
            <div className="kpi-grid">
              {d.kpis.map((k) => (
                <KpiCard
                  key={k.label}
                  label={k.label}
                  value={k.value}
                  change={k.change}
                  invert={k.invert}
                  spark={k.spark}
                  hint={k.hint}
                />
              ))}
            </div>
          )}

          {tab === 'growth' && (
            <div className="an__grid">
              <div className="an__span-2">
                <ChartCard
                  title="Sign-ups per day"
                  subtitle="New mobile-app registrations"
                  privacyNotice
                  filename="growth-signups.csv"
                  columns={seriesColumns(d.signupsPerDay?.series)}
                  rows={seriesToRows(d.signupsPerDay?.labels, d.signupsPerDay?.series)}
                >
                  <LineBarChart
                    labels={d.signupsPerDay?.labels}
                    series={d.signupsPerDay?.series}
                    ariaLabel="Sign-ups per day"
                  />
                </ChartCard>
              </div>
              <ChartCard
                title="Verification funnel"
                subtitle="Registered to verified accounts"
                privacyNotice
                filename="growth-verification-funnel.csv"
                columns={[{ key: 'label', header: 'Stage' }, { key: 'value', header: 'Users' }]}
                rows={d.verificationFunnel || []}
              >
                <FunnelChart steps={d.verificationFunnel || []} />
              </ChartCard>
              <ChartCard
                title="Driver application funnel"
                subtitle="Submitted to approved drivers"
                privacyNotice
                filename="growth-driver-funnel.csv"
                columns={[{ key: 'label', header: 'Stage' }, { key: 'value', header: 'Applications' }]}
                rows={d.driverFunnel || []}
              >
                <FunnelChart steps={d.driverFunnel || []} />
              </ChartCard>
            </div>
          )}

          {tab === 'supply' && (
            <div className="an__grid">
              <ChartCard
                title="Rides published & seats offered"
                privacyNotice
                filename="supply-rides.csv"
                columns={seriesColumns(d.ridesPerDay?.series)}
                rows={seriesToRows(d.ridesPerDay?.labels, d.ridesPerDay?.series)}
              >
                <LineBarChart
                  labels={d.ridesPerDay?.labels}
                  series={d.ridesPerDay?.series}
                  ariaLabel="Rides published per day"
                />
              </ChartCard>
              <ChartCard
                title="Return & repeated ride share"
                privacyNotice
                filename="supply-series-share.csv"
                columns={[{ key: 'label', header: 'Type' }, { key: 'value', header: 'Rides' }]}
                rows={d.seriesShare || []}
              >
                <DonutChart items={d.seriesShare || []} centerLabel="Rides" />
              </ChartCard>
            </div>
          )}

          {tab === 'demand' && (
            <div className="an__grid">
              <ChartCard
                title="Searches & booking requests per day"
                privacyNotice
                filename="demand-searches.csv"
                columns={seriesColumns(d.searchesPerDay?.series)}
                rows={seriesToRows(d.searchesPerDay?.labels, d.searchesPerDay?.series)}
              >
                <LineBarChart
                  labels={d.searchesPerDay?.labels}
                  series={d.searchesPerDay?.series}
                  ariaLabel="Searches and booking requests"
                />
              </ChartCard>
              <ChartCard
                title="Driver response time distribution"
                privacyNotice
                filename="demand-response-times.csv"
                columns={[{ key: 'label', header: 'Bucket' }, { key: 'value', header: 'Requests' }]}
                rows={d.responseTimeDist || []}
              >
                <HorizontalBarChart items={d.responseTimeDist || []} />
              </ChartCard>
              <div className="an__span-2">
                <ChartCard
                  title="Unmet demand (searches with no results)"
                  subtitle="Routes where more drivers are needed"
                  privacyNotice
                  filename="demand-unmet-routes.csv"
                  columns={[
                    { key: 'route', header: 'Route' },
                    { key: 'searchesWithNoResults', header: 'Zero-result searches' },
                    { key: 'avgSeatsRequested', header: 'Avg seats requested' },
                  ]}
                  rows={d.unmetDemand || []}
                >
                  <HorizontalBarChart
                    items={(d.unmetDemand || []).map((u) => ({
                      label: u.route,
                      value: u.searchesWithNoResults,
                      hint: `avg ${u.avgSeatsRequested} seats`,
                    }))}
                  />
                </ChartCard>
              </div>
            </div>
          )}

          {tab === 'marketplace' && (
            <div className="an__grid">
              <div className="an__span-2">
                <ChartCard
                  title="Seat fill rate by day & time of day (%)"
                  privacyNotice
                  filename="marketplace-fill-heat.csv"
                  columns={[
                    { key: 'day', header: 'Day' },
                    ...(d.fillHeat?.cols || []).map((c) => ({ key: c, header: c })),
                  ]}
                  rows={(d.fillHeat?.rows || []).map((r, ri) => ({
                    day: r,
                    ...Object.fromEntries((d.fillHeat?.cols || []).map((c, ci) => [c, d.fillHeat?.values?.[ri]?.[ci] ?? '<5'])),
                  }))}
                >
                  <HeatGrid
                    rows={d.fillHeat?.rows}
                    cols={d.fillHeat?.cols}
                    values={d.fillHeat?.values}
                    unit="%"
                  />
                </ChartCard>
              </div>
              <ChartCard
                title="Cancellations by party"
                privacyNotice
                filename="marketplace-cancellations-who.csv"
                columns={[{ key: 'label', header: 'Cancelled by' }, { key: 'value', header: 'Count' }]}
                rows={d.cancellationsByWho || []}
              >
                <DonutChart items={d.cancellationsByWho || []} centerLabel="Cancelled" />
              </ChartCard>
              <ChartCard
                title="Top cancellation reasons"
                privacyNotice
                filename="marketplace-cancellations-why.csv"
                columns={[{ key: 'label', header: 'Reason' }, { key: 'value', header: 'Count' }]}
                rows={d.cancellationReasons || []}
              >
                <HorizontalBarChart items={d.cancellationReasons || []} />
              </ChartCard>
            </div>
          )}

          {tab === 'quality' && (
            <div className="an__grid">
              <ChartCard
                title="Rating distribution"
                privacyNotice
                filename="quality-ratings.csv"
                columns={[{ key: 'label', header: 'Score' }, { key: 'value', header: 'Reviews' }]}
                rows={d.ratingDistribution || []}
              >
                <HorizontalBarChart items={d.ratingDistribution || []} />
              </ChartCard>
              <ChartCard
                title="SOS acknowledgement time trend (seconds)"
                privacyNotice
                filename="quality-sos-response.csv"
                columns={seriesColumns(d.sosResponseTrend?.series)}
                rows={seriesToRows(d.sosResponseTrend?.labels, d.sosResponseTrend?.series)}
              >
                <LineBarChart
                  labels={d.sosResponseTrend?.labels}
                  series={d.sosResponseTrend?.series}
                  valueFormatter={(v) => `${v}s`}
                  ariaLabel="SOS response time trend"
                />
              </ChartCard>
            </div>
          )}

          {tab === 'geography' && (
            <div className="an__grid">
              <ChartCard
                title="Origin × destination matrix (rides)"
                subtitle="Groups < 5 suppressed (·)"
                privacyNotice
                filename="geography-od-matrix.csv"
                columns={[
                  { key: 'origin', header: 'Origin' },
                  ...(d.originDestHeat?.cols || []).map((c) => ({ key: c, header: c })),
                ]}
                rows={(d.originDestHeat?.rows || []).map((r, ri) => ({
                  origin: r,
                  ...Object.fromEntries((d.originDestHeat?.cols || []).map((c, ci) => [c, d.originDestHeat?.values?.[ri]?.[ci] ?? '<5'])),
                }))}
              >
                <HeatGrid
                  rows={d.originDestHeat?.rows}
                  cols={d.originDestHeat?.cols}
                  values={d.originDestHeat?.values}
                />
              </ChartCard>
              <ChartCard
                title="Top corridors"
                privacyNotice
                filename="geography-routes.csv"
                columns={[
                  { key: 'route', header: 'Route' },
                  { key: 'rides', header: 'Rides' },
                  { key: 'bookings', header: 'Bookings' },
                  { key: 'avgFare', header: 'Avg fare' },
                  { key: 'fillRate', header: 'Fill rate' },
                ]}
                rows={d.routesTable || []}
              >
                <HorizontalBarChart
                  items={(d.routesTable || []).map((r) => ({
                    label: r.route,
                    value: r.bookings,
                    hint: `${r.rides} rides · ${r.avgFare} · ${r.fillRate} fill`,
                  }))}
                />
              </ChartCard>
            </div>
          )}

          {tab === 'fares' && (
            <>
              <div className="an__banner" role="note" style={{ marginTop: 16 }}>
                <strong>Cash-only Phase 1 notice:</strong> Online payments and platform commissions are out of scope in Phase 1.
                Cost-shared volume is shown strictly as an <strong>estimate</strong> based on completed booking fares.
              </div>
              <div className="an__grid">
                <ChartCard
                  title="Distribution of per-seat fares (Rs.)"
                  badge="Estimate"
                  privacyNotice
                  filename="fares-distribution.csv"
                  columns={seriesColumns(d.fareDistribution?.series)}
                  rows={seriesToRows(d.fareDistribution?.labels, d.fareDistribution?.series)}
                >
                  <LineBarChart
                    labels={d.fareDistribution?.labels}
                    series={d.fareDistribution?.series}
                    ariaLabel="Per-seat fare distribution"
                  />
                </ChartCard>
                <ChartCard
                  title="Recommended price vs driver-set price"
                  privacyNotice
                  filename="fares-recommended-vs-set.csv"
                  columns={seriesColumns(d.recommendedVsSet?.series)}
                  rows={seriesToRows(d.recommendedVsSet?.labels, d.recommendedVsSet?.series)}
                >
                  <LineBarChart
                    labels={d.recommendedVsSet?.labels}
                    series={d.recommendedVsSet?.series}
                    valueFormatter={(v) => `Rs.${v}`}
                    ariaLabel="Recommended vs driver-set price"
                  />
                </ChartCard>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
