import { useEffect, useId, useRef, useState } from 'react';
import { Pencil, Trash2, Undo } from 'lucide-react';
import type { BoardCurve, BoardGraph, BoardStep, Scene } from '../types';
import { compileExpr } from '../lib/mathexpr';

const INK = ['#1E3A8A', '#B3261E', '#166534', '#6B21A8', '#9A3412'];
const CURVE = ['#C0261B', '#1D4ED8', '#15803D', '#7E22CE', '#C2410C'];

function Maths({ text }: { text: string }) {
    const parts = text.split(/(\^\{[^}]+\}|\^-?(?:\d+|[a-zA-Z]))/g);
    return (
        <>
            {parts.map((p, i) =>
                p.startsWith('^') ? <sup key={i}>{p.replace(/^\^\{?|\}$/g, '')}</sup> : <span key={i}>{p}</span>
            )}
        </>
    );
}

const W = 420;
const H = 330;
const L = 38;
const R = 14;
const T = 14;
const B = 30;

function niceStep(range: number): number {
    const raw = range / 6;
    const pow = Math.pow(10, Math.floor(Math.log10(raw)));
    const f = raw / pow;
    const m = f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10;
    return m * pow;
}

function ticks(min: number, max: number): number[] {
    const s = niceStep(max - min);
    const out: number[] = [];
    for (let v = Math.ceil(min / s - 1e-9) * s; v <= max + 1e-9 && out.length < 40; v += s) {
        out.push(Number((Math.round(v / s) * s).toPrecision(12)));
    }
    return out;
}

const fmt = (v: number) => String(Number(v.toPrecision(3)));

function smooth(p: number[][]): string {
    let d = 'M' + p[0][0].toFixed(1) + ' ' + p[0][1].toFixed(1);
    for (let i = 0; i < p.length - 1; i++) {
        const p0 = p[i - 1] || p[i];
        const p1 = p[i];
        const p2 = p[i + 1];
        const p3 = p[i + 2] || p2;
        const c1x = p1[0] + (p2[0] - p0[0]) / 6;
        const c1y = p1[1] + (p2[1] - p0[1]) / 6;
        const c2x = p2[0] - (p3[0] - p1[0]) / 6;
        const c2y = p2[1] - (p3[1] - p1[1]) / 6;
        d += ' C' + c1x.toFixed(1) + ' ' + c1y.toFixed(1) + ' ' + c2x.toFixed(1) + ' ' + c2y.toFixed(1) + ' ' + p2[0].toFixed(1) + ' ' + p2[1].toFixed(1);
    }
    return d;
}

function curvePath(c: BoardCurve, g: BoardGraph, mx: (x: number) => number, my: (y: number) => number): string {
    const span = g.yMax - g.yMin;
    if (c.points && c.points.length >= 2) return smooth(c.points.map((q) => [mx(q.x), my(q.y)]));
    if (!c.expr) return '';
    const f = compileExpr(c.expr);
    if (!f) return '';
    const mid = (g.yMin + g.yMax) / 2;
    const N = 360;
    let d = '';
    let pen = false;
    let prev = NaN;
    for (let i = 0; i <= N; i++) {
        const x = g.xMin + ((g.xMax - g.xMin) * i) / N;
        const y = f(x);
        const ok = Number.isFinite(y) && Math.abs(y - mid) < span * 3;
        if (!ok || (pen && Math.abs(y - prev) > span * 1.2)) {
            pen = false;
            if (!ok) {
                prev = NaN;
                continue;
            }
        }
        d += (pen ? 'L' : 'M') + mx(x).toFixed(1) + ' ' + my(y).toFixed(1) + ' ';
        pen = true;
        prev = y;
    }
    return d;
}

function GraphPanel({ graph, steps, shown }: { graph: BoardGraph; steps: BoardStep[]; shown: number }) {
    const uid = useId().replace(/:/g, '');
    const mx = (x: number) => L + ((x - graph.xMin) / (graph.xMax - graph.xMin)) * (W - L - R);
    const my = (y: number) => T + (1 - (y - graph.yMin) / (graph.yMax - graph.yMin)) * (H - T - B);
    const xt = ticks(graph.xMin, graph.xMax);
    const yt = ticks(graph.yMin, graph.yMax);
    const axisX = graph.xMin <= 0 && graph.xMax >= 0 ? mx(0) : L;
    const axisY = graph.yMin <= 0 && graph.yMax >= 0 ? my(0) : H - B;

    const curves: { key: number; d: string; color: string; label: string }[] = [];
    const marks: { key: number; x: number; y: number; label: string; color: string }[] = [];
    steps.slice(0, shown).forEach((s, i) => {
        if (s.curve) {
            const d = curvePath(s.curve, graph, mx, my);
            if (d) curves.push({ key: i, d, color: CURVE[curves.length % CURVE.length], label: s.curve.label || '' });
        }
        if (s.mark && s.mark.x >= graph.xMin && s.mark.x <= graph.xMax && s.mark.y >= graph.yMin && s.mark.y <= graph.yMax) {
            marks.push({ key: i, x: s.mark.x, y: s.mark.y, label: s.mark.label || '', color: INK[i % INK.length] });
        }
    });
    const legend = curves.filter((c) => c.label);

    return (
        <svg viewBox={'0 0 ' + W + ' ' + H} className="w-full h-full" role="img" aria-label="Graph drawn by the tutor">
            <defs>
                <clipPath id={uid}>
                    <rect x={L} y={T} width={W - L - R} height={H - T - B} />
                </clipPath>
            </defs>
            {xt.map((v) => <line key={'gx' + v} x1={mx(v)} x2={mx(v)} y1={T} y2={H - B} stroke="#E7E5DD" strokeWidth={1} />)}
            {yt.map((v) => <line key={'gy' + v} x1={L} x2={W - R} y1={my(v)} y2={my(v)} stroke="#E7E5DD" strokeWidth={1} />)}
            <rect x={L} y={T} width={W - L - R} height={H - T - B} fill="none" stroke="#D6D3C8" />
            {xt.map((v) => <text key={'tx' + v} x={mx(v)} y={H - B + 13} textAnchor="middle" fontSize={10} fill="#6B7280">{fmt(v)}</text>)}
            {yt.map((v) => <text key={'ty' + v} x={L - 5} y={my(v) + 3} textAnchor="end" fontSize={10} fill="#6B7280">{fmt(v)}</text>)}
            <line x1={L} x2={W - R} y1={axisY} y2={axisY} stroke="#111827" strokeWidth={1.8} />
            <line x1={axisX} x2={axisX} y1={T} y2={H - B} stroke="#111827" strokeWidth={1.8} />
            {graph.xLabel && <text x={W - R - 2} y={Math.min(H - B - 6, axisY - 6)} textAnchor="end" fontSize={12} fontStyle="italic" fill="#111827">{graph.xLabel}</text>}
            {graph.yLabel && <text x={axisX + 6} y={T + 12} fontSize={12} fontStyle="italic" fill="#111827">{graph.yLabel}</text>}
            <g clipPath={'url(#' + uid + ')'}>
                {curves.map((c) => (
                    <path key={c.key} d={c.d} pathLength={1} className="draw-curve" fill="none" stroke={c.color} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
                ))}
            </g>
            {marks.map((m) => (
                <g key={m.key} className="pop-in">
                    <line x1={mx(m.x)} x2={mx(m.x)} y1={my(m.y)} y2={H - B} stroke={m.color} strokeDasharray="4 3" strokeWidth={1} opacity={0.6} />
                    <line x1={L} x2={mx(m.x)} y1={my(m.y)} y2={my(m.y)} stroke={m.color} strokeDasharray="4 3" strokeWidth={1} opacity={0.6} />
                    <circle cx={mx(m.x)} cy={my(m.y)} r={5} fill={m.color} />
                    {m.label && <text x={mx(m.x) + 8} y={my(m.y) - 8} fontSize={12} fontWeight={600} fill={m.color}>{m.label}</text>}
                </g>
            ))}
            {legend.map((c, i) => (
                <g key={'lg' + c.key}>
                    <line x1={L + 8} x2={L + 26} y1={T + 14 + i * 16} y2={T + 14 + i * 16} stroke={c.color} strokeWidth={3} strokeLinecap="round" />
                    <text x={L + 32} y={T + 18 + i * 16} fontSize={12} fill="#111827">{c.label}</text>
                </g>
            ))}
        </svg>
    );
}

export default function Whiteboard({ scene, shown }: { scene: Scene; shown: number }) {
    const board = scene.board;
    const steps = board ? board.steps : [];
    const graph = board ? board.graph : undefined;
    const colRef = useRef<HTMLDivElement>(null);
    const box = useRef<HTMLDivElement>(null);
    const drawing = useRef(false);
    const [pen, setPen] = useState(false);
    const [strokes, setStrokes] = useState<number[][][]>([]);

    useEffect(() => {
        const el = colRef.current;
        if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    }, [shown]);

    const pt = (e: React.PointerEvent): number[] => {
        const r = box.current!.getBoundingClientRect();
        return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
    };
    const down = (e: React.PointerEvent) => {
        if (!pen) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drawing.current = true;
        const q = pt(e);
        setStrokes((s) => [...s, [q]]);
    };
    const move = (e: React.PointerEvent) => {
        if (!drawing.current) return;
        const q = pt(e);
        setStrokes((s) => {
            const c = s.slice();
            c[c.length - 1] = [...c[c.length - 1], q];
            return c;
        });
    };
    const up = () => {
        drawing.current = false;
    };

    const rows: { text: string; si: number; li: number }[] = [];
    steps.slice(0, shown).forEach((s, si) => s.write.forEach((w, li) => rows.push({ text: w, si, li })));

    return (
        <div ref={box} className="board relative w-full h-full bg-[#FEFEFC] border-2 border-[#C9C5BA] rounded-sm overflow-hidden">
            <div className="absolute top-2 right-2 z-10 flex gap-1">
                <button className={'btn !px-2 !py-1 ' + (pen ? 'btn-primary' : 'btn-quiet')} aria-pressed={pen} aria-label="Draw on the whiteboard" title="Draw on the whiteboard" onClick={() => setPen(!pen)}>
                    <Pencil size={14} />
                </button>
                <button className="btn btn-quiet !px-2 !py-1" aria-label="Undo last stroke" title="Undo" disabled={!strokes.length} onClick={() => setStrokes((s) => s.slice(0, -1))}>
                    <Undo size={14} />
                </button>
                <button className="btn btn-quiet !px-2 !py-1" aria-label="Clear my drawing" title="Clear my drawing" disabled={!strokes.length} onClick={() => setStrokes([])}>
                    <Trash2 size={14} />
                </button>
            </div>

            <div className="flex w-full h-full">
                <div ref={colRef} className={'board-text overflow-y-auto px-4 py-3 pr-12 ' + (graph ? 'w-[46%] shrink-0' : 'flex-1')}>
                    {rows.map((r) => {
                        const color = INK[r.si % INK.length];
                        return (
                            <div key={r.si + '-' + r.li} className="flex gap-2 items-baseline mb-1" style={{ color }}>
                                {r.li === 0 ? (
                                    <span className="shrink-0 w-[1.3em] h-[1.3em] rounded-full border-2 text-[0.65em] flex items-center justify-center leading-none" style={{ borderColor: color }}>{r.si + 1}</span>
                                ) : (
                                    <span className="shrink-0 w-[1.3em]" />
                                )}
                                <span className="write-in" style={{ ['--d' as string]: Math.min(2.6, 0.7 + r.text.length * 0.035) + 's' }}>
                                    <Maths text={r.text} />
                                </span>
                            </div>
                        );
                    })}
                    {steps.length === 0 && (
                        <p className="text-[#6B7280] font-sans text-sm" style={{ fontFamily: 'inherit' }}>
                            Free whiteboard. Press the pencil to sketch a curve or work a problem yourself.
                        </p>
                    )}
                </div>
                {graph && (
                    <div className="flex-1 min-w-0 p-2 pt-10">
                        <GraphPanel graph={graph} steps={steps} shown={shown} />
                    </div>
                )}
            </div>

            <svg
                className="absolute inset-0 w-full h-full"
                viewBox="0 0 1 1"
                preserveAspectRatio="none"
                style={{ pointerEvents: pen ? 'auto' : 'none', touchAction: 'none', cursor: pen ? 'crosshair' : 'default' }}
                onPointerDown={down}
                onPointerMove={move}
                onPointerUp={up}
                onPointerCancel={up}
            >
                {strokes.map((s, i) => (
                    <path
                        key={i}
                        d={s.map((q, k) => (k === 0 ? 'M' : 'L') + q[0].toFixed(4) + ' ' + q[1].toFixed(4)).join(' ') + (s.length === 1 ? ' l0.0001 0' : '')}
                        fill="none"
                        stroke="#111827"
                        strokeWidth={3}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        vectorEffect="non-scaling-stroke"
                    />
                ))}
            </svg>
        </div>
    );
}
