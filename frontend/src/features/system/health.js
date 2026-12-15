// Labels and formatting for the System health page (P23).
// A status is never shown by colour alone: every chip has an icon and a word.
export const STATUS = {
  ok: { label: 'Healthy', chip: 'chip--green', icon: '✓' },
  degraded: { label: 'Degraded', chip: 'chip--amber', icon: '!' },
  down: { label: 'Down', chip: 'chip--red', icon: '✕' },
  not_configured: { label: 'Not connected yet', chip: 'chip--grey', icon: '–' },
};

export const SUMMARY_TEXT = {
  ok: 'All connected services are healthy.',
  degraded: 'Some services are slow or returning errors.',
  down: 'At least one service or dependency is down.',
};

export const formatMs = (v) => {
  if (v === null || v === undefined) return '–';
  return v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`;
};

export const formatRate = (v) => (v === null || v === undefined ? '–' : `${(v * 100).toFixed(1)}%`);

export function formatUptime(seconds) {
  if (seconds === null || seconds === undefined) return '–';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d) return `${d} d ${h} h`;
  if (h) return `${h} h ${m} min`;
  return `${m} min`;
}
