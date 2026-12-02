import { useEffect, useState } from 'react';
import { Copy, Loader2, Trash2 } from 'lucide-react';
import type { Lesson, Nav, ResearchEntry } from '../types';
import { deleteResearch, listLessons, listResearch, putResearch } from '../lib/store';
import { errMsg, research } from '../lib/api';
import { buildMaterial } from '../lib/material';

export default function ResearchPage({ seed, go }: { seed?: { query: string; lessonId?: string }; go: Nav }) {
    const [query, setQuery] = useState(seed ? seed.query : '');
    const [lessonId, setLessonId] = useState(seed && seed.lessonId ? seed.lessonId : '');
    const [url, setUrl] = useState('');
    const [depth, setDepth] = useState<'quick' | 'deep'>('quick');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [lessons, setLessons] = useState<Lesson[]>([]);
    const [history, setHistory] = useState<ResearchEntry[]>([]);
    const [current, setCurrent] = useState<ResearchEntry | null>(null);
    const [copied, setCopied] = useState(false);

    const loadHistory = () => listResearch().then((h) => setHistory(h.sort((a, b) => b.at - a.at))).catch(() => undefined);
    useEffect(() => {
        listLessons().then(setLessons).catch(() => undefined);
        loadHistory();
    }, []);

    const run = async (q: string) => {
        const text = q.trim();
        if (text.length < 3) return setError('Type a question or topic first.');
        setError('');
        setBusy(true);
        try {
            const lesson = lessons.find((l) => l.id === lessonId);
            const context = lesson ? buildMaterial(lesson, 0, 9999, 10000) : undefined;
            const result = await research({ query: text, depth, context, url: url.trim() || undefined });
            const entry: ResearchEntry = { id: crypto.randomUUID(), query: text, at: Date.now(), lessonId: lesson ? lesson.id : null, result };
            await putResearch(entry).catch(() => undefined);
            setCurrent(entry);
            loadHistory();
        } catch (e) {
            setError(errMsg(e));
        } finally {
            setBusy(false);
        }
    };

    const copy = async () => {
        if (!current) return;
        const r = current.result;
        const text = current.query + '\n\n' + r.summary + '\n\n' + r.sections.map((s) => s.heading + '\n' + s.body).join('\n\n') + '\n\nKey terms:\n' + r.keyTerms.map((t) => '- ' + t.term + ': ' + t.definition).join('\n');
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
        } catch {
            setCopied(false);
        }
    };

    const r = current ? current.result : null;
    return (
        <div className="grid xl:grid-cols-[1fr_260px] gap-8">
            <div className="max-w-3xl">
                <h1 className="text-3xl font-semibold">Research</h1>
                <p className="text-muted mt-2">Ask anything you want to understand. You can ground the answer in one of your lessons or in a web page you paste.</p>

                <form className="card p-5 mt-6 space-y-4" onSubmit={(e) => { e.preventDefault(); run(query); }}>
                    <div>
                        <label className="label" htmlFor="q">Your question</label>
                        <textarea id="q" className="field min-h-[84px]" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="What do you want to understand?" />
                    </div>
                    <div className="grid sm:grid-cols-2 gap-3">
                        <div>
                            <label className="label" htmlFor="ctx">Use a lesson as context</label>
                            <select id="ctx" className="field" value={lessonId} onChange={(e) => setLessonId(e.target.value)}>
                                <option value="">None</option>
                                {lessons.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
                            </select>
                        </div>
                        <div>
                            <label className="label" htmlFor="url">Read a web page (optional)</label>
                            <input id="url" className="field" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" />
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                        <div className="flex gap-2">
                            {(['quick', 'deep'] as const).map((d) => (
                                <button key={d} type="button" aria-pressed={depth === d} onClick={() => setDepth(d)} className={'px-3 py-1.5 rounded border text-sm ' + (depth === d ? 'bg-spruce text-white border-spruce' : 'bg-white border-line hover:bg-spruce-light')}>
                                    {d === 'quick' ? 'Quick answer' : 'In-depth guide'}
                                </button>
                            ))}
                        </div>
                        <span className="flex-1" />
                        <button className="btn btn-primary" disabled={busy}>
                            {busy ? <><Loader2 size={15} className="animate-spin" /> Researching...</> : 'Research'}
                        </button>
                    </div>
                </form>

                {error && (
                    <div role="alert" className="mt-4 text-sm text-bad">
                        {error} <button className="underline" onClick={() => run(query)}>Try again</button>
                    </div>
                )}

                {r && current && (
                    <article className="mt-8">
                        <div className="flex items-start gap-3">
                            <h2 className="text-2xl font-semibold flex-1">{current.query}</h2>
                            <button className="btn btn-quiet" onClick={copy}><Copy size={14} /> {copied ? 'Copied' : 'Copy'}</button>
                        </div>
                        <p className="font-serif text-lg leading-relaxed mt-3">{r.summary}</p>
                        {r.sections.map((s) => (
                            <section key={s.heading} className="mt-6">
                                <h3 className="text-xl font-semibold text-spruce-dark">{s.heading}</h3>
                                {s.body.split(/\n\s*\n/).map((p, i) => <p key={i} className="mt-2 leading-relaxed">{p}</p>)}
                            </section>
                        ))}
                        {r.keyTerms.length > 0 && (
                            <section className="card p-5 mt-6">
                                <h3 className="text-lg font-semibold">Key terms</h3>
                                <dl className="mt-2 space-y-1.5 text-sm">
                                    {r.keyTerms.map((t) => <div key={t.term}><dt className="inline font-semibold">{t.term}: </dt><dd className="inline">{t.definition}</dd></div>)}
                                </dl>
                            </section>
                        )}
                        {r.studyQuestions.length > 0 && (
                            <section className="mt-6">
                                <h3 className="text-lg font-semibold">Go deeper</h3>
                                <ul className="mt-2 space-y-2">
                                    {r.studyQuestions.map((q) => (
                                        <li key={q}><button className="text-left text-sm underline decoration-line underline-offset-4 hover:text-spruce" onClick={() => { setQuery(q); run(q); }}>{q}</button></li>
                                    ))}
                                </ul>
                            </section>
                        )}
                        {r.furtherReading.length > 0 && (
                            <section className="mt-6 text-sm">
                                <h3 className="text-lg font-semibold">Further reading</h3>
                                <ul className="mt-2 list-disc list-inside space-y-1">{r.furtherReading.map((f) => <li key={f}>{f}</li>)}</ul>
                            </section>
                        )}
                        <p className="text-xs text-muted mt-8 border-t border-line pt-3">
                            Written by AI from general knowledge{r.source ? ' and ' + r.source : ''}{current.lessonId ? ' and your lesson' : ''}. It does not search the live web, so check important facts and any reading suggestions against your textbook or a primary source.
                        </p>
                        <button className="btn btn-quiet mt-3" onClick={() => go({ name: 'tests', lessonId: current.lessonId || undefined })}>Test myself on this</button>
                    </article>
                )}
            </div>

            <aside>
                <h3 className="text-sm font-semibold uppercase tracking-wide text-muted mb-2">History</h3>
                {history.length === 0 ? (
                    <p className="text-sm text-muted">Your past research will be kept here.</p>
                ) : (
                    <ul className="space-y-1" aria-label="Research history">
                        {history.map((h) => (
                            <li key={h.id} className="flex items-start gap-1">
                                <button className={'flex-1 text-left text-sm px-2 py-1.5 rounded hover:bg-spruce-light ' + (current && current.id === h.id ? 'bg-spruce-light font-semibold' : '')} onClick={() => { setCurrent(h); setError(''); }}>
                                    {h.query}
                                </button>
                                <button aria-label={'Delete ' + h.query} className="p-1.5 text-muted hover:text-bad" onClick={() => { deleteResearch(h.id).then(loadHistory); if (current && current.id === h.id) setCurrent(null); }}>
                                    <Trash2 size={14} />
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </aside>
        </div>
    );
}
