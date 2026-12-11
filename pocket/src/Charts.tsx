// Small charts for "Dig deeper", drawn as plain SVG (no chart library, so they work offline and stay light).
// Only real numbers from the research are drawn, each with its source underneath.
import type { Report } from "./research";

type Chart = Report["numbers"][number];
const fmt = (v: number) => (Math.abs(v) >= 1e9 ? (v / 1e9).toFixed(1).replace(/\.0$/, "") + "bn" : Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1).replace(/\.0$/, "") + "m" : Math.abs(v) >= 1e4 ? Math.round(v / 1e3) + "k" : Number.isInteger(v) ? v.toLocaleString() : v.toFixed(v < 10 ? 2 : 1));
const withUnit = (v: number, unit: string) => (/^[£$€¥]$/.test(unit) ? unit + fmt(v) : unit === "%" ? fmt(v) + "%" : fmt(v) + (unit ? " " + unit : ""));

export function ChartView({ c, source }: { c: Chart; source?: { title: string; url: string } }) {
  return (
    <figure className="chart">
      <figcaption className="chart-title">{c.title}{c.unit && !/^[£$€¥%]$/.test(c.unit) ? <span> ({c.unit})</span> : null}</figcaption>
      {c.kind === "line" && c.points.length >= 3 ? <Line c={c} /> : <Bars c={c} />}
      {c.note && <p className="chart-note">{c.note}</p>}
      {source && <p className="chart-src">Source: <a href={source.url} target="_blank" rel="noopener noreferrer">{source.title || new URL(source.url).hostname}</a></p>}
    </figure>
  );
}

// Horizontal bars: easy to read on a phone, and long labels fit.
function Bars({ c }: { c: Chart }) {
  const max = Math.max(...c.points.map(p => Math.abs(p.value)), 1e-9), top = c.points.reduce((a, p) => (p.value > a.value ? p : a), c.points[0]);
  return (
    <div className="bars" role="table" aria-label={c.title}>
      {c.points.map((p, i) => (
        <div className="bar-row" role="row" key={i}>
          <span className="bar-label" role="cell">{p.label}</span>
          <span className="bar-track" role="cell"><span className={"bar" + (p === top ? " top" : "")} style={{ width: `${Math.max(2, (Math.abs(p.value) / max) * 100)}%` }} /></span>
          <span className="bar-value" role="cell">{withUnit(p.value, c.unit)}</span>
        </div>
      ))}
    </div>
  );
}

// A line over time, with the first and last values marked so the change is clear without reading an axis.
function Line({ c }: { c: Chart }) {
  const W = 320, H = 150, L = 8, R = 8, T = 22, B = 26;
  const vs = c.points.map(p => p.value), lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || Math.abs(hi) || 1;
  const min = lo - span * 0.12, max = hi + span * 0.12;
  const x = (i: number) => L + (i / (c.points.length - 1)) * (W - L - R), y = (v: number) => T + (1 - (v - min) / (max - min)) * (H - T - B);
  const d = c.points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join("");
  const first = c.points[0], last = c.points[c.points.length - 1], change = first.value ? ((last.value - first.value) / Math.abs(first.value)) * 100 : 0;
  return (
    <>
      <svg className="line-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${c.title}: from ${withUnit(first.value, c.unit)} (${first.label}) to ${withUnit(last.value, c.unit)} (${last.label})`}>
        <defs><linearGradient id="lc-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--green)" stopOpacity=".28" /><stop offset="1" stopColor="var(--green)" stopOpacity="0" /></linearGradient></defs>
        {[0.25, 0.5, 0.75].map(f => <line key={f} x1={L} x2={W - R} y1={T + f * (H - T - B)} y2={T + f * (H - T - B)} className="grid" />)}
        <path d={`${d}L${x(c.points.length - 1)},${H - B}L${x(0)},${H - B}Z`} fill="url(#lc-fill)" />
        <path d={d} className="ln" />
        {c.points.map((p, i) => <circle key={i} cx={x(i)} cy={y(p.value)} r={i === 0 || i === c.points.length - 1 ? 3.5 : 2} className="pt" />)}
        <text x={x(0)} y={y(first.value) - 9} className="val" textAnchor="start">{withUnit(first.value, c.unit)}</text>
        <text x={x(c.points.length - 1)} y={y(last.value) - 9} className="val" textAnchor="end">{withUnit(last.value, c.unit)}</text>
        <text x={x(0)} y={H - 8} className="axis" textAnchor="start">{first.label}</text>
        <text x={x(c.points.length - 1)} y={H - 8} className="axis" textAnchor="end">{last.label}</text>
      </svg>
      {first.value !== 0 && <p className="chart-change">{change >= 0 ? "Up" : "Down"} {Math.abs(change) >= 10 ? Math.round(Math.abs(change)) : Math.abs(change).toFixed(1)}% from {first.label} to {last.label}</p>}
    </>
  );
}
