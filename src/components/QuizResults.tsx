import { Check, X } from 'lucide-react';
import type { Outcome } from './QuizRunner';

const LETTERS = ['A', 'B', 'C', 'D'];

export function topicStats(o: Outcome): { topic: string; got: number; total: number }[] {
    const m = new Map<string, { got: number; total: number }>();
    o.graded.forEach((g) => {
        const t = m.get(g.q.topic) || { got: 0, total: 0 };
        t.got += g.score;
        t.total += 1;
        m.set(g.q.topic, t);
    });
    return Array.from(m.entries()).map(([topic, v]) => ({ topic, ...v }));
}

export default function QuizResults({ outcome, onRetake, onNew, onStudy }: { outcome: Outcome; onRetake: () => void; onNew: () => void; onStudy: (topic: string) => void }) {
    const pct = Math.round((outcome.score / outcome.total) * 100);
    const verdict = pct >= 85 ? 'Strong grasp of this material.' : pct >= 60 ? 'Solid, with a few gaps to close.' : 'Needs more study. Review the explanations below, then try again.';
    const stats = topicStats(outcome);
    const weak = stats.filter((t) => t.got / t.total < 0.6);

    return (
        <div className="max-w-3xl">
            <div className="card p-6">
                <div className="text-xs uppercase tracking-wide text-muted">Your result</div>
                <div className="flex items-baseline gap-3 mt-1">
                    <span className="font-serif text-5xl font-semibold text-spruce-dark">{pct}%</span>
                    <span className="text-muted">{Number.isInteger(outcome.score) ? outcome.score : outcome.score.toFixed(1)} of {outcome.total} correct - {Math.floor(outcome.secondsUsed / 60)}m {outcome.secondsUsed % 60}s</span>
                </div>
                <p className="mt-2">{verdict}</p>
                <div className="flex flex-wrap gap-2 mt-4">
                    <button className="btn btn-primary" onClick={onRetake}>Retake with new questions</button>
                    <button className="btn btn-quiet" onClick={onNew}>Change settings</button>
                </div>
            </div>

            {stats.length > 1 && (
                <section className="card p-6 mt-4">
                    <h3 className="text-lg font-semibold">By topic</h3>
                    <ul className="mt-3 space-y-2">
                        {stats.map((t) => (
                            <li key={t.topic} className="text-sm">
                                <div className="flex justify-between"><span>{t.topic}</span><span className="text-muted">{Math.round((t.got / t.total) * 100)}%</span></div>
                                <div className="h-1.5 bg-line rounded mt-1"><div className={'h-full rounded ' + (t.got / t.total < 0.6 ? 'bg-clay' : 'bg-spruce')} style={{ width: (t.got / t.total) * 100 + '%' }} /></div>
                            </li>
                        ))}
                    </ul>
                    {weak.length > 0 && (
                        <div className="mt-4 flex flex-wrap gap-2">
                            {weak.map((t) => (
                                <button key={t.topic} className="btn btn-quiet" onClick={() => onStudy(t.topic)}>Research: {t.topic}</button>
                            ))}
                        </div>
                    )}
                </section>
            )}

            <h3 className="text-lg font-semibold mt-6 mb-3">Review every question</h3>
            <ol className="space-y-3">
                {outcome.graded.map((g, i) => (
                    <li key={i} className="card p-4 text-sm">
                        <div className="flex gap-2 items-start">
                            {g.score === 1 ? <Check size={16} className="text-ok mt-0.5" /> : g.score === 0.5 ? <Check size={16} className="text-clay mt-0.5" /> : <X size={16} className="text-bad mt-0.5" />}
                            <div className="flex-1">
                                <div className="font-semibold">{i + 1}. {g.q.question}</div>
                                {g.q.type === 'short' ? (
                                    <>
                                        <p className="mt-1"><span className="text-muted">Your answer:</span> {(g.answer && g.answer.text) || 'No answer'}</p>
                                        <p><span className="text-muted">Ideal answer:</span> {g.q.modelAnswer}</p>
                                        {g.answer && g.answer.feedback && <p className="text-muted">{g.answer.feedback}</p>}
                                    </>
                                ) : (
                                    <>
                                        <p className="mt-1"><span className="text-muted">Your answer:</span> {g.answer && g.answer.choice !== undefined ? (g.q.type === 'mcq' ? LETTERS[g.answer.choice] + '. ' : '') + g.q.options[g.answer.choice] : 'No answer'}</p>
                                        {g.score !== 1 && <p><span className="text-muted">Correct answer:</span> {g.q.type === 'mcq' ? LETTERS[g.q.answerIndex] + '. ' : ''}{g.q.options[g.q.answerIndex]}</p>}
                                    </>
                                )}
                                <p className="text-muted mt-1">{g.q.explanation}</p>
                            </div>
                        </div>
                    </li>
                ))}
            </ol>
        </div>
    );
}
