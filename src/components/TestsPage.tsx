import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { Lesson, Nav, Question } from '../types';
import { addAttempt, listLessons } from '../lib/store';
import { errMsg, generateQuiz } from '../lib/api';
import { buildMaterial } from '../lib/material';
import QuizRunner from './QuizRunner';
import type { Mode, Outcome } from './QuizRunner';
import QuizResults, { topicStats } from './QuizResults';

interface Config {
    source: 'lesson' | 'topic';
    lessonId: string;
    topic: string;
    from: number;
    to: number;
    mode: Mode;
    count: number;
    difficulty: 'easy' | 'medium' | 'hard';
    kinds: { mcq: boolean; tf: boolean; short: boolean };
}

function Seg<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
    return (
        <div>
            <span className="label">{label}</span>
            <div className="flex flex-wrap gap-2">
                {options.map((o) => (
                    <button key={String(o.value)} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)} className={'px-3 py-1.5 rounded border text-sm ' + (value === o.value ? 'bg-spruce text-white border-spruce' : 'bg-white border-line hover:bg-spruce-light')}>
                        {o.label}
                    </button>
                ))}
            </div>
        </div>
    );
}

export default function TestsPage({ initialLessonId, go }: { initialLessonId?: string; go: Nav }) {
    const [lessons, setLessons] = useState<Lesson[]>([]);
    const [cfg, setCfg] = useState<Config>({ source: initialLessonId ? 'lesson' : 'topic', lessonId: initialLessonId || '', topic: '', from: 0, to: 9999, mode: 'practice', count: 10, difficulty: 'medium', kinds: { mcq: true, tf: true, short: true } });
    const [phase, setPhase] = useState<'setup' | 'loading' | 'run' | 'done'>('setup');
    const [questions, setQuestions] = useState<Question[]>([]);
    const [outcome, setOutcome] = useState<Outcome | null>(null);
    const [error, setError] = useState('');
    const [runKey, setRunKey] = useState(0);

    useEffect(() => {
        listLessons().then((l) => {
            setLessons(l);
            setCfg((c) => (c.source === 'lesson' && !c.lessonId && l.length ? { ...c, lessonId: l[0].id } : c));
        }).catch(() => undefined);
    }, []);

    const lesson = lessons.find((l) => l.id === cfg.lessonId);
    const upd = (p: Partial<Config>) => setCfg((c) => ({ ...c, ...p }));
    const title = cfg.source === 'lesson' && lesson ? lesson.title : cfg.topic.trim() || 'Topic quiz';

    const start = async () => {
        setError('');
        if (cfg.source === 'topic' && cfg.topic.trim().length < 3) return setError('Enter a topic of at least three letters.');
        if (cfg.source === 'lesson' && !lesson) return setError('Choose a lesson, or switch to a topic.');
        if (!cfg.kinds.mcq && !cfg.kinds.tf && !cfg.kinds.short) return setError('Pick at least one question type.');
        const material = cfg.source === 'lesson' && lesson ? buildMaterial(lesson, cfg.from, cfg.to, 14000) : undefined;
        if (cfg.source === 'lesson' && !material) return setError('That lesson has no explained slides in the chosen range.');
        setPhase('loading');
        try {
            const qs = await generateQuiz({ material, topic: cfg.source === 'topic' ? cfg.topic.trim() : undefined, count: cfg.count, difficulty: cfg.difficulty, kinds: cfg.kinds });
            setQuestions(qs);
            setRunKey((k) => k + 1);
            setPhase('run');
        } catch (e) {
            setError(errMsg(e));
            setPhase('setup');
        }
    };

    const finish = (o: Outcome) => {
        setOutcome(o);
        setPhase('done');
        const weakTopics = topicStats(o).filter((t) => t.got / t.total < 0.6).map((t) => t.topic);
        addAttempt({ id: crypto.randomUUID(), lessonId: cfg.source === 'lesson' ? cfg.lessonId : null, lessonTitle: title, mode: cfg.mode, score: o.score, total: o.total, at: Date.now(), weakTopics }).catch(() => undefined);
    };

    if (phase === 'loading') {
        return (
            <div className="flex items-center gap-3 text-muted"><Loader2 className="animate-spin" size={18} /> Writing your {cfg.mode === 'test' ? 'test' : 'quiz'}...</div>
        );
    }
    if (phase === 'run') return <div><h1 className="text-2xl font-semibold mb-4">{title}</h1><QuizRunner key={runKey} questions={questions} mode={cfg.mode} onFinish={finish} /></div>;
    if (phase === 'done' && outcome) {
        return (
            <div>
                <h1 className="text-2xl font-semibold mb-4">{title}</h1>
                <QuizResults outcome={outcome} onRetake={start} onNew={() => setPhase('setup')} onStudy={(t) => go({ name: 'research', seed: { query: t + ' - explain the key ideas', lessonId: cfg.source === 'lesson' ? cfg.lessonId : undefined } })} />
            </div>
        );
    }

    const max = lesson ? lesson.scenes.length : 1;
    return (
        <div className="max-w-2xl">
            <h1 className="text-3xl font-semibold">Quizzes & tests</h1>
            <p className="text-muted mt-2">Practice mode shows the answer after every question. A timed test holds the answers back until the end, like an exam.</p>

            <div className="card p-6 mt-6 space-y-5">
                <Seg label="Questions come from" value={cfg.source} onChange={(v) => upd({ source: v })} options={[{ value: 'lesson', label: 'From a lesson' }, { value: 'topic', label: 'From a topic' }]} />

                {cfg.source === 'lesson' ? (
                    lessons.length === 0 ? (
                        <p className="text-sm text-muted">You have no lessons yet. Upload slides first, or switch to a topic.</p>
                    ) : (
                        <div className="grid sm:grid-cols-3 gap-3">
                            <div className="sm:col-span-3">
                                <label className="label" htmlFor="lesson">Lesson</label>
                                <select id="lesson" className="field" value={cfg.lessonId} onChange={(e) => upd({ lessonId: e.target.value, from: 0, to: 9999 })}>
                                    {lessons.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
                                </select>
                            </div>
                            <div>
                                <label className="label" htmlFor="from">From slide</label>
                                <input id="from" type="number" min={1} max={max} className="field" value={cfg.from + 1} onChange={(e) => upd({ from: Math.max(0, Number(e.target.value) - 1) })} />
                            </div>
                            <div>
                                <label className="label" htmlFor="to">To slide</label>
                                <input id="to" type="number" min={1} max={max} className="field" value={Math.min(cfg.to, max - 1) + 1} onChange={(e) => upd({ to: Math.max(0, Number(e.target.value) - 1) })} />
                            </div>
                        </div>
                    )
                ) : (
                    <div>
                        <label className="label" htmlFor="topic">Topic</label>
                        <input id="topic" className="field" value={cfg.topic} onChange={(e) => upd({ topic: e.target.value })} placeholder="For example: photosynthesis, the French Revolution, supply and demand" />
                    </div>
                )}

                <Seg label="Mode" value={cfg.mode} onChange={(v) => upd({ mode: v })} options={[{ value: 'practice', label: 'Practice' }, { value: 'test', label: 'Timed test' }]} />
                <Seg label="Number of questions" value={cfg.count} onChange={(v) => upd({ count: v })} options={[5, 10, 15, 20].map((n) => ({ value: n, label: String(n) }))} />
                <Seg label="Difficulty" value={cfg.difficulty} onChange={(v) => upd({ difficulty: v })} options={[{ value: 'easy', label: 'Easy' }, { value: 'medium', label: 'Medium' }, { value: 'hard', label: 'Hard' }]} />

                <div>
                    <span className="label">Question types</span>
                    <div className="flex flex-wrap gap-4 text-sm">
                        {([['mcq', 'Multiple choice'], ['tf', 'True or false'], ['short', 'Short answer']] as const).map(([k, l]) => (
                            <label key={k} className="flex items-center gap-2">
                                <input type="checkbox" checked={cfg.kinds[k]} onChange={(e) => upd({ kinds: { ...cfg.kinds, [k]: e.target.checked } })} /> {l}
                            </label>
                        ))}
                    </div>
                </div>

                {cfg.mode === 'test' && <p className="text-xs text-muted">The test is timed at one minute per question.</p>}
                {error && <p role="alert" className="text-sm text-bad">{error}</p>}
                <button className="btn btn-primary" onClick={start}>Start</button>
            </div>
        </div>
    );
}
