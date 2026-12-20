/*
  OFFLINE BANNER (P26): a bar at the top when the connection drops, and a short "back online" note when it returns.
  It uses the browser's online / offline events. Those can be late, so a request that fails on its own still
  shows its own "Cannot reach the server" message.
*/
import { useEffect, useState } from 'react';
import './systemPages.css';

export default function OfflineBanner() {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine !== false);
  const [justBack, setJustBack] = useState(false);

  useEffect(() => {
    let timer;
    const goOffline = () => { clearTimeout(timer); setOnline(false); setJustBack(false); };
    const goOnline = () => { setOnline(true); setJustBack(true); clearTimeout(timer); timer = setTimeout(() => setJustBack(false), 3000); };
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => { clearTimeout(timer); window.removeEventListener('offline', goOffline); window.removeEventListener('online', goOnline); };
  }, []);

  if (online && !justBack) return null;
  return online ? (
    <div className="sp-offline sp-offline--back" role="status">You are back online.</div>
  ) : (
    <div className="sp-offline" role="alert">You are offline. Changes cannot be saved until the connection returns.</div>
  );
}