/*
  SESSION EXPIRED (P26): a dialog that must be answered, then back to the sign-in page.
  The page the admin was on is sent along (location state "from"), so the sign-in page can return there.
  It is a native <dialog> opened with showModal(): focus is trapped inside and the page behind cannot be used.
  Escape does not close it, because there is nothing to go back to: the only way on is to sign in again.
*/
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { clearSessionExpired } from './sessionNotice.js';
import './systemPages.css';

export default function SessionExpiredDialog({ from = '/' }) {
  const ref = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);

  function signInAgain() {
    clearSessionExpired();
    navigate('/login', { replace: true, state: { from } });
  }

  return (
    <div className="sp-expired-page">
      <dialog ref={ref} className="kit-dialog" aria-labelledby="sp-exp-title" aria-describedby="sp-exp-text"
        onCancel={(e) => e.preventDefault()}>
        <div className="kit-dialog__body">
          <h2 id="sp-exp-title">Your session has expired</h2>
          <p id="sp-exp-text">For your security you were signed out. This happens after a period of no activity, or when an admin signs you out. Sign in again and you will come back to the page you were on.</p>
        </div>
        <div className="kit-dialog__actions">
          <button type="button" className="btn btn--primary" onClick={signInAgain} autoFocus>Sign in again</button>
        </div>
      </dialog>
    </div>
  );
}