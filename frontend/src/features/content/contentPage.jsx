import { useCallback, useEffect, useState } from "react";
import { TABS, api, validate, parseCsv } from "./content";
import "./content.css";

export default function ContentPage({ canEdit = true }) {
  const [tab, setTab] = useState("places");
  return (
    <div className="content-page">
      <h1>Content and locations</h1>
      <nav className="content-tabs">
        {Object.entries(TABS).map(([key, t]) => (
          <button key={key} className={key === tab ? "on" : ""} onClick={() => setTab(key)}>{t.label}</button>
        ))}
      </nav>
      <Tab key={tab} tab={tab} canEdit={canEdit} />
    </div>
  );
}

function Tab({ tab, canEdit }) {
  const { fields, publish } = TABS[tab];
  const [rows, setRows] = useState(null);
  const [places, setPlaces] = useState([]);
  const [form, setForm] = useState(null);
  const [preview, setPreview] = useState(null);
  const [map, setMap] = useState(null);
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(null);

  const load = useCallback(async () => {
    try {
      setRows(await api.list(tab));
      setPlaces((await api.list("places")).filter((p) => p.active));
    } catch { setError("Could not load. Refresh to try again."); }
  }, [tab]);
  useEffect(() => { load(); }, [load]);

  const run = async (action) => {
    try { await action(); setError(""); await load(); }
    catch { setError("Could not save. Try again."); }
  };

  const save = (e) => {
    e.preventDefault();
    const problem = validate(tab, form, rows);
    if (problem) return setError(problem);
    run(async () => { await api.save(tab, form); setForm(null); });
  };

  const importCsv = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const result = parseCsv(await file.text(), rows);
    if (result.errors.length) return setError(result.errors.join(" "));
    run(async () => { for (const r of result.rows) await api.save("places", r); });
  };

  const input = ({ key, label, type, options }) => {
    const props = {
      value: form[key] ?? "",
      onChange: (e) => setForm({ ...form, [key]: e.target.value }),
    };
    const choices = type === "place" ? places.map((p) => p.name) : options;
    let control = <input type={type} step="any" {...props} />;
    if (choices) control = (
      <select {...props}><option value="">Choose</option>
        {choices.map((o) => <option key={o}>{o}</option>)}</select>
    );
    if (type === "textarea") control = <textarea rows="6" {...props} />;
    if (type === "checkbox") control = (
      <input type="checkbox" checked={!!form[key]}
        onChange={(e) => setForm({ ...form, [key]: e.target.checked })} />
    );
    return <label key={key}>{label}{control}</label>;
  };

  if (!rows) return <p>{error || "Loading..."}</p>;
  const columns = fields.filter((x) => !["textarea", "checkbox", "url"].includes(x.type));

  return (
    <section>
      {canEdit && (
        <div className="content-actions">
          <button className="primary" onClick={() => { setForm({}); setError(""); }}>Add new</button>
          {tab === "places" && (
            <label className="file">Import CSV<input type="file" accept=".csv" onChange={importCsv} /></label>
          )}
        </div>
      )}
      {error && <p className="content-error" role="alert">{error}</p>}

      {form && (
        <form className="content-panel" onSubmit={save} noValidate>
          {fields.map(input)}
          <div className="content-actions">
            <button className="primary">Save</button>
            <button type="button" onClick={() => { setForm(null); setError(""); }}>Cancel</button>
          </div>
        </form>
      )}

      {preview && (
        <div className="content-panel">
          <h2>{preview.title}</h2>
          <p className="content-body">{preview.body}</p>
          <div className="content-actions">
            <button className="primary" onClick={() => run(async () => {
              await api.patch(tab, preview.id, { status: "Published" }); setPreview(null);
            })}>Publish</button>
            <button onClick={() => setPreview(null)}>Close</button>
          </div>
        </div>
      )}

      {map && (
        <iframe className="content-map" title={`Map of ${map.name}`}
          src={`https://www.openstreetmap.org/export/embed.html?bbox=${+map.longitude - 0.05},${+map.latitude - 0.05},${+map.longitude + 0.05},${+map.latitude + 0.05}&marker=${map.latitude},${map.longitude}`} />
      )}

      {rows.length === 0 ? <p>Nothing here yet. Choose “Add new” to create the first item.</p> : (
        <div className="content-scroll">
          <table>
            <thead><tr>
              {columns.map((c) => <th key={c.key}>{c.label}</th>)}
              <th>Status</th><th>Actions</th>
            </tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id} draggable={canEdit && tab === "routes"}
                  onDragStart={() => setDrag(i)} onDragOver={(e) => e.preventDefault()}
                  onDrop={() => drag !== null && run(() => api.reorder(tab, drag, i))}>
                  {columns.map((c) => <td key={c.key}>{r[c.key]}</td>)}
                  <td>{publish ? r.status + (r.version ? ` (v${r.version})` : "") : r.active ? "Active" : "Disabled"}</td>
                  <td className="content-actions">
                    {tab === "places" && <button onClick={() => setMap(r)}>Map</button>}
                    {canEdit && <button onClick={() => { setForm(r); setError(""); }}>Edit</button>}
                    {canEdit && !publish && (
                      <button onClick={() => run(() => api.patch(tab, r.id, { active: !r.active }))}>
                        {r.active ? "Disable" : "Enable"}</button>
                    )}
                    {canEdit && publish && r.status === "Draft" && <button onClick={() => setPreview(r)}>Preview</button>}
                    {canEdit && tab === "help" && r.status === "Published" && (
                      <button onClick={() => run(() => api.patch(tab, r.id, { status: "Draft" }))}>Unpublish</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}