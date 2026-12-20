/*
  500 SOMETHING WENT WRONG (P26): an error ID with a Copy button.
  "full" = true when it replaces the whole screen (the error boundary), false inside the app layout.
  A full reload (plain link) is used for "Dashboard" because the app's own state may be what broke.
*/
import { useState } from 'react';
import { copyText } from './errorId.js';
import './systemPages.css';

export default function ServerErrorPage({ errorId, onRetry, full = false }) {
  const [copied, setCopied] = useState('idle'); // idle | yes | no

  async function copy() {
    setCopied((await copyText(errorId)) ? 'yes' : 'no');
  }

  return (
    <main className={full ? 'sp-full' : undefined}>
      <section className="sp-card" aria-labelledby="sp-500">
        <p className="sp-code" aria-hidden="true">500</p>
        <h1 id="sp-500">Something went wrong</h1>
        <p>This page could not be shown. Nothing you did caused it, and your data is safe. Try again, and if it keeps happening, send the error ID below to the team.</p>

        <div className="sp-errid">
          <span>Error ID</span>
          <code id="sp-errid-value" className="sp-path">{errorId}</code>
          <button type="button" className="btn" onClick={copy}>Copy</button>
        </div>
        <p className="sp-muted" role="status">
          {copied === 'yes' && 'Copied.'}
          {copied === 'no' && 'Your browser did not allow copying. Select the ID and copy it by hand.'}
        </p>

        <div className="sp-actions">
          {onRetry && <button type="button" className="btn btn--primary" onClick={onRetry}>Try again</button>}
          <a className="btn" href="/">Go to the Dashboard</a>
        </div>
      </section>
    </main>
  );
}