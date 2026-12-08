import { http, HttpResponse, delay } from "msw";

const data = {
  updatedAt: new Date().toISOString(),
  services: [
    { id: "auth", name: "Authentication Service", status: "healthy", latencyMs: 42, uptime: "99.98%" },
    { id: "booking", name: "Booking Service", status: "degraded", latencyMs: 380, uptime: "99.40%" },
    { id: "notification", name: "Notification Service", status: "healthy", latencyMs: 55, uptime: "99.95%" },
    { id: "rideshare", name: "Rideshare Service", status: "down", latencyMs: null, uptime: "97.10%" },
  ],
  dependencies: [
    { id: "mongo", name: "MongoDB", status: "healthy" },
    { id: "redis", name: "Redis", status: "healthy" },
    { id: "rabbitmq", name: "RabbitMQ", status: "degraded" },
  ],
  providers: [
    { id: "maps", name: "Google Maps API", status: "healthy" },
    { id: "sms", name: "SMS Gateway", status: "down" },
    { id: "payment", name: "Payment Provider", status: "healthy" },
  ],
  jobs: [
    { id: "j1", name: "Send ride reminders", status: "healthy", lastRun: "2 min ago", failed: 0 },
    { id: "j2", name: "Sync driver locations", status: "degraded", lastRun: "10 min ago", failed: 3 },
  ],
  errors: [
    { id: "e1", service: "Rideshare Service", message: "Connection refused: db:27017", count: 24, lastSeen: "1 min ago" },
    { id: "e2", service: "Booking Service", message: "Timeout calling payment provider", count: 7, lastSeen: "6 min ago" },
  ],
};

export const systemHealthHandlers = [
  http.get("/api/admin/system-health", async () => {
    await delay(600);
    return HttpResponse.json({ ...data, updatedAt: new Date().toISOString() });
  }),
  http.post("/api/admin/system-health/actions/:action", async ({ params }) => {
    await delay(500);
    return HttpResponse.json({ ok: true, action: params.action });
  }),
];