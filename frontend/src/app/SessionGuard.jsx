import {
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';

import { Clock, LoaderCircle } from 'lucide-react';
import { useAuth } from './AuthContext.jsx';
import { api } from '../shared/api/client.js';

import './sessionGuard.css';

const IDLE_MS = 30 * 60 * 1000;
const WARNING_MS = 28 * 60 * 1000;
const KEEP_ALIVE_MS = 60 * 1000;

export default function SessionGuard({ children }) {
  const { isAuthenticated, devBypass, signOut } = useAuth();

  const [warning, setWarning] = useState(false);
  const [remaining, setRemaining] = useState(120);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const lastActivity = useRef(Date.now());
  const lastKeepAlive = useRef(0);
  const warningOpen = useRef(false);
  const pending = useRef(false);
  const signingOut = useRef(false);
  const mounted = useRef(false);
  const dialogRef = useRef(null);

  // End the current session.
  const expireSession = useCallback(async () => {
    if (signingOut.current) return;

    signingOut.current = true;

    try {
      sessionStorage.setItem(
        'sr_expired',
        'Your session expired due to inactivity. Please sign in again.'
      );
    } catch {
      // Storage may be unavailable.
    }

    await signOut();
  }, [signOut]);

  // Extend the backend inactivity deadline.
  const keepAlive = useCallback(async () => {
    if (pending.current || signingOut.current) {
      return false;
    }

    pending.current = true;

    try {
      await api.get('/admin/me');

      if (!mounted.current || signingOut.current) {
        return false;
      }

      lastKeepAlive.current = Date.now();

      return true;
    } finally {
      pending.current = false;
    }
  }, []);

  // Track user activity and check the inactivity deadline.
  useEffect(() => {
    if (!isAuthenticated || devBypass) return;

    mounted.current = true;
    lastActivity.current = Date.now();
    lastKeepAlive.current = 0;
    signingOut.current = false;

    function handleActivity(event) {
      if (
        !event.isTrusted ||
        warningOpen.current ||
        signingOut.current
      ) {
        return;
      }

      const now = Date.now();

      if (now - lastActivity.current >= IDLE_MS) {
        void expireSession();
        return;
      }

      if (now - lastActivity.current >= WARNING_MS) {
        warningOpen.current = true;
        setWarning(true);
        return;
      }

      lastActivity.current = now;

      if (now - lastKeepAlive.current >= KEEP_ALIVE_MS) {
        keepAlive().catch(() => {
          // Do not assume a failed request extended the session.
          // The API client handles authentication failures.
        });
      }
    }

    function checkInactivity() {
      if (signingOut.current) return;

      const elapsed = Date.now() - lastActivity.current;

      if (elapsed >= IDLE_MS) {
        void expireSession();
        return;
      }

      if (elapsed >= WARNING_MS) {
        warningOpen.current = true;

        setRemaining(
          Math.ceil((IDLE_MS - elapsed) / 1000)
        );

        setWarning(true);
      }
    }

    const events = [
      'pointerdown',
      'pointermove',
      'keydown',
      'scroll',
      'touchstart',
    ];

    events.forEach((event) => {
      window.addEventListener(event, handleActivity, {
        passive: true,
      });
    });

    document.addEventListener(
      'visibilitychange',
      checkInactivity
    );

    const timer = setInterval(checkInactivity, 1000);

    return () => {
      mounted.current = false;

      clearInterval(timer);

      events.forEach((event) => {
        window.removeEventListener(event, handleActivity);
      });

      document.removeEventListener(
        'visibilitychange',
        checkInactivity
      );
    };
  }, [
    isAuthenticated,
    devBypass,
    expireSession,
    keepAlive,
  ]);

  // Open an accessible modal dialog.
  useEffect(() => {
    const dialog = dialogRef.current;

    if (warning && dialog && !dialog.open) {
      dialog.showModal();
    }

    if (!warning && dialog?.open) {
      dialog.close();
    }
  }, [warning]);

  // Continue only after the backend confirms the session.
  async function staySignedIn() {
    if (busy || pending.current || signingOut.current) {
      return;
    }

    setBusy(true);
    setError('');

    try {
      const success = await keepAlive();

      if (!success || signingOut.current) return;

      lastActivity.current = Date.now();
      warningOpen.current = false;

      setWarning(false);
      setRemaining(120);
    } catch (err) {
      if (mounted.current) {
        setError(
          err.message || 'Unable to extend your session.'
        );
      }
    } finally {
      if (mounted.current) {
        setBusy(false);
      }
    }
  }

  const minutes = String(
    Math.floor(remaining / 60)
  ).padStart(2, '0');

  const seconds = String(
    remaining % 60
  ).padStart(2, '0');

  return (
    <>
      {children}

      {!devBypass && (
        <dialog
          ref={dialogRef}
          className="session-dialog"
          aria-labelledby="session-title"
          aria-describedby="session-description"
          onCancel={(event) => event.preventDefault()}
        >
          <div className="session-dialog__icon">
            <Clock size={26} />
          </div>

          <h2 id="session-title">
            Session expiring soon
          </h2>

          <p id="session-description">
            For your security, you will be signed out
            automatically due to inactivity.
          </p>

          <div className="session-dialog__timer">
            {minutes}:{seconds}
          </div>

          {error && (
            <p
              className="session-dialog__error"
              role="alert"
            >
              {error}
            </p>
          )}

          <div className="session-dialog__actions">
            <button
              type="button"
              className="session-dialog__secondary"
              onClick={signOut}
            >
              Sign out
            </button>

            <button
              type="button"
              className="session-dialog__primary"
              disabled={busy}
              onClick={staySignedIn}
            >
              {busy ? (
                <>
                  <LoaderCircle
                    size={16}
                    className="session-dialog__spinner"
                  />
                  Connecting...
                </>
              ) : (
                'Stay signed in'
              )}
            </button>
          </div>
        </dialog>
      )}
    </>
  );
}