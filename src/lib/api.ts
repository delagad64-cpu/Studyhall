import type { Board, Question, ResearchResult, Term } from '../types';

interface ApiError extends Error {
    response?: { status: number; data: { error?: string; message?: string } | null };
}

/** Tiny replacement for the old hosted client: JSON over fetch, errors carry response.data. */
const api = {
    async post(url: string, body: unknown): Promise<{ data: unknown }> {
        let r: Response;
        try {
            r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        } catch {
            throw new Error('Could not reach the server. Check your connection and try again.');
        }
        let data: { error?: string; message?: string } | null = null;
        try {
            data = await r.json();
        } catch {
            data = null;
        }
        if (!r.ok) {
            const err: ApiError = new Error((data && (data.error || data.message)) || 'Request failed (' + r.status + ').');
            err.response = { status: r.status, data };
            throw err;
        }
        return { data };
    },
};

async function prepareImage(file: Blob, maxDimension = 1400): Promise<{ data: string; mimeType: string }> {
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, maxDimension / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * s));
    c.height = Math.max(1, Math.round(bmp.height * s));
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available in this browser.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not prepare the slide image.'))), 'image/jpeg', 0.82));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { data: btoa(bin), mimeType: 'image/jpeg' };
}

export function errMsg(e: unknown): string {
    const x = e as { response?: { data?: { error?: string; message?: string } }; message?: string };
    return (x && x.response && x.response.data && (x.response.data.error || x.response.data.message)) || (x && x.message) || 'Something went wrong. Please try again.';
}

export async function pool<T>(items: T[], size: number, fn: (item: T, i: number) => Promise<void>, shouldStop?: () => boolean): Promise<void> {
    let next = 0;
    const worker = async () => {
        while (next < items.length) {
            if (shouldStop && shouldStop()) return;
            const i = next++;
            await fn(items[i], i);
        }
    };
    await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
}

export async function withRetry<T>(fn: () => Promise<T>, tries = 5): Promise<T> {
    let last: unknown;
    for (let i = 0; i < tries; i++) {
        try {
            return await fn();
        } catch (e) {
            last = e;
            await new Promise((r) => setTimeout(r, Math.min(20000, 3000 * 2 ** i)));
        }
    }
    throw last;
}

export interface Analysis {
    title: string;
    narration: string;
    keyPoints: string[];
    terms: Term[];
    visual: string;
    board?: Board;
}

export async function analyzeScene(a: { index: number; total: number; text: string; image?: Blob; deckTitle: string }): Promise<Analysis> {
    const img = a.image ? await prepareImage(a.image) : undefined;
    const r = await api.post('/api/analyze-slide', {
        index: a.index,
        total: a.total,
        text: a.text.slice(0, 8000),
        deckTitle: a.deckTitle,
        image: img ? img.data : undefined,
        mimeType: img ? img.mimeType : undefined,
    });
    return r.data as Analysis;
}

export async function makeBoard(a: { index: number; total: number; text: string; image?: Blob; deckTitle: string }): Promise<Board> {
    const img = a.image ? await prepareImage(a.image) : undefined;
    const r = await api.post('/api/whiteboard', {
        index: a.index,
        total: a.total,
        text: a.text.slice(0, 8000),
        deckTitle: a.deckTitle,
        image: img ? img.data : undefined,
        mimeType: img ? img.mimeType : undefined,
    });
    return (r.data as { board: Board }).board;
}

export async function makeOverview(fileName: string, outline: string): Promise<{ title: string; overview: string }> {
    const r = await api.post('/api/overview', { fileName, outline });
    return r.data as { title: string; overview: string };
}

export async function askTutor(question: string, slide: string, overview: string): Promise<string> {
    const r = await api.post('/api/ask', { question, slide, overview });
    return (r.data as { answer: string }).answer;
}

export async function research(a: { query: string; depth: 'quick' | 'deep'; context?: string; url?: string }): Promise<ResearchResult> {
    const r = await api.post('/api/research', a);
    return r.data as ResearchResult;
}

export async function generateQuiz(a: {
    material?: string;
    topic?: string;
    count: number;
    difficulty: string;
    kinds: { mcq: boolean; tf: boolean; short: boolean };
}): Promise<Question[]> {
    const r = await api.post('/api/quiz', a);
    return (r.data as { questions: Question[] }).questions;
}

export async function gradeAnswers(items: { question: string; modelAnswer: string; answer: string }[]): Promise<{ score: number; feedback: string }[]> {
    const r = await api.post('/api/grade', { items });
    return (r.data as { results: { score: number; feedback: string }[] }).results;
}
