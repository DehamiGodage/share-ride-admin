import { formatDate } from '../utils/format.js';

// Field types: 'select' | 'boolean' | 'text' | 'date' | 'daterange' | 'range'
//
// A field:  { key, label, type, options?: [{ value, label }], min?, max? }
// Values:   select / boolean / text / date -> string   ('true' or 'false' for boolean)
//           daterange                      -> { from, to }   (yyyy-mm-dd)
//           range                          -> { min, max }

export function isEmpty(field, v) {
  if (field.type === 'daterange') return !v?.from && !v?.to;
  if (field.type === 'range') return (v?.min ?? '') === '' && (v?.max ?? '') === '';
  return v === undefined || v === null || v === '';
}

export const activeKeys = (fields, values = {}) => fields.filter((f) => !isEmpty(f, values[f.key])).map((f) => f.key);

export function chipValue(field, v) {
  switch (field.type) {
    case 'select':
      return field.options?.find((o) => String(o.value) === String(v))?.label ?? String(v);
    case 'boolean':
      return v === 'true' ? 'Yes' : 'No';
    case 'date':
      return formatDate(v);
    case 'daterange':
      if (v.from && v.to) return `${formatDate(v.from)} – ${formatDate(v.to)}`;
      return v.from ? `from ${formatDate(v.from)}` : `until ${formatDate(v.to)}`;
    case 'range': {
      const hasMin = (v.min ?? '') !== '';
      const hasMax = (v.max ?? '') !== '';
      if (hasMin && hasMax) return `${v.min} – ${v.max}`;
      return hasMin ? `at least ${v.min}` : `up to ${v.max}`;
    }
    default:
      return String(v);
  }
}

// Turns the filters into API query parameters, using the contract names:
//   { role: 'driver', joined: { from, to }, rating: { min, max } }
//   -> { role: 'driver', joinedFrom, joinedTo, ratingMin, ratingMax }
export function toQuery(fields, values = {}) {
  const q = {};
  fields.forEach((f) => {
    const v = values[f.key];
    if (isEmpty(f, v)) return;
    if (f.type === 'daterange') {
      if (v.from) q[`${f.key}From`] = v.from;
      if (v.to) q[`${f.key}To`] = v.to;
    } else if (f.type === 'range') {
      if ((v.min ?? '') !== '') q[`${f.key}Min`] = v.min;
      if ((v.max ?? '') !== '') q[`${f.key}Max`] = v.max;
    } else {
      q[f.key] = v;
    }
  });
  return q;
}