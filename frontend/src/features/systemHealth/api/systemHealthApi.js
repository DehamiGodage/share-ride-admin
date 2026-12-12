import { api } from '../../../shared/api/client.js';

const BASE = '/admin/system-health';

export async function fetchSystemHealth() {
  return api.get(BASE);
}

export async function runAdminAction(action, payload = {}) {
  return api.post(`${BASE}/actions/${action}`, payload);
}