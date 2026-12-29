import { api } from '../../shared/api/client.js';
export const REASON_MIN = 5;
export const REASON_MAX = 300;

// ---------------------------------------------------------------- API calls
const url = (key, tail = '') => `/admin/settings/${encodeURIComponent(key)}${tail}`;
const list = (res) => (Array.isArray(res?.data) ? res.data : []);

export const fetchSettings = async () => list(await api.get('/admin/settings'));
export const fetchCanEdit = async () => (await api.get('/admin/me'))?.user?.role === 'super_admin';
export const saveSetting = (key, body) => api.patch(url(key), body);
export const fetchHistory = async (key) => list(await api.get(url(key, '/history')));
export const revertSetting = (key, body) => api.post(url(key, '/revert'), body);
export const fetchImpact = async (key, valueJson) =>
  (await api.get(url(key, '/impact'), { value: valueJson }))?.data?.text || '';

// ---------------------------------------------------------------- dates
const dateFmt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
export const when = (v, empty = 'Never') => {
  const d = v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? dateFmt.format(d) : empty;
};
const pad = (n) => String(n).padStart(2, '0');
export const toLocalInput = (d) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

// ---------------------------------------------------------------- values: show, read, check
export const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function formatField(field, v) {
  if (v === undefined || v === null || v === '') return 'Not set';
  if (field.type === 'select') return field.options?.find((o) => String(o.value) === String(v))?.label ?? String(v);
  if (field.type === 'numberList') {
    const text = Array.isArray(v) ? v.join(', ') : String(v);
    return field.unit ? `${text} ${field.unit}` : text;
  }
  if (field.type === 'text') return String(v);
  if (field.unit === 'Rs.') return `Rs. ${v}`;
  return field.unit ? `${v} ${field.unit}` : String(v);
}

// One value: a string. Several values: a list of "Label: value" strings.
export function formatValue(setting, value = setting.value) {
  const fields = setting.fields || [];
  if (!value) return 'Not set';
  if (fields.length === 1) return formatField(fields[0], value[fields[0].key]);
  return fields.map((f) => `${f.label}: ${formatField(f, value[f.key])}`);
}

export const toInput = (v) => {
  if (v === undefined || v === null) return '';
  return Array.isArray(v) ? v.join(', ') : String(v);
};

export function rangeText(f) {
  if (f.min == null && f.max == null) return '';
  const u = f.unit && f.unit !== 'Rs.' ? ` ${f.unit}` : '';
  const p = f.unit === 'Rs.' ? 'Rs. ' : '';
  if (f.min != null && f.max != null) return `Allowed: ${p}${f.min} to ${p}${f.max}${u}`;
  return f.min != null ? `Minimum: ${p}${f.min}${u}` : `Maximum: ${p}${f.max}${u}`;
}

// Returns { value } or { error }
export function parseField(field, raw) {
  const text = String(raw ?? '').trim();

  if (field.type === 'select') {
    const opt = field.options?.find((o) => String(o.value) === text);
    return opt ? { value: opt.value } : { error: 'Choose one of the options.' };
  }
  if (field.type === 'text') {
    if (!text) return { error: 'Enter a value.' };
    if (text.length > (field.maxLength || 200)) return { error: `Use at most ${field.maxLength || 200} characters.` };
    return { value: text };
  }

  const check = (n) => {
    if (!Number.isFinite(n)) return 'Enter a number.';
    if (field.integer && !Number.isInteger(n)) return 'Use a whole number.';
    if ((field.min != null && n < field.min) || (field.max != null && n > field.max)) return rangeText(field) || 'Outside the allowed range.';
    return null;
  };

  if (field.type === 'numberList') {
    const parts = text.split(',').map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return { error: 'Enter at least one number, separated by commas.' };
    const nums = parts.map(Number);
    for (const n of nums) {
      const err = check(n);
      if (err) return { error: err };
    }
    return { value: nums };
  }

  if (text === '') return { error: 'Enter a number.' };
  const n = Number(text);
  const err = check(n);
  return err ? { error: err } : { value: n };
}
