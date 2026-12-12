import { useCallback, useEffect, useRef, useState } from "react";
import { fetchSystemHealth } from "../api/systemHealthApi.js";

export function useSystemHealth(intervalMs = 30000) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const inFlight = useRef(false);
  const rerun = useRef(false);
  const mounted = useRef(true);

  const load = useCallback(async () => {
    if (inFlight.current) { rerun.current = true; return; }
    inFlight.current = true;
    try {
      const res = await fetchSystemHealth();
      if (!mounted.current) return;
      setData(res?.data ?? res);
      setError(null);
    } catch (err) {
      if (mounted.current) setError(err);
    } finally {
      inFlight.current = false;
      if (mounted.current) {
        setLoading(false);
        if (rerun.current) { rerun.current = false; load(); }
      }
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    load();
    const id = setInterval(load, intervalMs);
    return () => { mounted.current = false; clearInterval(id); };
  }, [load, intervalMs]);

  return { data, loading, error, refresh: load };
}