import { useEffect, useState } from 'react';
import type { Attempt, Nav } from '../types';
import { listAttempts } from '../lib/store';

export default function ProgressPage({ go }: { go: Nav }) {
    const [attempts, setAttempts] = useState<Attempt[] | null>(null);
    useEffect(() => {
        listAttempts().then((a) => setAttempts(a.sort((x, y) => y.at - x.at))).catch(() => setAttempts([]));
    }, []);

    if (attempts === null) return <p className="text-muted">Loading...</p>;
    const pct = (a: Attempt) => Math.round((a.score / a.total) * 100);
    const avg = attempts.length ? Math.round(attempts.reduce((s, a) => s + pct(a), 0) / attempts.length) : 0;
    const best = attempts.length ? Math.max(...attempts.map(pct)) : 0;
    const recent = attempts.slice(0, 10).reverse();
    const weak = new Map<string, number>();
    attempts.forEach((a) => a.weakTopics.forEach((t) => weak.set(t, (weak.get(t) || 0) + 1)));
    const weakList = Array.from(weak.entries()).sort((a, b) => b[1] - a[1]).slice(0, 6);

    return (
        <div className="max-w-3xl">
            <h1 className="text-3xl font-semibold">Progress</h1>
            {attempts.length === 0 ? (
                <div className="card p-6 mt-6">
                    <p className="font-semibold">No attempts yet</p>
                    <p className="text-sm text-muted mt-1">Finish a quiz or timed test and your scores and weak topics will show up here.</p>
                    <button className="btn btn-primary mt-4" onClick={() => go({ name: 'tests' })}>Start a quiz</button>
                </div>
            ) : (
                <>
                    <div className="grid grid-cols-3 gap-4 mt-6">
                        {[['Attempts', String(attempts.length)], ['Average', avg + '%'], ['Best', best + '%']].map(([l, v]) => (
                            <div key={l} className="card p-4"><div className="text-xs uppercase tracking-wide text-muted">{l}</div><div className="font-serif text-3xl font-semibold text-spruce-dark mt-1">{v}</div></div>
                        ))}
                    </div>

                    <section className="card p-5 mt-6">
                        <h2 className="text-lg font-semibold">Your last {recent.length} scores</h2>
                        <div className="flex items-end gap-2 h-32 mt-4" role="img" aria-label="Bar chart of recent scores">
                            {recent.map((a) => (
                                <div key={a.id} className="flex-1 flex flex-col justify-end items-center h-full">
                                    <span className="text-xs text-muted mb-1">{pct(a)}%</span>
                                    <div className={'w-full rounded-t ' + (a.mode === 'test' ? 'bg-clay' : 'bg-spruce')} style={{ height: Math.max(3, pct(a)) + '%' }} />
                                </div>
                            ))}
                        </div>
                        <p className="text-xs text-muted mt-3">Green bars are practice sessions, brown bars are timed tests.</p>
                    </section>

                    {weakList.length > 0 && (
                        <section className="mt-6">
                            <h2 className="text-lg font-semibold">Topics to revisit</h2>
                            <div className="flex flex-wrap gap-2 mt-3">
                                {weakList.map(([t]) => (
                                    <button key={t} className="btn btn-quiet" onClick={() => go({ name: 'research', seed: { query: t + ' - explain the key ideas' } })}>{t}</button>
                                ))}
                            </div>
                        </section>
                    )}

                    <section className="mt-6">
                        <h2 className="text-lg font-semibold">History</h2>
                        <ul className="card divide-y divide-line mt-3">
                            {attempts.slice(0, 30).map((a) => (
                                <li key={a.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                                    <span className="flex-1 truncate">{a.lessonTitle}</span>
                                    <span className="text-muted">{a.mode === 'test' ? 'Timed test' : 'Practice'}</span>
                                    <span className="font-semibold w-20 text-right">{a.score % 1 ? a.score.toFixed(1) : a.score}/{a.total} ({pct(a)}%)</span>
                                    <span className="text-muted w-24 text-right">{new Date(a.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>
                                </li>
                            ))}
                        </ul>
                    </section>
                </>
            )}
        </div>
    );
}
