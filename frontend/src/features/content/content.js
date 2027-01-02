// Data, rules and mock API. Replace the bodies of `api` with real Admin API calls.
const f = (key, label, type = "text", extra = {}) => ({ key, label, type, ...extra });

export const TABS = {
  places: { label: "Cities and places", fields: [
    f("name", "Name"), f("district", "District"),
    f("latitude", "Latitude", "number"), f("longitude", "Longitude", "number")] },
  routes: { label: "Popular routes", fields: [
    f("from", "From", "place"), f("to", "To", "place")] },
  legal: { label: "Legal", publish: true, fields: [
    f("title", "Document", "select", { options: ["Terms of use", "Privacy policy", "Cost-sharing wording", "Driver acknowledgement"] }),
    f("effectiveDate", "Effective date", "date"), f("body", "Text", "textarea"),
    f("askAgain", "Ask users to accept again", "checkbox", { optional: true })] },
  help: { label: "Help and safety tips", publish: true, fields: [
    f("type", "Type", "select", { options: ["FAQ", "Safety tip"] }),
    f("title", "Title"), f("body", "Text", "textarea")] },
  banners: { label: "Home banners", fields: [
    f("title", "Title"), f("image", "Image URL", "url"), f("link", "Link", "url"),
    f("startDate", "Start date", "date"), f("endDate", "End date", "date"),
    f("audience", "Audience", "select", { options: ["All users", "Passengers", "Drivers"] })] },
};

const db = {
  places: [
    { id: 1, name: "Matara", district: "Matara", latitude: 5.9485, longitude: 80.5353, active: true },
    { id: 2, name: "Galle", district: "Galle", latitude: 6.0535, longitude: 80.221, active: true },
    { id: 3, name: "Colombo", district: "Colombo", latitude: 6.9271, longitude: 79.8612, active: true },
  ],
  routes: [{ id: 4, from: "Matara", to: "Colombo", active: true }],
  legal: [], help: [], banners: [],
};
let nextId = 10;
const copy = (x) => JSON.parse(JSON.stringify(x));

export const api = {
  async list(tab) { return copy(db[tab]); },
  async save(tab, item) {
    const old = db[tab].find((r) => r.id === item.id);
    // Published legal text is never overwritten: editing it makes a new draft version.
    if (old && !(tab === "legal" && old.status === "Published")) Object.assign(old, item);
    else {
      const version = tab === "legal"
        ? Math.max(0, ...db.legal.filter((r) => r.title === item.title).map((r) => r.version)) + 1
        : undefined;
      db[tab].push({ active: true, ...item, id: nextId++, version,
        status: TABS[tab].publish ? "Draft" : undefined });
    }
  },
  async patch(tab, id, changes) { Object.assign(db[tab].find((r) => r.id === id), changes); },
  async reorder(tab, from, to) { db[tab].splice(to, 0, ...db[tab].splice(from, 1)); },
};

export function validate(tab, item, rows) {
  const missing = TABS[tab].fields.find((x) => !x.optional && !String(item[x.key] ?? "").trim());
  if (missing) return `Enter ${missing.label.toLowerCase()}.`;
  const others = rows.filter((r) => r.id !== item.id);
  if (tab === "places") {
    if (!(Math.abs(item.latitude) <= 90 && Math.abs(item.longitude) <= 180)) return "Coordinates are out of range.";
    if (others.some((r) => r.name.toLowerCase() === item.name.trim().toLowerCase())) return "This place already exists.";
  }
  if (tab === "routes") {
    if (item.from === item.to) return "From and To must be different.";
    if (others.some((r) => r.from === item.from && r.to === item.to)) return "This route already exists.";
  }
  if (tab === "banners" && item.endDate < item.startDate) return "End date is before start date.";
  return "";
}

// Simple CSV: name,district,latitude,longitude (no commas inside values).
export function parseCsv(text, existing) {
  const rows = [], errors = [];
  text.trim().split(/\r?\n/).slice(1).forEach((line, i) => {
    const [name = "", district = "", latitude = "", longitude = ""] = line.split(",").map((v) => v.trim());
    const item = { name, district, latitude, longitude };
    const error = validate("places", item, [...existing, ...rows]);
    if (error) errors.push(`Line ${i + 2}: ${error}`);
    else rows.push(item);
  });
  return { rows, errors };
}