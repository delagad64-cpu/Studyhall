import { useEffect, useRef, useState } from 'react';
import { ClipboardCheck, Search } from 'lucide-react';
import type { Lesson, Nav } from '../types';
import { getLesson } from '../lib/store';
import { regenerateScene, regenerateMissing, addBoards } from '../lib/build';
import { errMsg } from '../lib/api';
import Player from './Player';
import Notes from './Notes';
import Flashcards from './Flashcards';

type Tab = 'video' | 'notes' | 'cards';

export default function LessonPage({ id, go }: { id: string; go: Nav }) {
    const [lesson, setLesson] = useState<Lesson | null | undefined>(undefined);
    const [tab, setTab] = useState<Tab>('video');
    const [err, setErr] = useState('');
    const autoBoards = useRef(false);

    useEffect(() => {
        autoBoards.current = false;
        getLesson(id).then((l) => setLesson(l || null)).catch(() => setLesson(null));
    }, [id]);

    // Whiteboards are made in the background so the lesson opens straight away.
    useEffect(() => {
        if (!lesson || autoBoards.current) return;
        if (!lesson.scenes.some((s) => s.status === 'done' && !s.board)) return;
        autoBoards.current = true;
        addBoards(lesson, () => undefined)
            .then((l) => setLesson((prev) => (prev && prev.id === l.id ? l : prev)))
            .catch(() => undefined);
    }, [lesson]);

    if (lesson === undefined) return <p className="text-muted">Opening lesson...</p>;
    if (lesson === null) {
        return (
            <div>
                <p>That lesson could not be found.</p>
                <button className="btn btn-quiet mt-3" onClick={() => go({ name: 'library' })}>Back to Library</button>
            </div>
        );
    }

    const onRegenerate = async (index: number) => {
        setErr('');
        try {
            setLesson(await regenerateScene(lesson, index));
        } catch (e) {
            setErr(errMsg(e));
        }
    };

    const onRegenerateAll = async (progress: (done: number, total: number) => void) => {
        setErr('');
        try {
            const r = await regenerateMissing(lesson, progress);
            setLesson(r.lesson);
            if (r.stopped) {
                setErr('The AI limit was reached again, so some slides are still missing. The ones that finished are saved. Try again later.');
            } else {
                setLesson(await addBoards(r.lesson, () => undefined));
            }
        } catch (e) {
            setErr(errMsg(e));
        }
    };

    const onAddBoards = async (progress: (done: number, total: number) => void) => {
        setErr('');
        try {
            setLesson(await addBoards(lesson, progress));
        } catch (e) {
            setErr(errMsg(e));
        }
    };

    const tabs: { key: Tab; label: string }[] = [
        { key: 'video', label: 'Video lesson' },
        { key: 'notes', label: 'Notes' },
        { key: 'cards', label: 'Flashcards' },
    ];

    return (
        <div>
            <div className="flex flex-wrap items-start gap-3">
                <div className="flex-1 min-w-[240px]">
                    <h1 className="text-3xl font-semibold">{lesson.title}</h1>
                    {lesson.overview && <p className="text-muted mt-2 max-w-2xl">{lesson.overview}</p>}
                </div>
                <button className="btn btn-primary" onClick={() => go({ name: 'tests', lessonId: lesson.id })}>
                    <ClipboardCheck size={15} /> Take a quiz
                </button>
                <button className="btn btn-quiet" onClick={() => go({ name: 'research', seed: { query: lesson.title, lessonId: lesson.id } })}>
                    <Search size={15} /> Research this
                </button>
            </div>

            <div className="flex gap-1 border-b border-line mt-6 mb-6" role="tablist">
                {tabs.map((t) => (
                    <button
                        key={t.key}
                        role="tab"
                        aria-selected={tab === t.key}
                        onClick={() => setTab(t.key)}
                        className={'px-4 py-2 text-sm font-semibold -mb-px border-b-2 ' + (tab === t.key ? 'border-spruce text-spruce-dark' : 'border-transparent text-muted hover:text-ink')}
                    >
                        {t.label}
                    </button>
                ))}
            </div>
            {err && <p role="alert" className="text-sm text-bad mb-3">{err}</p>}
            {tab === 'video' && <Player lesson={lesson} onRegenerate={onRegenerate} onRegenerateAll={onRegenerateAll} onAddBoards={onAddBoards} />}
            {tab === 'notes' && <Notes lesson={lesson} />}
            {tab === 'cards' && <Flashcards lesson={lesson} />}
        </div>
    );
}
