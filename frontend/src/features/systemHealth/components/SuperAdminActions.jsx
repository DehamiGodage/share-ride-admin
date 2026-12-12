iimport { useState } from "react";
import { runAdminAction } from "../api/systemHealthApi.js";
import ConfirmDialog from "../../../shared/components/ConfirmDialog.jsx";
import { useToast } from "../../../shared/components/useToast.js";

const ACTIONS = [
  { key: "clear-cache", label: "Clear cache" },
  { key: "retry-failed-jobs", label: "Retry failed jobs" },
  { key: "restart-service", label: "Restart service", needsService: true },
];

export default function SuperAdminActions({ onDone, services = [] }) {
  const toast = useToast();
  const [pending, setPending] = useState(null); // action awaiting confirmation
  const [reason, setReason] = useState("");
  const [service, setService] = useState("");
  const [running, setRunning] = useState(false);

  const close = () => { setPending(null); setReason(""); setService(""); };

  async function confirm() {
    setRunning(true);
    try {
      await runAdminAction(pending.key, {
        reason: reason.trim(),
        ...(pending.needsService && { service }),
      });
      toast.success(`${pending.label} requested`);
      close();
      onDone?.();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setRunning(false);
    }
  }

  const invalid = reason.trim().length < 5 || (pending?.needsService && !service);

  return (
    <section className="sh_actions">
      {ACTIONS.map((a) => (
        <button key={a.key} disabled={running} onClick={() => setPending(a)}>
          {a.label}
        </button>
      ))}

      <ConfirmDialog
        open={!!pending}
        title={`Run "${pending?.label}"?`}
        confirmLabel="Run"
        confirmDisabled={invalid || running}
        onConfirm={confirm}
        onCancel={close}
      >
        {pending?.needsService && (
          <select value={service} onChange={(e) => setService(e.target.value)}>
            <option value="">Select service…</option>
            {services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
        <textarea
          placeholder="Reason (required, recorded in audit log)"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </ConfirmDialog>
    </section>
  );
}