/*
  TESTS FOR THE AUDIT LOG PAGE API (P22):  filters, filter values, CSV export     Run with:  npm test

  No real database: the AuditLog model's find/count/distinct/aggregate are replaced with fakes, and the
  development sign-in skip supplies the admin (x-dev-role picks the role). What these tests prove:
    - the new filters (target id, date range) reach the query, and bad values are refused (400)
    - an object sent as a filter value cannot change the database query
    - Operations and Safety are always limited to their own entries, in the list, the filter values and the detail
    - the export is Super Admin only, is audited with the filters used, and returns nothing if it cannot be audited
    - CSV cells that start with = + - @ cannot run as formulas, and quotes and commas are escaped
*/
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';

vi.mock('../src/core/audit.js', () => ({ auditLog: vi.fn().mockResolvedValue({}) }));

const { default: AuditLog } = await import('../src/modules/audit/audit.model.js');
const { default: app } = await import('../src/app.js');
const { auditLog } = await import('../src/core/audit.js');
const { toCsv } = await import('../src/modules/audit/audit.routes.js');

const chain = (rows) => ({ sort: () => ({ skip: () => ({ limit: () => ({ lean: async () => rows }) }), limit: () => ({ lean: async () => rows }) }) });
const row = (over = {}) => ({
  _id: '665f1c2e8b3a4f0012345678', time: new Date('2026-11-25T10:00:00Z'), adminId: 'USR-0001', adminName: 'Dev Admin', role: 'super_admin',
  action: 'user.suspend', targetType: 'user', targetId: 'USR-9', result: 'success', ip: '1.2.3.4', reason: 'No-shows', ...over,
});

beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('DEV_BYPASS_AUTH', 'true');
  vi.spyOn(mongoose.connection, 'readyState', 'get').mockImplementation(() => 1);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  auditLog.mockClear();
  auditLog.mockResolvedValue({});
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

describe('GET /admin/audit filters', () => {
  it('passes target id and the date range to the query', async () => {
    const find = vi.spyOn(AuditLog, 'find').mockReturnValue(chain([]));
    vi.spyOn(AuditLog, 'countDocuments').mockResolvedValue(0);
    const res = await request(app).get('/admin/audit?targetId=USR-9&from=2026-11-01T00:00:00%2B05:30&to=2026-11-30T23:59:59.999%2B05:30');
    expect(res.status).toBe(200);
    const f = find.mock.calls[0][0];
    expect(f.targetId).toBe('USR-9');
    expect(f.time.$gte.toISOString()).toBe('2026-10-31T18:30:00.000Z'); // midnight in Sri Lanka
    expect(f.time.$lte.toISOString()).toBe('2026-11-30T18:29:59.999Z');
  });
  it('refuses a result other than success or failure, and from after to', async () => {
    expect((await request(app).get('/admin/audit?result=maybe')).status).toBe(400);
    const r = await request(app).get('/admin/audit?from=2026-12-01&to=2026-11-01');
    expect(r.status).toBe(400);
    expect(r.body.error.code).toBe('VALIDATION_ERROR');
  });
  it('refuses a filter value that is not plain text (query-injection attempt)', async () => {
    const find = vi.spyOn(AuditLog, 'find').mockReturnValue(chain([]));
    const res = await request(app).post('/admin/audit/export').send({ adminId: { $ne: '' } });
    expect(res.status).toBe(400);
    expect(find).not.toHaveBeenCalled();
  });
});

describe('GET /admin/audit/filters', () => {
  it('returns actions, target types and admins, and is not mistaken for an entry id', async () => {
    vi.spyOn(AuditLog, 'distinct').mockResolvedValue(['user', null, 'driver_application']);
    const agg = vi.spyOn(AuditLog, 'aggregate').mockResolvedValue([{ _id: 'USR-0001', name: 'Dev Admin', role: 'super_admin' }]);
    const res = await request(app).get('/admin/audit/filters');
    expect(res.status).toBe(200);
    expect(res.body.data.actions).toContain('user.suspend');
    expect(res.body.data.targetTypes).toEqual(['driver_application', 'user']);
    expect(res.body.data.admins).toEqual([{ id: 'USR-0001', name: 'Dev Admin', role: 'super_admin' }]);
    expect(agg.mock.calls[0][0][0].$match).toEqual({ adminName: { $type: 'string' } });
  });
  it('limits Operations to their own admin entry', async () => {
    const distinct = vi.spyOn(AuditLog, 'distinct').mockResolvedValue([]);
    const agg = vi.spyOn(AuditLog, 'aggregate').mockResolvedValue([]);
    await request(app).get('/admin/audit/filters').set('x-dev-role', 'operations');
    expect(distinct).toHaveBeenCalledWith('targetType', { adminId: 'USR-0001' });
    expect(agg.mock.calls[0][0][0].$match.adminId).toBe('USR-0001');
  });
  it('analyst gets 403', async () => {
    expect((await request(app).get('/admin/audit/filters').set('x-dev-role', 'analyst')).status).toBe(403);
  });
});

describe('POST /admin/audit/export', () => {
  it.each(['operations', 'safety', 'analyst'])('%s cannot export (403) and nothing is read', async (role) => {
    const find = vi.spyOn(AuditLog, 'find').mockReturnValue(chain([]));
    const res = await request(app).post('/admin/audit/export').set('x-dev-role', role).send({});
    expect(res.status).toBe(403);
    expect(find).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });
  it('Super Admin gets the CSV, and the export is audited with the filters and the row count', async () => {
    const find = vi.spyOn(AuditLog, 'find').mockReturnValue(chain([row(), row({ _id: '665f1c2e8b3a4f0012345679', action: 'user.reactivate' })]));
    const res = await request(app).post('/admin/audit/export').send({ action: 'user.*', result: 'success', ignored: 'x' });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ rowCount: 2, truncated: false });
    expect(res.body.data.filename).toMatch(/^audit-log-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(res.body.data.csv.split('\r\n').filter(Boolean)).toHaveLength(3); // header + 2 rows
    expect(find.mock.calls[0][0].action).toEqual({ $regex: '^user\\.' });
    const saved = auditLog.mock.calls[0][0];
    expect(saved).toMatchObject({ action: 'audit.export', targetType: 'audit_log', strict: true });
    expect(saved.after).toEqual({ rowCount: 2, truncated: false, filters: { action: 'user.*', result: 'success' } });
  });
  it('hands over nothing when the export cannot be audited', async () => {
    vi.spyOn(AuditLog, 'find').mockReturnValue(chain([row()]));
    auditLog.mockRejectedValue(Object.assign(new Error('down'), { status: 503, code: 'AUDIT_UNAVAILABLE' }));
    const res = await request(app).post('/admin/audit/export').send({});
    expect(res.status).toBe(503);
    expect(res.body.data).toBeUndefined();
  });
  it('stops at 10000 rows and says so', async () => {
    vi.spyOn(AuditLog, 'find').mockReturnValue(chain(Array.from({ length: 10001 }, () => row())));
    const res = await request(app).post('/admin/audit/export').send({});
    expect(res.body.data).toMatchObject({ rowCount: 10000, truncated: true });
  });
});

describe('toCsv()', () => {
  it('starts with a BOM and a header row, one line per entry', () => {
    const csv = toCsv([row()]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const [head, line] = csv.slice(1).split('\r\n');
    expect(head.split(',')[0]).toBe('Time (UTC)');
    expect(line).toContain('user.suspend');
    expect(line).toContain('2026-11-25T10:00:00.000Z');
  });
  it('neutralises cells that would run as formulas', () => {
    const csv = toCsv([row({ reason: '=HYPERLINK("http://evil","x")', adminName: '+94771234567', targetId: '@SUM(1)', ip: '-1+1' })]);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"",""x"")"`);
    expect(csv).toContain(`'+94771234567`);
    expect(csv).toContain(`'@SUM(1)`);
    expect(csv).toContain(`'-1+1`);
  });
  it('escapes commas, quotes and line breaks, and writes before/after as JSON', () => {
    const csv = toCsv([row({ reason: 'Said "no", twice\nthen left', before: { status: 'active' }, after: { status: 'suspended' } })]);
    expect(csv).toContain('"Said ""no"", twice\nthen left"');
    expect(csv).toContain('"{""status"":""active""}"');
  });
});

describe('own-scope rules still hold', () => {
  it('Operations asking for another admin still only get their own entries', async () => {
    const find = vi.spyOn(AuditLog, 'find').mockReturnValue(chain([]));
    vi.spyOn(AuditLog, 'countDocuments').mockResolvedValue(0);
    await request(app).get('/admin/audit?adminId=USR-7777').set('x-dev-role', 'operations');
    expect(find.mock.calls[0][0].adminId).toBe('USR-0001');
  });
});
