import PDFDocument from 'pdfkit';

export function reportRows(data) {
  const rows = [];
  for (const [section, value] of Object.entries(data)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === 'string') rows.push([section, item, '']);
        else for (const [key, metric] of Object.entries(item)) {
          if (key !== 'label' && !Array.isArray(metric)) rows.push([section, `${item.label || item.route || ''} ${key}`.trim(), metric]);
        }
      }
    } else if (value?.series) {
      for (const series of value.series) value.labels.forEach((label, index) => rows.push([section, `${label} ${series.name}`, series.data[index]]));
    } else if (value?.values) {
      value.rows.forEach((row, ri) => value.cols.forEach((col, ci) => rows.push([section, `${row} / ${col}`, value.values[ri][ci]])));
    }
  }
  return rows;
}

function csvCell(value) {
  let text = String(value ?? '<5');
  if (typeof value === 'string' && /^[=+@\-\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export function reportCsv(data) {
  return [['Section', 'Metric', 'Value'], ...reportRows(data)].map(row => row.map(csvCell).join(',')).join('\r\n');
}

export function reportPdf(data, tab, opts) {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({ margin: 40, size: 'A4' });
    const chunks = [];
    document.on('data', chunk => chunks.push(chunk));
    document.on('end', () => resolve(Buffer.concat(chunks)));
    document.on('error', reject);
    document.fontSize(18).text(`Share-Ride Analytics - ${tab}`);
    document.fontSize(10).text(`${opts.from.toISOString()} to ${opts.to.toISOString()}`);
    document.text(`Route: ${opts.route || 'All'} | City: ${opts.city || 'All'}`);
    document.text('Aggregates only. Groups smaller than 5 are hidden.');
    document.moveDown();
    let previous = '';
    for (const [section, metric, value] of reportRows(data)) {
      if (section !== previous) {
        document.moveDown(0.5).fontSize(13).text(section);
        previous = section;
      }
      document.fontSize(10).text(`${metric}: ${value ?? '<5'}`);
    }
    document.end();
  });
}
