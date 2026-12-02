import { useState } from 'react';
import { Copy, Check } from 'lucide-react';
import type { Lesson } from '../types';

export default function Notes({ lesson }: { lesson: Lesson }) {
    const [copied, setCopied] = useState(false);

    const copyAll = async () => {
        const text = lesson.title + '\n\n' + lesson.scenes
            .filter((s) => s.status === 'done')
            .map((s) => 'Slide ' + (s.index + 1) + ': ' + s.title + '\n' + s.keyPoints.map((k) => '- ' + k).join('\n') + (s.terms.length ? '\nTerms:\n' + s.terms.map((t) => '- ' + t.term + ': ' + t.definition).join('\n') : ''))
            .join('\n\n');
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
        } catch {
            setCopied(false);
        }
    };

    return (
        <div className="max-w-3xl">
            <div className="flex items-center gap-3 mb-4">
                <p className="text-sm text-muted flex-1">Key points and vocabulary for every slide. Open a slide to read the full explanation.</p>
                <button className="btn btn-quiet" onClick={copyAll}>
                    {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? 'Copied' : 'Copy notes'}
                </button>
            </div>
            <div className="space-y-4">
                {lesson.scenes.map((s) => (
                    <article key={s.index} className="card p-5">
                        <div className="text-xs uppercase tracking-wide text-muted">Slide {s.index + 1}</div>
                        <h3 className="text-lg font-semibold mt-0.5">{s.title}</h3>
                        {s.status !== 'done' ? (
                            <p className="text-sm text-clay mt-2">Not explained yet. Open the Video tab and regenerate this slide.</p>
                        ) : (
                            <>
                                {s.keyPoints.length > 0 && (
                                    <ul className="mt-3 space-y-1 text-sm list-disc list-inside">
                                        {s.keyPoints.map((k, i) => (
                                            <li key={i}>{k}</li>
                                        ))}
                                    </ul>
                                )}
                                {s.terms.length > 0 && (
                                    <dl className="mt-3 text-sm grid gap-1">
                                        {s.terms.map((t) => (
                                            <div key={t.term}>
                                                <dt className="inline font-semibold text-spruce-dark">{t.term}: </dt>
                                                <dd className="inline">{t.definition}</dd>
                                            </div>
                                        ))}
                                    </dl>
                                )}
                                <details className="mt-3">
                                    <summary className="cursor-pointer text-sm font-semibold text-spruce-dark">Full explanation</summary>
                                    <p className="text-sm mt-2 leading-relaxed whitespace-pre-line">{s.narration}</p>
                                </details>
                            </>
                        )}
                    </article>
                ))}
            </div>
        </div>
    );
}
