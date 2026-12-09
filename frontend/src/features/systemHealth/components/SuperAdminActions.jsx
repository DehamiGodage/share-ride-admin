import { useState } from "react";
import { runAdminAction } from "../api/systemHealthApi";

const ACTIONS = [
  { key: "refresh-cache", label: "Clear cache" },
  { key: "retry-failed-jobs", label: "Retry failed jobs" },
  { key: "restart-service", label: "Restart service" },
];

export default function SuperAdminActions({ onDone }) {
  const [busy, setBusy] = useState(null);
  const [message, setMessage] = useState(null);

  const handleClick = async (action) => {
    if (!window.confirm(`Run "${action.label}"?`)) return;
    try {
      setBusy(action.key);
      setMessage(null);
      await runAdminAction(action.key);
      setMessage({ type: "ok", text: `${action.label} completed.` });
      onDone?.();
    } catch (e) {
      setMessage({ type: "error", text: e.message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="card">
      <h2>Super Admin Actions</h2>
      <div className="actions">
        {ACTIONS.map((a) => (
          <button key={a.key} disabled={!!busy} onClick={() => handleClick(a)}>
            {busy === a.key ? "Working…" : a.label}
          </button>
        ))}
      </div>
      {message && <p className={message.type === "ok" ? "ok-text" : "error-text"}>{message.text}</p>}
    </section>
  );
}