const BASE = "/api/admin/system-health";

export async function fetchSystemHealth() {
  const res = await fetch(BASE);
  if (!res.ok) throw new Error(`Failed to load system health (${res.status})`);
  return res.json();
}

export async function runAdminAction(action, payload = {}) {
  const res = await fetch(`${BASE}/actions/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error("Action failed");
  return res.json();
}