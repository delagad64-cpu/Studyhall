import { useEffect, useState } from 'react';
import { ClipboardCheck, Play, Trash2, Upload } from 'lucide-react';
import type { Lesson, Nav } from '../types';
import { deleteLesson, listLessons } from '../lib/store';

export default function Library({ go }: { go: Nav }) {
    const [lessons, setLessons] = useState<Lesson[] | null>(null);
    const [confirmId, setConfirmId] = useState<string | null>(null);

    const load = () =>
        listLessons()
            .then((l) => setLessons(l.sort((a, b) => b.createdAt - a.createdAt)))
            .catch(() => setLessons([]));
    useEffect(() => {
        load();
    }, []);

    const remove = async (id: string) => {
        await deleteLesson(id).catch(() => undefined);
        setConfirmId(null);
        load();
    };

    return (
        <div>
            <h1 className="text-3xl font-semibold">Library</h1>
            <p className="text-muted mt-2 max-w-xl">Every deck you upload becomes a narrated lesson you can watch, read as notes, drill with flashcards and test yourself on.</p>

            {lessons === null && <p className="mt-8 text-muted">Loading your lessons...</p>}

            {lessons && lessons.length === 0 && (
                <div className="card mt-8 p-8 max-w-2xl">
                    <h2 className="text-xl font-semibold">Nothing here yet</h2>
                    <ol className="mt-4 space-y-2 text-sm list-decimal list-inside text-ink">
                        <li>Upload slides: a PDF, a PowerPoint file, images, or plain notes.</li>
                        <li>Studyhall explains every slide in full and builds a video lesson with narration.</li>
                        <li>Watch it, review the notes, then take a quiz or a timed test.</li>
                    </ol>
                    <button className="btn btn-primary mt-6" onClick={() => go({ name: 'upload' })}>
                        <Upload size={16} /> Upload your first slides
                    </button>
                </div>
            )}

            {lessons && lessons.length > 0 && (
                <ul className="mt-8 grid gap-4 md:grid-cols-2">
                    {lessons.map((l) => {
                        const failed = l.scenes.filter((s) => s.status !== 'done').length;
                        return (
                            <li key={l.id} className="card p-5 flex flex-col">
                                <h2 className="text-lg font-semibold leading-snug">{l.title}</h2>
                                <p className="text-xs text-muted mt-1">
                                    {l.scenes.length} slides - {l.fileName} - {new Date(l.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
                                </p>
                                {l.overview && <p className="text-sm mt-3 text-ink line-clamp-3">{l.overview}</p>}
                                {failed > 0 && <p className="text-xs text-clay mt-2">{failed} slide(s) need regenerating - open the lesson to retry.</p>}
                                <div className="flex flex-wrap items-center gap-2 mt-4 pt-4 border-t border-line">
                                    <button className="btn btn-primary" onClick={() => go({ name: 'lesson', id: l.id })}>
                                        <Play size={15} /> Open lesson
                                    </button>
                                    <button className="btn btn-quiet" onClick={() => go({ name: 'tests', lessonId: l.id })}>
                                        <ClipboardCheck size={15} /> Quiz me
                                    </button>
                                    <span className="flex-1" />
                                    {confirmId === l.id ? (
                                        <>
                                            <button className="btn btn-quiet text-bad" onClick={() => remove(l.id)}>Confirm delete</button>
                                            <button className="btn btn-quiet" onClick={() => setConfirmId(null)}>Cancel</button>
                                        </>
                                    ) : (
                                        <button className="btn btn-quiet" aria-label={'Delete ' + l.title} onClick={() => setConfirmId(l.id)}>
                                            <Trash2 size={15} />
                                        </button>
                                    )}
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}
