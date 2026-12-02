export const MAX_SLIDES = 200;
export const MAX_BYTES = 200 * 1024 * 1024;

export interface RawSlide {
    text: string;
    image?: Blob;
    imageKind: 'page' | 'figure' | 'none';
}
export interface ParseResult {
    slides: RawSlide[];
    notice?: string;
}
type Progress = (done: number, total: number) => void;

const ext = (n: string) => (n.split('.').pop() || '').toLowerCase();

function canvasToBlob(c: HTMLCanvasElement, q = 0.85): Promise<Blob> {
    return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not render a slide image.'))), 'image/jpeg', q));
}

export async function imageToJpeg(blob: Blob, maxDim = 1600): Promise<Blob> {
    const bmp = await createImageBitmap(blob);
    const s = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * s));
    c.height = Math.max(1, Math.round(bmp.height * s));
    const ctx = c.getContext('2d');
    if (!ctx) throw new Error('Canvas is not available in this browser.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    return canvasToBlob(c);
}

async function parseImages(files: File[], onProgress: Progress): Promise<ParseResult> {
    const sorted = files.slice().sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const slides: RawSlide[] = [];
    for (let i = 0; i < Math.min(sorted.length, MAX_SLIDES); i++) {
        slides.push({ text: '', image: await imageToJpeg(sorted[i]), imageKind: 'page' });
        onProgress(i + 1, sorted.length);
    }
    return { slides, notice: sorted.length > MAX_SLIDES ? 'Only the first ' + MAX_SLIDES + ' images were used.' : undefined };
}

async function parsePdf(file: File, onProgress: Progress): Promise<ParseResult> {
    const pdfjs = await import('pdfjs-dist');
    const worker = (await import('pdfjs-dist/build/pdf.worker.min.js?url')).default;
    pdfjs.GlobalWorkerOptions.workerSrc = worker;
    const data = new Uint8Array(await file.arrayBuffer());
    const doc = await pdfjs.getDocument({ data }).promise;
    const total = Math.min(doc.numPages, MAX_SLIDES);
    const slides: RawSlide[] = [];
    for (let i = 1; i <= total; i++) {
        const page = await doc.getPage(i);
        const base = page.getViewport({ scale: 1 });
        const scale = Math.min(3, 1600 / Math.max(base.width, base.height));
        const vp = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(vp.width));
        canvas.height = Math.max(1, Math.floor(vp.height));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Canvas is not available in this browser.');
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
        const blob = await canvasToBlob(canvas);
        const tc = await page.getTextContent();
        const text = tc.items.map((it) => ('str' in it ? it.str : '')).join(' ').replace(/\s+/g, ' ').trim();
        slides.push({ text, image: blob, imageKind: 'page' });
        page.cleanup();
        onProgress(i, total);
    }
    return { slides, notice: doc.numPages > MAX_SLIDES ? 'This file has ' + doc.numPages + ' pages. The first ' + MAX_SLIDES + ' were used; build the rest as a second lesson.' : undefined };
}

function decode(s: string): string {
    return s
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
        .replace(/&amp;/g, '&');
}

function xmlText(xml: string): string {
    const out: string[] = [];
    for (const p of xml.split('</a:p>')) {
        const parts = Array.from(p.matchAll(/<a:t(?:\s[^>]*)?>([^<]*)<\/a:t>/g)).map((m) => decode(m[1]));
        const line = parts.join('').trim();
        if (line) out.push(line);
    }
    return out.join('\n');
}

function attr(tag: string, name: string): string {
    const m = tag.match(new RegExp('\\b' + name + '="([^"]*)"'));
    return m ? m[1] : '';
}

function parseRels(xml: string) {
    return (xml.match(/<Relationship\b[^>]*>/g) || []).map((t) => ({ id: attr(t, 'Id'), type: attr(t, 'Type'), target: attr(t, 'Target') }));
}

function resolvePath(base: string, target: string): string {
    if (target.startsWith('/')) return target.slice(1);
    const out: string[] = [];
    for (const p of (base + target).split('/')) {
        if (p === '..') out.pop();
        else if (p && p !== '.') out.push(p);
    }
    return out.join('/');
}

async function parsePptx(file: File, onProgress: Progress): Promise<ParseResult> {
    const JSZip = (await import('jszip')).default;
    const zip = await JSZip.loadAsync(file);
    const read = async (p: string) => {
        const f = zip.file(p);
        return f ? f.async('string') : '';
    };
    let paths: string[] = [];
    const pres = await read('ppt/presentation.xml');
    const presRels = await read('ppt/_rels/presentation.xml.rels');
    if (pres && presRels) {
        const rels = parseRels(presRels);
        const ids = (pres.match(/<p:sldId\b[^>]*>/g) || []).map((t) => attr(t, 'r:id'));
        paths = ids.flatMap((id) => {
            const r = rels.find((x) => x.id === id);
            return r ? [resolvePath('ppt/', r.target)] : [];
        });
    }
    if (!paths.length) {
        const num = (n: string) => Number((n.match(/slide(\d+)\.xml$/) || [])[1] || 0);
        paths = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => num(a) - num(b));
    }
    if (!paths.length) throw new Error('No slides were found in that PowerPoint file.');
    const total = Math.min(paths.length, MAX_SLIDES);
    const slides: RawSlide[] = [];
    for (let i = 0; i < total; i++) {
        const p = paths[i];
        const name = p.split('/').pop() || '';
        const xml = await read(p);
        const rels = parseRels(await read('ppt/slides/_rels/' + name + '.rels'));
        let text = xmlText(xml);
        const notesRel = rels.find((r) => r.type.endsWith('/notesSlide'));
        if (notesRel) {
            const notes = xmlText(await read(resolvePath('ppt/slides/', notesRel.target))).split('\n').filter((l) => !/^\d+$/.test(l)).join('\n');
            if (notes) text += '\n\nSpeaker notes:\n' + notes;
        }
        let best: Blob | undefined;
        for (const r of rels.filter((x) => x.type.endsWith('/image')).slice(0, 3)) {
            const f = zip.file(resolvePath('ppt/slides/', r.target));
            if (!f) continue;
            const b = await f.async('blob');
            if (!best || b.size > best.size) best = b;
        }
        let image: Blob | undefined;
        if (best) {
            try {
                image = await imageToJpeg(best);
            } catch {
                image = undefined;
            }
        }
        slides.push({ text, image, imageKind: image ? 'figure' : 'none' });
        onProgress(i + 1, total);
    }
    return { slides, notice: paths.length > MAX_SLIDES ? 'This deck has ' + paths.length + ' slides. The first ' + MAX_SLIDES + ' were used.' : undefined };
}

function splitText(t: string): string[] {
    const lines = t.replace(/\r/g, '').split('\n');
    const chunks: string[] = [];
    let cur: string[] = [];
    const flush = () => {
        const s = cur.join('\n').trim();
        if (s) chunks.push(s);
        cur = [];
    };
    const hasHeadings = lines.some((l) => /^#{1,2}\s/.test(l));
    for (const l of lines) {
        if (/^---+\s*$/.test(l)) {
            flush();
            continue;
        }
        if (hasHeadings && /^#{1,2}\s/.test(l)) flush();
        cur.push(l);
        if (!hasHeadings && l.trim() === '' && cur.join('\n').length > 1400) flush();
    }
    flush();
    return chunks;
}

async function parseTextFile(file: File, onProgress: Progress): Promise<ParseResult> {
    const chunks = splitText(await file.text());
    if (!chunks.length) throw new Error('That text file is empty.');
    const slides = chunks.slice(0, MAX_SLIDES).map((text) => ({ text, imageKind: 'none' as const }));
    onProgress(slides.length, slides.length);
    return { slides, notice: chunks.length > MAX_SLIDES ? 'Only the first ' + MAX_SLIDES + ' sections were used.' : undefined };
}

export async function parseFiles(files: File[], onProgress: Progress): Promise<ParseResult> {
    if (!files.length) throw new Error('Choose a file first.');
    if (files.reduce((a, f) => a + f.size, 0) > MAX_BYTES) {
        throw new Error('That upload is over 200 MB. Split it into smaller parts and build each as its own lesson.');
    }
    const exts = files.map((f) => ext(f.name));
    const imgExts = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'];
    if (exts.every((e) => imgExts.includes(e))) return parseImages(files, onProgress);
    if (files.length > 1) throw new Error('Upload one PDF, PowerPoint or text file at a time, or several images together.');
    const f = files[0];
    const e = exts[0];
    if (e === 'pdf') return parsePdf(f, onProgress);
    if (e === 'pptx') return parsePptx(f, onProgress);
    if (['txt', 'md', 'markdown'].includes(e)) return parseTextFile(f, onProgress);
    if (e === 'ppt') throw new Error('Old .ppt files cannot be read. In PowerPoint use File > Save As and choose PDF or .pptx, then upload that.');
    throw new Error('.' + e + ' files are not supported. Use PDF, PPTX, images or plain text. For Keynote or Google Slides, export to PDF first.');
}
