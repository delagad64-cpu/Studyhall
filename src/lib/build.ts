import type { Board, Lesson, Scene } from '../types';
import { analyzeScene, makeBoard, makeOverview, pool, withRetry, errMsg } from './api';
import { parseFiles } from './parse';
import { deleteLesson, getImage, putImage, putLesson } from './store';

export interface BuildCallbacks {
    onStage: (s: 'reading' | 'understanding' | 'finishing') => void;
    onReadProgress: (done: number, total: number) => void;
    onSceneProgress: (done: number, total: number) => void;
    isCancelled: () => boolean;
}

const nameToTitle = (n: string) => n.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Untitled lesson';

function applyAnalysis(s: Scene, a: { title: string; narration: string; keyPoints: string[]; terms: Scene['terms']; visual: string; board?: Board }): Scene {
    return { ...s, title: a.title, narration: a.narration, keyPoints: a.keyPoints, terms: a.terms, visual: a.visual, board: a.board, status: 'done', error: undefined };
}

export async function buildLesson(files: File[], cb: BuildCallbacks): Promise<{ lesson: Lesson; notice?: string }> {
    cb.onStage('reading');
    const parsed = await parseFiles(files, cb.onReadProgress);
    if (cb.isCancelled()) throw new Error('cancelled');
    const id = crypto.randomUUID();
    const fileName = files.length === 1 ? files[0].name : files.length + ' images';
    const deckTitle = nameToTitle(files[0].name);
    const slides = parsed.slides;
    let scenes: Scene[] = slides.map((s, i) => ({
        index: i,
        title: 'Slide ' + (i + 1),
        narration: '',
        keyPoints: [],
        terms: [],
        visual: '',
        sourceText: s.text.slice(0, 3000),
        imageKind: s.image ? s.imageKind : 'none',
        status: 'pending',
    }));
    try {
        for (let i = 0; i < slides.length; i++) {
            const img = slides[i].image;
            if (img) await putImage(id, i, img);
        }
        cb.onStage('understanding');
        let done = 0;
        cb.onSceneProgress(0, slides.length);
        await pool(
            slides,
            3,
            async (slide, i) => {
                try {
                    const a = await withRetry(() => analyzeScene({ index: i, total: slides.length, text: slide.text, image: slide.image, deckTitle }));
                    scenes[i] = applyAnalysis(scenes[i], a);
                } catch (e) {
                    scenes[i] = { ...scenes[i], status: 'error', error: errMsg(e) };
                }
                done++;
                cb.onSceneProgress(done, slides.length);
            },
            cb.isCancelled
        );
        if (cb.isCancelled()) throw new Error('cancelled');
        cb.onStage('finishing');
        let title = deckTitle;
        let overview = '';
        try {
            const outline = scenes.filter((s) => s.status === 'done').map((s) => 'Slide ' + (s.index + 1) + ': ' + s.title + ' - ' + s.keyPoints.join('; ')).join('\n');
            if (outline) {
                const o = await makeOverview(fileName, outline);
                if (o.title) title = o.title;
                overview = o.overview;
            }
        } catch {
            overview = '';
        }
        scenes = scenes.slice();
        const lesson: Lesson = { id, title, fileName, createdAt: Date.now(), overview, scenes };
        await putLesson(lesson);
        return { lesson, notice: parsed.notice };
    } catch (e) {
        await deleteLesson(id).catch(() => undefined);
        throw e;
    }
}

/** Makes whiteboard walkthroughs for slides that do not have one yet. Runs in the background after a lesson opens. */
export async function addBoards(lesson: Lesson, onProgress: (done: number, total: number) => void): Promise<Lesson> {
    const targets = lesson.scenes.filter((s) => s.status === 'done' && !s.board);
    const scenes = lesson.scenes.slice();
    let done = 0;
    onProgress(0, targets.length);
    await pool(targets, 2, async (s) => {
        try {
            const image = await getImage(lesson.id, s.index);
            const board = await withRetry(() => makeBoard({ index: s.index, total: lesson.scenes.length, text: s.sourceText, image, deckTitle: lesson.title }));
            scenes[s.index] = { ...scenes[s.index], board };
        } catch {
            // leave this slide without a board so it can be retried
        }
        done++;
        onProgress(done, targets.length);
    });
    const updated = { ...lesson, scenes };
    await putLesson(updated);
    return updated;
}

export async function regenerateScene(lesson: Lesson, index: number): Promise<Lesson> {
    const scene = lesson.scenes[index];
    const image = await getImage(lesson.id, index);
    const a = await withRetry(() => analyzeScene({ index, total: lesson.scenes.length, text: scene.sourceText, image, deckTitle: lesson.title }));
    const scenes = lesson.scenes.slice();
    scenes[index] = applyAnalysis(scene, a);
    const updated = { ...lesson, scenes };
    await putLesson(updated);
    return updated;
}

/** Regenerates every slide that failed or was never written, in one go. Stops early if the AI limit is hit, keeping what finished. */
export async function regenerateMissing(
    lesson: Lesson,
    onProgress: (done: number, total: number) => void
): Promise<{ lesson: Lesson; stopped: boolean }> {
    const targets = lesson.scenes.filter((s) => s.status !== 'done');
    const scenes = lesson.scenes.slice();
    let done = 0;
    let stopped = false;
    onProgress(0, targets.length);
    await pool(
        targets,
        2,
        async (s) => {
            try {
                const image = await getImage(lesson.id, s.index);
                const a = await withRetry(() => analyzeScene({ index: s.index, total: lesson.scenes.length, text: s.sourceText, image, deckTitle: lesson.title }), 3);
                scenes[s.index] = applyAnalysis(scenes[s.index], a);
            } catch (e) {
                const msg = errMsg(e);
                scenes[s.index] = { ...scenes[s.index], status: 'error', error: msg };
                if (/limit|busy|quota|balance/i.test(msg)) stopped = true;
            }
            done++;
            onProgress(done, targets.length);
        },
        () => stopped
    );
    const updated = { ...lesson, scenes };
    await putLesson(updated);
    return { lesson: updated, stopped };
}
