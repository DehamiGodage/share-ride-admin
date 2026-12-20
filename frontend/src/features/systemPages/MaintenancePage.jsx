/*
  MAINTENANCE (P26, route /maintenance, public): the message and the expected return time.
  It checks again every 30 seconds. When maintenance is switched off the page says so and offers a way back in,
  so people do not have to guess when to refresh.
*/
import { Link } from 'react-router-dom';
import { formatDateTime } from '../../shared/utils/format.js';
import useMaintenance from './useMaintenance.js';
import './systemPages.css';

const DEFAULT_MESSAGE = 'Share-Ride Admin is being updated. Please come back shortly.';

function untilText(returnAt, now = Date.now()) {
  const ms = new Date(returnAt).getTime() - now;
  if (Number.isNaN(ms)) return '';
  if (ms <= 0) return 'It should be back any moment now.';
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `About ${Math.max(mins, 1)} minute${mins === 1 ? '' : 's'} from now.`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `About ${hrs} hour${hrs === 1 ? '' : 's'} from now.`;
  return '';
}

export default function MaintenancePage() {
  const { loaded, failed, maintenance, recheck } = useMaintenance(30000);

  return (
    <main className="sp-full">
      <section className="sp-card" aria-labelledby="sp-maint" aria-live="polite">
        {!loaded && <p>Checking the status…</p>}

        {loaded && maintenance?.enabled && (
          <>
            <p className="sp-code" aria-hidden="true">🛠</p>
            <h1 id="sp-maint">We are doing maintenance</h1>
            <p>{maintenance.message || DEFAULT_MESSAGE}</p>
            {maintenance.returnAt && (
              <p><strong>Expected back: {formatDateTime(maintenance.returnAt)}</strong><br /><span className="sp-muted">{untilText(maintenance.returnAt)}</span></p>
            )}
            <p className="sp-muted">This page checks again by itself every 30 seconds.</p>
            <div className="sp-actions"><button type="button" className="btn" onClick={recheck}>Check now</button></div>
          </>
        )}

        {loaded && maintenance && !maintenance.enabled && (
          <>
            <h1 id="sp-maint">Maintenance is finished</h1>
            <p>The console is available again.</p>
            <div className="sp-actions"><Link className="btn btn--primary" to="/">Open the console</Link></div>
          </>
        )}

        {loaded && !maintenance && failed && (
          <>
            <h1 id="sp-maint">We could not check the status</h1>
            <p>The server did not answer. This page will try again by itself.</p>
            <div className="sp-actions"><button type="button" className="btn" onClick={recheck}>Try now</button></div>
          </>
        )}
      </section>
    </main>
  );
}