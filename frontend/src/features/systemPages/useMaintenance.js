/*
  Reads GET /public/status (no sign-in needed) now and then. Used by MaintenanceGate and the maintenance page.
  It pauses while the browser tab is hidden and asks again as soon as the tab is shown. A failed check keeps the
  last answer, so a short network problem never flips the console into (or out of) maintenance by mistake.
*/
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../shared/api/client.js';

export default function useMaintenance(intervalMs = 60000) {
  const [state, setState] = useState({ loaded: false, failed: false, maintenance: null });
  const alive = useRef(true);

  const check = useCallback(async () => {
    try {
      const { data } = await api.get('/public/status', undefined, { auth: false });
      if (alive.current) setState({ loaded: true, failed: false, maintenance: data.maintenance });
    } catch {
      if (alive.current) setState((s) => ({ ...s, loaded: true, failed: true }));
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    check();
    const timer = setInterval(() => { if (!document.hidden) check(); }, intervalMs);
    const onVisible = () => { if (!document.hidden) check(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { alive.current = false; clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [check, intervalMs]);

  return { ...state, recheck: check };
}