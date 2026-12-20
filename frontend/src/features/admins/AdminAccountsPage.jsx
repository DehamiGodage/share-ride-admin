/*
  P24 ADMIN ACCOUNTS AND ROLES (route /admins)          Super Admin only

  Tab "Admins":  who can use the console, with Invite, Change role, Deactivate / Reactivate, Force sign-out and
                 Reset 2-step verification. Invites that are not accepted yet are listed under the table.
  Tab "Roles":   the four built-in roles and what each may do (read-only in this version).

  The rules are enforced by the BACKEND (at least two active Super Admins, nobody changes their own role, every
  change audited). The page only hides or disables what it already knows will be refused, and shows the server's
  message when something is refused.
  Data: GET /admin/admins, /admin/admins/invites, /admin/admins/roles. The active tab is kept in the address bar (?tab=roles).
*/
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../../app/AuthContext.jsx';
import { api } from '../../shared/api/client.js';
import { ConfirmDialog, ErrorState, LoadingSkeleton, useToast } from '../../shared/components/index.js';
import { formatDateTime } from '../../shared/utils/format.js';
import InviteDrawer from './InviteDrawer.jsx';
import RoleDrawer from './RoleDrawer.jsx';
import { AREA_LABELS, LEVEL_ICON, ROLES, ROLE_INFO, permissionCell, roleLabel } from './adminsLabels.js';
import './admins.css';

const TABS = [['admins', 'Admins'], ['roles', 'Roles']];

// What each confirm dialog says. "reasons" are quick picks; the person can also type their own.
const CONFIRMS = {
  deactivate: { title: (a) => `Deactivate ${a.name}?`, message: 'They are signed out everywhere and cannot sign in until you reactivate them.', label: 'Deactivate', danger: true, path: 'deactivate', done: (a) => `${a.name} was deactivated.`, reasons: ['Left the team', 'Role change', 'Security concern'] },
  reactivate: { title: (a) => `Reactivate ${a.name}?`, message: 'They can sign in again with their existing password and authenticator.', label: 'Reactivate', path: 'reactivate', done: (a) => `${a.name} was reactivated.`, reasons: ['Returned to the team', 'Deactivated by mistake'] },
  signout: { title: (a) => `Sign ${a.name} out everywhere?`, message: 'Every browser they are signed in on stops working at once. They can sign in again.', label: 'Sign out everywhere', path: 'force-signout', done: (a) => `${a.name} was signed out.`, reasons: ['Lost device', 'Security concern', 'Shared computer'] },
  reset2fa: { title: (a) => `Reset 2-step verification for ${a.name}?`, message: 'Their authenticator stops working and they are signed out. They get an email link (valid 48 hours) to set it up again, and cannot sign in until they do.', label: 'Reset 2-step', danger: true, path: 'reset-2fa', done: (a) => `2-step reset. An email was sent to ${a.email}.`, reasons: ['Lost phone', 'New phone', 'Security concern'] },
};

function Chip({ kind, icon, children }) {
  return <span className={`chip chip--${kind}`}><span aria-hidden="true">{icon}</span>{children}</span>;
}

export default function AdminAccountsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [sp, setSp] = useSearchParams();
  const tab = sp.get('tab') === 'roles' ? 'roles' : 'admins';

  const [state, setState] = useState({ status: 'loading', admins: [], meta: null, invites: [], error: '' });
  const [roles, setRoles] = useState({ status: 'idle', data: [], error: '' });
  const [drawer, setDrawer] = useState(null);   // { type: 'invite' } | { type: 'role', admin }
  const [confirm, setConfirm] = useState(null); // { type: key of CONFIRMS | 'revoke', admin?, invite? }

  const load = useCallback(async () => {
    try {
      const [a, i] = await Promise.all([api.get('/admin/admins'), api.get('/admin/admins/invites')]);
      setState({ status: 'ready', admins: a.data, meta: a.meta, invites: i.data, error: '' });
    } catch (err) {
      setState((s) => ({ ...s, status: 'error', error: err.message || 'Could not load the admins.' }));
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (tab !== 'roles' || roles.status !== 'idle') return;
    setRoles((r) => ({ ...r, status: 'loading' }));
    api.get('/admin/admins/roles')
      .then((b) => setRoles({ status: 'ready', data: b.data, error: '' }))
      .catch((err) => setRoles({ status: 'error', data: [], error: err.message || 'Could not load the roles.' }));
  }, [tab, roles.status]);

  function setTab(next) {
    const p = new URLSearchParams(sp);
    if (next === 'admins') p.delete('tab'); else p.set('tab', next);
    setSp(p, { replace: true });
  }

  async function runConfirm(reason) {
    const c = confirm;
    setConfirm(null);
    try {
      if (c.type === 'revoke') {
        await api.delete(`/admin/admins/invites/${c.invite.id}`);
        toast.success(`The invite for ${c.invite.email} was revoked.`);
      } else {
        const cfg = CONFIRMS[c.type];
        await api.post(`/admin/admins/${c.admin.id}/${cfg.path}`, { reason });
        toast.success(cfg.done(c.admin));
      }
    } catch (err) {
      toast.error(err.message || 'That did not work.');
    }
    load();
  }

  async function resend(invite) {
    try {
      await api.post(`/admin/admins/invites/${invite.id}/resend`, {});
      toast.success(`A new invite was sent to ${invite.email}.`);
    } catch (err) {
      toast.error(err.message || 'The invite could not be resent.');
    }
    load();
  }

  const { admins, meta, invites } = state;
  const onlyOneSuper = meta && meta.activeSuperAdmins < meta.minSuperAdmins;

  return (
    <div className="adm">
      <header className="adm__head">
        <div>
          <h1>Admin accounts</h1>
          <p className="adm__sub">Control who can use the console, and what each role may do. Every change is recorded in the audit log.</p>
        </div>
        {tab === 'admins' && <button type="button" className="btn btn--primary" onClick={() => setDrawer({ type: 'invite' })}>Invite admin</button>}
      </header>

      <div className="adm-tabs" role="tablist" aria-label="Admin accounts">
        {TABS.map(([key, label]) => (
          <button key={key} type="button" role="tab" id={`adm-tab-${key}`} aria-selected={tab === key} aria-controls={`adm-panel-${key}`}
            className={`adm-tab${tab === key ? ' adm-tab--on' : ''}`} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>

      {/* ---------- Admins ---------- */}
      {tab === 'admins' && (
        <div role="tabpanel" id="adm-panel-admins" aria-labelledby="adm-tab-admins">
          {state.status === 'loading' && <LoadingSkeleton lines={6} />}
          {state.status === 'error' && <ErrorState message={state.error} onRetry={load} />}

          {state.status === 'ready' && (
            <>
              {onlyOneSuper && (
                <p className="adm-warn" role="status">
                  Only {meta.activeSuperAdmins} active Super Admin{meta.activeSuperAdmins === 1 ? '' : 's'} exist{meta.activeSuperAdmins === 1 ? 's' : ''}. At least {meta.minSuperAdmins} are required,
                  so Super Admins cannot be demoted or deactivated until you invite another one.
                </p>
              )}

              <div className="dt">
                <div className="dt__scroll">
                  <table>
                    <caption className="sr-only">Admin accounts</caption>
                    <thead>
                      <tr>
                        <th scope="col">Name</th><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Status</th>
                        <th scope="col">2-step</th><th scope="col">Last sign-in</th><th scope="col">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {admins.map((a) => {
                        const me = a.id === user?.id;
                        const active = a.status === 'active';
                        return (
                          <tr key={a.id}>
                            <td><strong>{a.name}</strong>{me && <span className="adm-you"> (you)</span>}</td>
                            <td>{a.email}</td>
                            <td>{roleLabel(a.role)}</td>
                            <td>{active ? <Chip kind="green" icon="✓">Active</Chip> : <Chip kind="grey" icon="✕">Deactivated</Chip>}</td>
                            <td>{a.twoFactorEnabled ? <Chip kind="green" icon="✓">On</Chip> : <Chip kind="amber" icon="!">Off</Chip>}</td>
                            <td>{a.lastLoginAt ? formatDateTime(a.lastLoginAt) : <span className="adm-muted">Never</span>}</td>
                            <td>
                              {me ? (
                                <span className="adm-muted">Use My account for your own settings</span>
                              ) : (
                                <div className="adm-row-actions">
                                  <button type="button" className="btn adm-small" onClick={() => setDrawer({ type: 'role', admin: a })}>Change role<span className="sr-only"> for {a.name}</span></button>
                                  {active && <button type="button" className="btn adm-small" onClick={() => setConfirm({ type: 'signout', admin: a })}>Sign out<span className="sr-only"> {a.name} everywhere</span></button>}
                                  {active && <button type="button" className="btn adm-small" onClick={() => setConfirm({ type: 'reset2fa', admin: a })}>Reset 2-step<span className="sr-only"> for {a.name}</span></button>}
                                  {active
                                    ? <button type="button" className="btn adm-small adm-danger" onClick={() => setConfirm({ type: 'deactivate', admin: a })}>Deactivate<span className="sr-only"> {a.name}</span></button>
                                    : <button type="button" className="btn adm-small" onClick={() => setConfirm({ type: 'reactivate', admin: a })}>Reactivate<span className="sr-only"> {a.name}</span></button>}
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="dt__foot"><span>{meta.total} admin{meta.total === 1 ? '' : 's'}</span></div>
              </div>

              <section className="card adm-invites" aria-labelledby="adm-invites-h">
                <h2 id="adm-invites-h">Invites not accepted yet</h2>
                {invites.length === 0 ? (
                  <p className="adm-muted">No pending invites.</p>
                ) : (
                  <div className="adm-scroll">
                    <table className="adm-plain">
                      <thead><tr><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Invited by</th><th scope="col">Link</th><th scope="col">Actions</th></tr></thead>
                      <tbody>
                        {invites.map((i) => (
                          <tr key={i.id}>
                            <td>{i.email}<div className="adm-muted">{i.name}</div></td>
                            <td>{roleLabel(i.role)}</td>
                            <td>{i.invitedBy || '–'}</td>
                            <td>{i.expired ? <Chip kind="red" icon="✕">Expired</Chip> : <span>Valid until {formatDateTime(i.expiresAt)}</span>}</td>
                            <td>
                              <div className="adm-row-actions">
                                <button type="button" className="btn adm-small" onClick={() => resend(i)}>Resend<span className="sr-only"> to {i.email}</span></button>
                                <button type="button" className="btn adm-small adm-danger" onClick={() => setConfirm({ type: 'revoke', invite: i })}>Revoke<span className="sr-only"> invite for {i.email}</span></button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {/* ---------- Roles ---------- */}
      {tab === 'roles' && (
        <div role="tabpanel" id="adm-panel-roles" aria-labelledby="adm-tab-roles">
          <p className="adm__sub">The four built-in roles. This is read-only in this version.</p>
          {roles.status === 'loading' && <LoadingSkeleton lines={8} />}
          {roles.status === 'error' && <ErrorState message={roles.error} onRetry={() => setRoles({ status: 'idle', data: [], error: '' })} />}
          {roles.status === 'ready' && (
            <div className="dt">
              <div className="dt__scroll">
                <table>
                  <caption className="sr-only">What each role may do in each area</caption>
                  <thead>
                    <tr>
                      <th scope="col">Area</th>
                      {ROLES.map((r) => <th key={r} scope="col">{ROLE_INFO[r].label}<div className="adm-th-blurb">{ROLE_INFO[r].blurb}</div></th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {Object.keys(AREA_LABELS).map((area) => (
                      <tr key={area}>
                        <th scope="row">{AREA_LABELS[area]}</th>
                        {ROLES.map((r) => {
                          const cell = permissionCell(roles.data.find((x) => x.role === r)?.permissions?.[area]);
                          return <td key={r} className={`adm-perm adm-perm--${cell.level}`}><span aria-hidden="true">{LEVEL_ICON[cell.level]} </span>{cell.text}</td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {drawer?.type === 'invite' && <InviteDrawer onClose={() => setDrawer(null)} onInvited={load} />}
      {drawer?.type === 'role' && (
        <RoleDrawer admin={drawer.admin} onClose={() => setDrawer(null)}
          onChanged={(msg) => { setDrawer(null); toast.success(msg); load(); }} />
      )}

      {confirm && confirm.type !== 'revoke' && (
        <ConfirmDialog open title={CONFIRMS[confirm.type].title(confirm.admin)} message={CONFIRMS[confirm.type].message}
          confirmLabel={CONFIRMS[confirm.type].label} danger={Boolean(CONFIRMS[confirm.type].danger)}
          requireReason reasonOptions={CONFIRMS[confirm.type].reasons}
          onConfirm={runConfirm} onCancel={() => setConfirm(null)} />
      )}
      {confirm?.type === 'revoke' && (
        <ConfirmDialog open title="Revoke this invite?" message={`The link sent to ${confirm.invite.email} stops working.`}
          confirmLabel="Revoke invite" danger onConfirm={() => runConfirm()} onCancel={() => setConfirm(null)} />
      )}
    </div>
  );
}