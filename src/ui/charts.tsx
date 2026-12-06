// Minimal dependency-free SVG charts: line, bar, and pie (donut).
// All charts are pure functions over plain data.

export type Series = {
  label: string;
  color: string;
  points: { x: number; y: number }[];
};

export type BarDatum = { label: string; value: number; color: string };
export type PieDatum = { label: string; value: number; color: string };

function axisTicks(min: number, max: number, count: number): number[] {
  if (min === max) return [min];
  const out: number[] = [];
  for (let i = 0; i <= count; i++) out.push(min + ((max - min) * i) / count);
  return out;
}

export function LineChart({
  series,
  yMin,
  yMax,
  xLabel = "minutes",
}: {
  series: Series[];
  yMin?: number;
  yMax?: number;
  xLabel?: string;
}) {
  const W = 640;
  const H = 220;
  const pad = { l: 40, r: 12, t: 12, b: 26 };

  let xMin = 0;
  let xMax = 1;
  for (const s of series) for (const p of s.points) {
    xMin = Math.min(xMin, p.x);
    xMax = Math.max(xMax, p.x);
  }
  let lo = yMin ?? Infinity;
  let hi = yMax ?? -Infinity;
  for (const s of series) for (const p of s.points) {
    lo = Math.min(lo, p.y);
    hi = Math.max(hi, p.y);
  }
  if (!isFinite(lo) || !isFinite(hi)) { lo = 0; hi = 1; }
  if (hi === lo) { hi = lo + 1; lo = lo - 1; }

  const sx = (x: number) => pad.l + ((x - xMin) / Math.max(1, xMax - xMin)) * (W - pad.l - pad.r);
  const sy = (y: number) => pad.t + (1 - (y - lo) / (hi - lo)) * (H - pad.t - pad.b);

  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Line chart">
        {axisTicks(lo, hi, 4).map((t) => (
          <g key={t}>
            <line x1={pad.l} y1={sy(t)} x2={W - pad.r} y2={sy(t)} stroke="#22303e" strokeWidth={1} />
            <text x={pad.l - 4} y={sy(t) + 3} textAnchor="end" fontSize={10} fill="#8fa3b3">
              {t.toFixed(t < 10 && t > -10 ? 1 : 0)}
            </text>
          </g>
        ))}
        {axisTicks(xMin, xMax, 5).map((t) => (
          <text key={`x${t}`} x={sx(t)} y={H - 8} textAnchor="middle" fontSize={10} fill="#8fa3b3">
            {Math.round(t)}
          </text>
        ))}
        {series.map((s) => {
          const d = s.points.map((p, i) => `${i === 0 ? "M" : "L"}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(" ");
          return <path key={s.label} d={d} fill="none" stroke={s.color} strokeWidth={2} />;
        })}
      </svg>
      <div className="legend-row">
        {series.map((s) => (
          <span key={s.label}><span className="swatch" style={{ background: s.color }} />{s.label}</span>
        ))}
        <span style={{ marginLeft: "auto" }}>{xLabel}</span>
      </div>
    </div>
  );
}

export function BarChart({ data }: { data: BarDatum[] }) {
  const W = 640;
  const H = 220;
  const pad = { l: 44, r: 12, t: 14, b: 28 };
  const max = Math.max(1, ...data.map((d) => d.value));
  const bw = (W - pad.l - pad.r) / Math.max(1, data.length);
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Bar chart">
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const y = pad.t + (1 - f) * (H - pad.t - pad.b);
          return (
            <g key={f}>
              <line x1={pad.l} y1={y} x2={W - pad.r} y2={y} stroke="#22303e" strokeWidth={1} />
              <text x={pad.l - 5} y={y + 3} textAnchor="end" fontSize={10} fill="#8fa3b3">
                {(max * f).toFixed(f === 0 ? 0 : 1)}
              </text>
            </g>
          );
        })}
        {data.map((d, i) => {
          const h = (d.value / max) * (H - pad.t - pad.b);
          const x = pad.l + i * bw + bw * 0.18;
          const y = pad.t + (H - pad.t - pad.b) - h;
          return (
            <g key={d.label}>
              <rect x={x} y={y} width={bw * 0.64} height={Math.max(0, h)} fill={d.color} rx={2} />
              <text x={x + bw * 0.32} y={y - 5} textAnchor="middle" fontSize={10} fill="#dce6ee">
                {d.value.toFixed(d.value >= 100 ? 0 : 1)}
              </text>
              <text x={x + bw * 0.32} y={H - 10} textAnchor="middle" fontSize={10} fill="#8fa3b3">
                {d.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function PieChart({ data }: { data: PieDatum[] }) {
  const W = 240;
  const H = 240;
  const cx = W / 2;
  const cy = H / 2;
  const r = 84;
  const total = data.reduce((a, d) => a + d.value, 0);
  if (total <= 0) return <p className="hint">No data yet.</p>;

  const polar = (a: number, rad: number) => [cx + rad * Math.cos(a), cy + rad * Math.sin(a)] as const;
  let angle = -Math.PI / 2;
  const arcs = data
    .filter((d) => d.value > 0)
    .map((d) => {
      const a0 = angle;
      const a1 = angle + (d.value / total) * Math.PI * 2;
      angle = a1;
      return { d, a0, a1 };
    });

  return (
    <div className="chart pie">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Pie chart">
        {arcs.map(({ d, a0, a1 }) => {
          const [x0, y0] = polar(a0, r);
          const [x1, y1] = polar(a1, r);
          const large = a1 - a0 > Math.PI ? 1 : 0;
          const path = `M ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1} L ${cx} ${cy} Z`;
          return <path key={d.label} d={path} fill={d.color} stroke="#10161d" strokeWidth={1.5} />;
        })}
        <circle cx={cx} cy={cy} r={r * 0.56} fill="#10161d" />
        <text x={cx} y={cy - 4} textAnchor="middle" fontSize={20} fill="#dce6ee" fontWeight={600}>
          {total.toFixed(total >= 100 ? 0 : 1)}
        </text>
        <text x={cx} y={cy + 14} textAnchor="middle" fontSize={9} fill="#8fa3b3">total</text>
      </svg>
      <div className="legend-row">
        {arcs.map(({ d }) => (
          <span key={d.label}>
            <span className="swatch" style={{ background: d.color }} />
            {d.label} · {((d.value / total) * 100).toFixed(0)}%
          </span>
        ))}
      </div>
    </div>
  );
}
