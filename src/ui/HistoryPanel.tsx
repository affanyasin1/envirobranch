import { useState } from "react";
import type { Checkpoint } from "./checkpoints";

export function HistoryPanel({ entries, message, onCreate, onRestore, onDelete, onClose }: {
  entries: Checkpoint[]; message: string | null;
  onCreate: (label: string) => void; onRestore: (entry: Checkpoint) => void;
  onDelete: (id: string) => void; onClose: () => void;
}) {
  const [label, setLabel] = useState("");
  const exportEntry = (entry: Checkpoint) => {
    const url = URL.createObjectURL(new Blob([entry.data], { type: "application/json" }));
    const link = document.createElement("a"); link.href = url; link.download = `checkpoint-${entry.seed}-${entry.minute}.json`; link.click(); URL.revokeObjectURL(url);
  };
  return <div className="modal" role="dialog" aria-modal="true" aria-label="Simulation history">
    <div className="modal-card history-card">
      <h2>Simulation history</h2>
      <p className="hint">Named checkpoints keep the world, residents, RNG, filter state, initial scenario and chart samples. Restore resumes paused. A backup of the current session is saved before restoring.</p>
      <p className="hint">Stored only in this browser and site address: 10 named checkpoints and 2 rotating automatic/recovery entries. Export JSON to share or keep a durable copy. Compare and batch result tables are not included.</p>
      <div className="checkpoint-create">
        <input aria-label="Checkpoint name" value={label} maxLength={80} placeholder="e.g. Before installing the filter" onChange={(e) => setLabel(e.target.value)} />
        <button className="primary" onClick={() => onCreate(label)}>Create checkpoint</button>
      </div>
      {message && <p className="hint" role="status">{message}</p>}
      {!entries.length && <p>No checkpoints yet. Create one now, or start playback to enable automatic recovery saves.</p>}
      <div className="checkpoint-list">{entries.map((entry) => {
        const day = Math.floor(entry.minute / 1440) + 1;
        const hour = Math.floor(entry.minute % 1440 / 60); const minute = entry.minute % 60;
        return <article className="checkpoint-entry" key={entry.id}>
          <strong>{entry.label}</strong>
          <p className="hint">Day {day} · {String(hour).padStart(2, "0")}:{String(minute).padStart(2, "0")} · {entry.people} residents · {entry.seed} · {entry.kind}<br />{new Date(entry.createdAt).toLocaleString()}</p>
          <div className="checkpoint-actions">
            <button onClick={() => onRestore(entry)}>Restore</button>
            <button onClick={() => exportEntry(entry)}>Export JSON</button>
            <button onClick={() => { if (window.confirm(`Delete checkpoint “${entry.label}”?`)) onDelete(entry.id); }}>Delete</button>
          </div>
        </article>;
      })}</div>
      <button onClick={onClose}>Close</button>
    </div>
  </div>;
}
