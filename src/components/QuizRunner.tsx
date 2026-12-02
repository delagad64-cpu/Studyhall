import { useEffect, useRef, useState } from 'react';
import { Check, Clock, Loader2, X } from 'lucide-react';
import type { Question } from '../types';
import { gradeAnswers } from '../lib/api';

export type Mode = 'practice' | 'test';
export interface Answer {
    choice?: number;
    text?: string;
    checked?: boolean;
    score?: number;
    feedback?: string;
}
export interface Graded {
    q: Question;
    answer?: Answer;
    score: number;
}
export interface Outcome {
    graded: Graded[];
    score: number;
    total: number;
    secondsUsed: number;
}

const LETTERS = ['A', 'B', 'C', 'D'];
const fmtTime = (s: number) => Math.floor(Math.max(0, s) / 60) + ':' + String(Math.max(0, s) % 60).padStart(2, '0');

export default function QuizRunner({ questions, mode, onFinish }: { questions: Question[]; mode: Mode; onFinish: (o: Outcome) => void }) {
    const [cur, setCur] = useState(0);
    const [answers, setAnswers] = useState<Record<number, Answer>>({});
    const [busy, setBusy] = useState(false);
    const [left, setLeft] = useState(questions.length * 60);
    const [confirm, setConfirm] = useState(false);
    const answersRef = useRef(answers);
    answersRef.current = answers;
    const started = useRef(Date.now());
    const finishing = useRef(false);

    const submit = async () => {
        if (finishing.current) return;
        finishing.current = true;
        setBusy(true);
        const a = { ...answersRef.current };
        const todo = questions
            .map((q, i) => ({ q, i }))
            .filter(({ q, i }) => q.type === 'short' && a[i] && a[i].text && a[i].text!.trim() && a[i].score === undefined);
        if (todo.length) {
            try {
                const res = await gradeAnswers(todo.map(({ q, i }) => ({ question: q.question, modelAnswer: q.modelAnswer, answer: a[i].text as string })));
                todo.forEach(({ i }, k) => {
                    a[i] = { ...a[i], score: res[k].score, feedback: res[k].feedback, checked: true };
                });
            } catch {
                /* ungraded short answers count as 0 */
            }
        }
        const graded = questions.map((q, i) => {
            const ans = a[i];
            const score = q.type === 'short' ? (ans && ans.score) || 0 : ans && ans.choice === q.answerIndex ? 1 : 0;
            return { q, answer: ans, score };
        });
        onFinish({ graded, score: graded.reduce((s, g) => s + g.score, 0), total: questions.length, secondsUsed: Math.round((Date.now() - started.current) / 1000) });
    };

    useEffect(() => {
        if (mode !== 'test') return;
        const t = setInterval(() => setLeft((l) => l - 1), 1000);
        return () => clearInterval(t);
    }, [mode]);
    useEffect(() => {
        if (mode === 'test' && left <= 0) submit();
    }, [left]);

    const q = questions[cur];
    const a = answers[cur] || {};
    const locked = mode === 'practice' && a.checked;
    const setAns = (patch: Answer) => setAnswers((p) => ({ ...p, [cur]: { ...p[cur], ...patch } }));

    const choose = (i: number) => {
        if (locked) return;
        setAns(mode === 'practice' ? { choice: i, checked: true } : { choice: i });
    };
    const checkShort = async () => {
        if (!a.text || !a.text.trim()) return;
        setBusy(true);
        try {
            const r = await gradeAnswers([{ question: q.question, modelAnswer: q.modelAnswer, answer: a.text }]);
            setAns({ checked: true, score: r[0].score, feedback: r[0].feedback });
        } catch {
            setAns({ checked: true, score: 0, feedback: 'Could not grade this answer. Compare it with the ideal answer below.' });
        } finally {
            setBusy(false);
        }
    };

    const answered = questions.filter((_, i) => answers[i] && (answers[i].choice !== undefined || (answers[i].text || '').trim())).length;
    const isLast = cur === questions.length - 1;

    return (
        <div className="max-w-2xl">
            <div className="flex items-center gap-3 text-sm text-muted mb-3">
                <span>Question {cur + 1} of {questions.length}</span>
                <span className="flex-1" />
                {mode === 'test' && (
                    <span className={'flex items-center gap-1 font-semibold ' + (left < 60 ? 'text-bad' : 'text-ink')}>
                        <Clock size={15} /> {fmtTime(left)}
                    </span>
                )}
            </div>

            {mode === 'test' && (
                <div className="flex flex-wrap gap-1.5 mb-4">
                    {questions.map((_, i) => {
                        const done = answers[i] && (answers[i].choice !== undefined || (answers[i].text || '').trim());
                        return (
                            <button key={i} aria-label={'Go to question ' + (i + 1)} onClick={() => setCur(i)} className={'w-8 h-8 text-xs rounded border ' + (i === cur ? 'bg-spruce text-white border-spruce' : done ? 'bg-spruce-light border-spruce' : 'bg-card border-line')}>
                                {i + 1}
                            </button>
                        );
                    })}
                </div>
            )}

            <div className="card p-6">
                <div className="text-xs uppercase tracking-wide text-muted mb-2">{q.type === 'mcq' ? 'Multiple choice' : q.type === 'tf' ? 'True or false' : 'Short answer'} - {q.topic}</div>
                <h2 className="text-xl font-semibold leading-snug">{q.question}</h2>

                {q.type !== 'short' ? (
                    <ul className="mt-5 space-y-2">
                        {q.options.map((o, i) => {
                            const picked = a.choice === i;
                            let cls = 'border-line bg-white hover:bg-spruce-light/50';
                            if (mode === 'test' && picked) cls = 'border-spruce bg-spruce-light';
                            if (locked) cls = i === q.answerIndex ? 'border-ok bg-[#E3EFE6]' : picked ? 'border-bad bg-[#F3E1DD]' : 'border-line bg-white opacity-70';
                            return (
                                <li key={i}>
                                    <button onClick={() => choose(i)} disabled={locked} className={'w-full text-left flex items-start gap-3 px-4 py-3 rounded border text-sm ' + cls}>
                                        <span className="font-semibold w-5">{q.type === 'tf' ? '' : LETTERS[i]}</span>
                                        <span className="flex-1">{o}</span>
                                        {locked && i === q.answerIndex && <Check size={16} className="text-ok" />}
                                        {locked && picked && i !== q.answerIndex && <X size={16} className="text-bad" />}
                                    </button>
                                </li>
                            );
                        })}
                    </ul>
                ) : (
                    <div className="mt-5">
                        <textarea className="field min-h-[110px]" aria-label="Your answer" placeholder="Write your answer in your own words" value={a.text || ''} disabled={locked} onChange={(e) => setAns({ text: e.target.value })} />
                        {mode === 'practice' && !a.checked && (
                            <button className="btn btn-primary mt-3" onClick={checkShort} disabled={busy || !(a.text || '').trim()}>
                                {busy ? <Loader2 size={15} className="animate-spin" /> : 'Check answer'}
                            </button>
                        )}
                    </div>
                )}

                {locked && (
                    <div className="mt-5 pt-4 border-t border-line text-sm">
                        {q.type === 'short' ? (
                            <p className="font-semibold">{a.score === 1 ? 'Correct.' : a.score === 0.5 ? 'Partly right.' : 'Not quite.'} <span className="font-normal">{a.feedback}</span></p>
                        ) : (
                            <p className="font-semibold">{a.choice === q.answerIndex ? 'Correct.' : 'Not quite.'}</p>
                        )}
                        {q.type === 'short' && <p className="mt-1"><span className="font-semibold">Ideal answer:</span> {q.modelAnswer}</p>}
                        <p className="mt-1 text-muted">{q.explanation}</p>
                    </div>
                )}
            </div>

            <div className="flex items-center gap-3 mt-4">
                {mode === 'test' && (
                    <button className="btn btn-quiet" disabled={cur === 0} onClick={() => setCur(cur - 1)}>Previous</button>
                )}
                <span className="flex-1" />
                {mode === 'practice' ? (
                    <button className="btn btn-primary" disabled={!a.checked || busy} onClick={() => (isLast ? submit() : setCur(cur + 1))}>
                        {isLast ? 'See result' : 'Next question'}
                    </button>
                ) : isLast ? (
                    confirm ? (
                        <>
                            <span className="text-sm text-muted">{questions.length - answered} unanswered.</span>
                            <button className="btn btn-quiet" onClick={() => setConfirm(false)}>Keep working</button>
                            <button className="btn btn-primary" onClick={submit} disabled={busy}>
                                {busy ? <Loader2 size={15} className="animate-spin" /> : 'Submit test'}
                            </button>
                        </>
                    ) : (
                        <button className="btn btn-primary" onClick={() => setConfirm(true)}>Finish test</button>
                    )
                ) : (
                    <button className="btn btn-primary" onClick={() => setCur(cur + 1)}>Next</button>
                )}
            </div>
            {busy && mode === 'test' && <p className="text-sm text-muted mt-2">Marking your answers...</p>}
        </div>
    );
}
