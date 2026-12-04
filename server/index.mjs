import express from 'express';
import path from 'node:path';
import dns from 'node:dns/promises';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
const API_KEY = process.env.ANTHROPIC_API_KEY || '';
const ANTHROPIC_BASE = (process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com').replace(/\/+$/, '').replace(/\/v1$/, '');
const GEMINI_KEY = process.env.GEMINI_API_KEY || '';
const PORT = Number(process.env.PORT) || 3000;

class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- small helpers ----------
const str = (v, max = 20000) => (typeof v === 'string' ? v.slice(0, max) : '');
const arr = (v) => (Array.isArray(v) ? v : []);
const strList = (v, maxItems, maxLen = 300) =>
    arr(v)
        .filter((x) => typeof x === 'string' && x.trim().length > 0)
        .slice(0, maxItems)
        .map((x) => x.trim().slice(0, maxLen));
const obj = (v) => (v && typeof v === 'object' ? v : {});
function num(v) {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
    return Number.isFinite(n) ? n : null;
}
function shuffle(a) {
    const out = a.slice();
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const t = out[i];
        out[i] = out[j];
        out[j] = t;
    }
    return out;
}

// ---------- Claude ----------
async function callAnthropic({ system, prompt, content, images, schema, maxTokens }) {
    if (!API_KEY) throw new HttpError(503, 'The AI key is not set up yet. Add ANTHROPIC_API_KEY to the Railway service variables.');
    const blocks = [];
    for (const im of images || []) {
        blocks.push({ type: 'image', source: { type: 'base64', media_type: im.mimeType, data: im.data } });
    }
    blocks.push({ type: 'text', text: content ? prompt + '\n\nMATERIAL:\n' + content : prompt });
    const body = { model: MODEL, max_tokens: maxTokens || 2000, messages: [{ role: 'user', content: blocks }] };
    if (system) body.system = system;
    if (schema) {
        body.tools = [{ name: 'emit_result', description: 'Return the finished result.', input_schema: schema }];
        body.tool_choice = { type: 'tool', name: 'emit_result' };
    }
    for (let attempt = 0; attempt < 4; attempt++) {
        const r = await fetch(ANTHROPIC_BASE + '/v1/messages', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-api-key': API_KEY, authorization: 'Bearer ' + API_KEY, 'anthropic-version': '2023-06-01' },
            body: JSON.stringify(body),
        });
        if (r.ok) {
            const j = await r.json();
            if (schema) {
                const t = arr(j.content).find((b) => b.type === 'tool_use');
                if (!t) throw new HttpError(502, 'The AI did not return a result. Please try again.');
                return t.input;
            }
            return arr(j.content).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
        }
        const busy = r.status === 429 || r.status === 529 || r.status === 503;
        if (busy && attempt < 3) {
            const ra = Number(r.headers.get('retry-after'));
            await sleep(Math.min(20000, ra > 0 ? ra * 1000 : 2000 * 2 ** attempt));
            continue;
        }
        console.error('Anthropic error', r.status, (await r.text().catch(() => '')).slice(0, 400));
        if (busy) throw new HttpError(429, 'The AI service is busy. Please wait a moment and try again.');
        throw new HttpError(502, 'The AI request failed. Please try again.');
    }
    throw new HttpError(429, 'The AI service is busy. Please wait a moment and try again.');
}

// ---------- Gemini (free tier) ----------
const GEMINI_MODELS = [process.env.GEMINI_MODEL, 'gemini-flash-latest', 'gemini-flash-lite-latest'].filter(Boolean);
const GEMINI_GAP = Number(process.env.GEMINI_MIN_GAP_MS) || 4000;
let gemQueue = Promise.resolve();
let gemLast = 0;

// Spaces requests out so the free tier's per-minute limit is not hit when a whole deck is processed.
function gemSlot() {
    const run = gemQueue.then(async () => {
        const wait = gemLast + GEMINI_GAP - Date.now();
        if (wait > 0) await sleep(wait);
        gemLast = Date.now();
    });
    gemQueue = run.catch(() => undefined);
    return run;
}

function parseJsonLoose(text) {
    const t = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    try {
        return JSON.parse(t);
    } catch {
        const a = t.indexOf('{');
        const b = t.lastIndexOf('}');
        if (a >= 0 && b > a) {
            try {
                return JSON.parse(t.slice(a, b + 1));
            } catch {
                /* fall through */
            }
        }
        throw new HttpError(502, 'The AI answer was cut short. Please try again.');
    }
}

async function callGemini({ system, prompt, content, images, schema, maxTokens }) {
    const parts = [];
    for (const im of images || []) parts.push({ inline_data: { mime_type: im.mimeType, data: im.data } });
    let text = content ? prompt + '\n\nMATERIAL:\n' + content : prompt;
    if (schema) text += '\n\nReturn ONLY valid JSON that matches this JSON schema, with no commentary and no code fences:\n' + JSON.stringify(schema);
    parts.push({ text });
    const body = {
        contents: [{ role: 'user', parts }],
        generationConfig: { maxOutputTokens: Math.max(4096, (maxTokens || 2000) * 2), ...(schema ? { responseMimeType: 'application/json' } : {}) },
    };
    if (system) body.systemInstruction = { parts: [{ text: system }] };

    for (let m = 0; m < GEMINI_MODELS.length; m++) {
        const model = GEMINI_MODELS[m];
        for (let attempt = 0; attempt < 4; attempt++) {
            await gemSlot();
            const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
                method: 'POST',
                headers: { 'content-type': 'application/json', 'x-goog-api-key': GEMINI_KEY },
                body: JSON.stringify(body),
            });
            if (r.ok) {
                const j = await r.json();
                const cand = obj(arr(j.candidates)[0]);
                const out = arr(obj(cand.content).parts).map((p) => obj(p).text || '').join('').trim();
                if (!out) throw new HttpError(502, 'The AI returned an empty answer. Please try again.');
                return schema ? parseJsonLoose(out) : out;
            }
            const errText = await r.text().catch(() => '');
            if (r.status === 404 && m < GEMINI_MODELS.length - 1) break; // try the next model name
            if ((r.status === 429 || r.status === 503) && attempt < 3) {
                let wait = Math.min(30000, 5000 * 2 ** attempt);
                const d = errText.match(/"retryDelay":\s*"(\d+(?:\.\d+)?)s"/);
                if (d) wait = Math.min(45000, Number(d[1]) * 1000 + 500);
                await sleep(wait);
                continue;
            }
            console.error('Gemini error', r.status, errText.slice(0, 400));
            if (r.status === 429 || r.status === 503) throw new HttpError(429, 'The free AI limit was reached for now. Wait a minute and try again, or try again tomorrow if the daily limit is used up.');
            if (r.status === 400 && /API key/i.test(errText)) throw new HttpError(503, 'The Gemini API key is not valid. Check GEMINI_API_KEY in Railway.');
            if (r.status === 401 || r.status === 403) throw new HttpError(503, 'The Gemini API key was refused. Check GEMINI_API_KEY in Railway.');
            throw new HttpError(502, 'The AI request failed. Please try again.');
        }
    }
    throw new HttpError(502, 'No Gemini model was available. Set GEMINI_MODEL in Railway.');
}

// ---------- Groq (free, no card; OpenAI-compatible) ----------
const GROQ_KEY = process.env.GROQ_API_KEY || '';
const GROQ_MODELS = [process.env.GROQ_MODEL, 'meta-llama/llama-4-scout-17b-16e-instruct', 'qwen/qwen3.6-27b'].filter(Boolean);

async function callGroq({ system, prompt, content, images, schema, maxTokens }) {
    const parts = [];
    let text = content ? prompt + '\n\nMATERIAL:\n' + content : prompt;
    if (schema) text += '\n\nReturn ONLY valid JSON that matches this JSON schema, with no commentary and no code fences:\n' + JSON.stringify(schema);
    parts.push({ type: 'text', text });
    for (const im of (images || []).slice(0, 3)) parts.push({ type: 'image_url', image_url: { url: 'data:' + im.mimeType + ';base64,' + im.data } });
    const messages = [];
    if (system) messages.push({ role: 'system', content: system });
    messages.push({ role: 'user', content: parts });
    let lastStatus = 0;
    for (let m = 0; m < GROQ_MODELS.length; m++) {
        for (let attempt = 0; attempt < 3; attempt++) {
            const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
                method: 'POST',
                headers: { 'content-type': 'application/json', authorization: 'Bearer ' + GROQ_KEY },
                body: JSON.stringify({ model: GROQ_MODELS[m], messages, max_tokens: Math.max(2048, maxTokens || 2000), temperature: 0.4, ...(schema ? { response_format: { type: 'json_object' } } : {}) }),
            });
            lastStatus = r.status;
            if (r.ok) {
                const j = await r.json();
                const out = String(obj(obj(arr(j.choices)[0]).message).content || '').trim();
                if (!out) throw new HttpError(502, 'The AI returned an empty answer. Please try again.');
                return schema ? parseJsonLoose(out) : out;
            }
            const errText = await r.text().catch(() => '');
            if (r.status === 429 && attempt < 2) {
                const ra = Number(r.headers.get('retry-after'));
                await sleep(Math.min(20000, (Number.isFinite(ra) && ra > 0 ? ra * 1000 : 3000 * 2 ** attempt) + 300));
                continue;
            }
            console.error('Groq error', r.status, GROQ_MODELS[m], errText.slice(0, 300));
            if (r.status === 404 || r.status === 400) break; // try the next model name
            break;
        }
    }
    if (lastStatus === 429) throw new HttpError(429, 'The free AI limit was reached for now. Wait a minute and try again.');
    if (lastStatus === 401 || lastStatus === 403) throw new HttpError(503, 'The Groq API key was refused. Check GROQ_API_KEY in Railway.');
    throw new HttpError(502, 'The AI request failed. Please try again.');
}

// Tries each configured provider in order (Claude, Groq, Gemini). A provider that just failed is skipped for a few minutes,
// so an empty balance or a used-up free limit does not slow every request down.
const cooldown = {};
async function callAI(opts) {
    const providers = [];
    if (API_KEY) providers.push(['anthropic', callAnthropic]);
    if (GROQ_KEY) providers.push(['groq', callGroq]);
    if (GEMINI_KEY) providers.push(['gemini', callGemini]);
    if (!providers.length) throw new HttpError(503, 'The AI key is not set up yet. Add GROQ_API_KEY (free), GEMINI_API_KEY or ANTHROPIC_API_KEY to the Railway service variables.');
    const now = Date.now();
    const ready = providers.filter(([n]) => !(cooldown[n] > now));
    const order = ready.length ? ready : providers;
    let last;
    for (const [name, fn] of order) {
        try {
            return await fn(opts);
        } catch (e) {
            last = e;
            cooldown[name] = Date.now() + 5 * 60 * 1000;
            console.error('AI provider ' + name + ' failed, trying the next one:', e && e.message);
        }
    }
    throw last;
}

// ---------- schemas ----------
const S = { type: 'string' };
const N = { type: 'number' };
const SL = { type: 'array', items: { type: 'string' } };
const TERMS = { type: 'array', items: { type: 'object', properties: { term: S, definition: S }, required: ['term', 'definition'] } };

const ANALYZE_SCHEMA = {
    type: 'object',
    properties: { title: S, narration: S, keyPoints: SL, terms: TERMS, visual: S },
    required: ['title', 'narration', 'keyPoints', 'terms', 'visual'],
};

const BOARD_SCHEMA = {
    type: 'object',
    properties: {
        graph: { type: 'object', properties: { xMin: N, xMax: N, yMin: N, yMax: N, xLabel: S, yLabel: S } },
        steps: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    say: S,
                    write: SL,
                    curve: {
                        type: 'object',
                        properties: {
                            expr: S,
                            points: { type: 'array', items: { type: 'object', properties: { x: N, y: N }, required: ['x', 'y'] } },
                            label: S,
                        },
                    },
                    mark: { type: 'object', properties: { x: N, y: N, label: S } },
                },
                required: ['say', 'write'],
            },
        },
    },
    required: ['steps'],
};

const BOARD_PROMPT =
    'board: a whiteboard walkthrough that the tutor writes and draws live after explaining the slide. ' +
    'Use it when the slide has maths, formulas, calculations, worked problems, graphs, curves, data trends, or a technical process that is easier to follow when drawn or solved step by step; otherwise return steps as an empty array. ' +
    'Each step has: say (1 or 2 plain spoken sentences the tutor says while writing, with maths spoken in words such as "x squared minus four", never raw symbols), ' +
    'write (0 to 3 short lines written on the board in plain text using unicode symbols such as ², √, ×, ÷, ≤, →, π, with fractions written as a/b and one calculation per line so the working can be copied), ' +
    'and optionally curve (one curve drawn on the graph in this step: expr in terms of x such as x^2 - 4*x + 3, sin(x), 2*exp(-x), 1/x or sqrt(x); if there is no formula give points as {x,y} pairs from left to right; plus a short label) ' +
    'and mark (a point to plot or highlight with x, y and a short label, for example an intercept, turning point or intersection). ' +
    'For a worked problem give the complete solution in 3 to 8 steps from the given information to the final answer, and state the answer in the last step. ' +
    'For graphs or curves also set graph with xMin, xMax, yMin, yMax (a window that shows the axes and the interesting features) and axis labels, then draw one curve per step and mark key points such as intercepts, maxima, minima and asymptotes. ' +
    'Only use numbers, functions and data that come from the slide or follow correctly from it. Check every calculation. Never invent data.';

const ANALYZE_SYSTEM =
    'You are an exceptional university tutor recording a narrated lecture video from one slide. ' +
    'You cover every single thing on the slide, you never invent content that is not there, and you teach so the student truly understands.';

const QUIZ_SCHEMA = {
    type: 'object',
    properties: {
        questions: {
            type: 'array',
            items: {
                type: 'object',
                properties: {
                    type: { type: 'string', enum: ['mcq', 'tf', 'short'] },
                    question: S,
                    options: SL,
                    answerIndex: N,
                    modelAnswer: S,
                    explanation: S,
                    topic: S,
                },
                required: ['type', 'question', 'options', 'answerIndex', 'modelAnswer', 'explanation', 'topic'],
            },
        },
    },
    required: ['questions'],
};

const RESEARCH_SCHEMA = {
    type: 'object',
    properties: {
        summary: S,
        sections: { type: 'array', items: { type: 'object', properties: { heading: S, body: S }, required: ['heading', 'body'] } },
        keyTerms: TERMS,
        studyQuestions: SL,
        furtherReading: SL,
    },
    required: ['summary', 'sections', 'keyTerms', 'studyQuestions', 'furtherReading'],
};

// ---------- normalisers ----------
function normalizeAnalysis(data, index) {
    const d = obj(data);
    const terms = arr(d.terms)
        .map((t) => obj(t))
        .filter((t) => str(t.term).trim() && str(t.definition).trim())
        .slice(0, 6)
        .map((t) => ({ term: str(t.term, 80).trim(), definition: str(t.definition, 400).trim() }));
    return {
        title: str(d.title, 120).trim() || 'Slide ' + (index + 1),
        narration: str(d.narration, 4000).trim(),
        keyPoints: strList(d.keyPoints, 7),
        terms,
        visual: str(d.visual, 400).trim(),
    };
}

function normalizeBoard(data) {
    const d = obj(data);
    const steps = arr(d.steps)
        .map((s) => obj(s))
        .map((s) => {
            const c = obj(s.curve);
            const expr = str(c.expr, 140).trim();
            const points = [];
            for (const p of arr(c.points).slice(0, 80)) {
                const o = obj(p);
                const x = num(o.x);
                const y = num(o.y);
                if (x !== null && y !== null) points.push({ x, y });
            }
            const hasCurve = expr.length > 0 || points.length >= 2;
            const m = obj(s.mark);
            const mx = num(m.x);
            const my = num(m.y);
            return {
                say: str(s.say, 500).trim(),
                write: strList(s.write, 3, 110),
                curve: hasCurve ? { expr: expr || undefined, points: points.length >= 2 ? points : undefined, label: str(c.label, 40).trim() } : undefined,
                mark: mx !== null && my !== null ? { x: mx, y: my, label: str(m.label, 40).trim() } : undefined,
            };
        })
        .filter((s) => s.say)
        .slice(0, 10);
    const g = obj(d.graph);
    const xMin = num(g.xMin);
    const xMax = num(g.xMax);
    const yMin = num(g.yMin);
    const yMax = num(g.yMax);
    const graphOk = xMin !== null && xMax !== null && yMin !== null && yMax !== null && xMax > xMin && yMax > yMin && steps.some((s) => s.curve || s.mark);
    if (!graphOk) return { steps: steps.map((s) => ({ say: s.say, write: s.write })) };
    return { graph: { xMin, xMax, yMin, yMax, xLabel: str(g.xLabel, 30).trim(), yLabel: str(g.yLabel, 30).trim() }, steps };
}

function plan(count, k) {
    const keys = ['mcq', 'tf', 'short'].filter((x) => k[x]);
    if (!keys.length) keys.push('mcq');
    const weights = { mcq: 3, tf: 1, short: 1.5 };
    const sum = keys.reduce((a, x) => a + weights[x], 0);
    const out = { mcq: 0, tf: 0, short: 0 };
    let used = 0;
    keys.forEach((x) => {
        const n = Math.max(1, Math.floor((count * weights[x]) / sum));
        out[x] = n;
        used += n;
    });
    let i = 0;
    while (used < count) {
        out[keys[i % keys.length]]++;
        used++;
        i++;
    }
    while (used > count) {
        const biggest = keys.reduce((a, x) => (out[x] > out[a] ? x : a), keys[0]);
        out[biggest]--;
        used--;
    }
    return out;
}

// ---------- safe web page reading ----------
function isPrivateIp(ip) {
    if (net.isIPv4(ip)) {
        const [a, b] = ip.split('.').map(Number);
        return a === 10 || a === 127 || a === 0 || a >= 224 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
    }
    const l = ip.toLowerCase();
    return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80') || l.startsWith('::ffff:');
}

async function safeFetch(start) {
    let url = start;
    for (let i = 0; i < 4; i++) {
        let parsed;
        try {
            parsed = new URL(url);
        } catch {
            throw new HttpError(400, 'That link is not valid.');
        }
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new HttpError(400, 'The link must start with http:// or https://');
        const addrs = await dns.lookup(parsed.hostname, { all: true }).catch(() => []);
        if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) throw new HttpError(400, 'That link cannot be read.');
        const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(12000), headers: { 'user-agent': 'StudyhallBot/1.0' } });
        const loc = r.headers.get('location');
        if (r.status >= 300 && r.status < 400 && loc) {
            url = new URL(loc, url).toString();
            continue;
        }
        return r;
    }
    throw new HttpError(502, 'Could not read that web page.');
}

function htmlToText(html) {
    const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
    const text = html
        .replace(/<(script|style|noscript|svg)[\s\S]*?<\/\1>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/\s+/g, ' ')
        .trim();
    return { title: title.replace(/\s+/g, ' ').trim(), text };
}

// ---------- app ----------
const app = express();
app.use(express.json({ limit: '25mb' }));

const route = (fn) => async (req, res) => {
    try {
        res.json(await fn(req.body || {}));
    } catch (e) {
        if (e instanceof HttpError) return res.status(e.status).json({ error: e.message });
        console.error(e);
        res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
};

app.get('/api/_healthcheck', (_req, res) => res.json({ message: 'Success', aiConfigured: Boolean(GEMINI_KEY || API_KEY || GROQ_KEY), provider: [API_KEY && 'anthropic', GROQ_KEY && 'groq', GEMINI_KEY && 'gemini'].filter(Boolean).join('+') || 'none' }));

app.post('/api/analyze-slide', route(async (b) => {
    const index = Number(b.index) || 0;
    const total = Number(b.total) || 1;
    const text = str(b.text, 9000).trim();
    const imageData = typeof b.image === 'string' ? b.image : '';
    const mimeType = typeof b.mimeType === 'string' && b.mimeType ? b.mimeType : 'image/jpeg';
    if (!text && !imageData) {
        return { title: 'Slide ' + (index + 1), narration: 'This slide has no readable content, so we will move on to the next one.', keyPoints: [], terms: [], visual: '' };
    }
    const prompt =
        'This is slide ' + (index + 1) + ' of ' + total + ' from the deck "' + str(b.deckTitle, 200) + '". ' +
        'Produce: (1) title: a short title for the slide. ' +
        '(2) narration: a spoken explanation of EVERYTHING on this slide, in order. Go through every heading, bullet, label, number, table cell, chart axis and trend, diagram element, caption and any speaker notes given. ' +
        'Explain what each means, define jargon in plain words, give one concrete example or analogy where it helps, and end with a one-sentence takeaway. ' +
        'Do not skip items and do not add facts that are not supported by the slide. 90 to 300 words depending on how much is on the slide. Plain spoken sentences only: no markdown, no bullet symbols. ' +
        '(3) keyPoints: 3 to 6 short phrases a student should remember. ' +
        '(4) terms: up to 5 important terms with plain definitions. ' +
        '(5) visual: one sentence describing any image, chart or diagram, or an empty string if none.';
    const data = await callAI({
        system: ANALYZE_SYSTEM,
        prompt,
        content: text || undefined,
        images: imageData ? [{ data: imageData, mimeType }] : undefined,
        schema: ANALYZE_SCHEMA,
        maxTokens: 3000,
    });
    return normalizeAnalysis(data, index);
}));

app.post('/api/whiteboard', route(async (b) => {
    const index = Number(b.index) || 0;
    const total = Number(b.total) || 1;
    const text = str(b.text, 9000).trim();
    const imageData = typeof b.image === 'string' ? b.image : '';
    const mimeType = typeof b.mimeType === 'string' && b.mimeType ? b.mimeType : 'image/jpeg';
    if (!text && !imageData) return { board: { steps: [] } };
    const prompt = 'This is slide ' + (index + 1) + ' of ' + total + ' from the deck "' + str(b.deckTitle, 200) + '". Produce ' + BOARD_PROMPT;
    const data = await callAI({
        system: ANALYZE_SYSTEM,
        prompt,
        content: text || undefined,
        images: imageData ? [{ data: imageData, mimeType }] : undefined,
        schema: { type: 'object', properties: { board: BOARD_SCHEMA }, required: ['board'] },
        maxTokens: 3500,
    });
    return { board: normalizeBoard(obj(data).board) };
}));

app.post('/api/overview', route(async (b) => {
    const outline = str(b.outline, 14000);
    if (!outline) throw new HttpError(400, 'outline is required');
    const data = await callAI({
        prompt: 'Here is an outline of a slide deck from the file "' + str(b.fileName, 200) + '". Give it a clear title (max 8 words) and a 2 to 3 sentence overview telling a student what they will learn.',
        content: outline,
        schema: { type: 'object', properties: { title: S, overview: S }, required: ['title', 'overview'] },
        maxTokens: 600,
    });
    const d = obj(data);
    return { title: str(d.title, 120).trim(), overview: str(d.overview, 800).trim() };
}));

app.post('/api/ask', route(async (b) => {
    const question = str(b.question, 800).trim();
    if (!question) throw new HttpError(400, 'question is required');
    const answer = await callAI({
        system: 'You are a patient tutor. Use the slide context first. If the question goes beyond the slide, answer from general knowledge and say so. 80 to 180 words, plain text, no markdown.',
        prompt: 'Deck overview: ' + str(b.overview, 800) + '\n\nCurrent slide:\n' + str(b.slide, 5000) + '\n\nStudent question: ' + question,
        maxTokens: 700,
    });
    return { answer };
}));

app.post('/api/research', route(async (b) => {
    const query = str(b.query, 600).trim();
    if (query.length < 3) throw new HttpError(400, 'Please enter a question or topic.');
    const deep = b.depth === 'deep';
    const context = str(b.context, 12000).trim();
    const url = str(b.url, 500).trim();
    let pageText = '';
    let source = null;
    if (url) {
        const r = await safeFetch(url).catch((e) => {
            if (e instanceof HttpError) throw e;
            throw new HttpError(502, 'Could not read that web page.');
        });
        if (r.status >= 400) throw new HttpError(502, 'Could not read that web page.');
        const page = htmlToText((await r.text()).slice(0, 1500000));
        if (!page.text) throw new HttpError(502, 'Could not read that web page.');
        pageText = page.text.slice(0, 14000);
        source = page.title ? page.title + ' (' + url + ')' : url;
    }
    const material = [pageText ? 'WEB PAGE TEXT:\n' + pageText : '', context ? 'STUDENT LESSON MATERIAL:\n' + context : ''].filter(Boolean).join('\n\n');
    const prompt =
        'Research question: ' + query + '\n\n' +
        (deep
            ? 'Write an in-depth study guide: a summary of 3 to 4 sentences, 5 to 7 sections with headings, each 2 to 4 short paragraphs (separate paragraphs with a blank line).'
            : 'Write a clear study answer: a summary of 2 to 3 sentences and 3 sections with headings, each 1 to 2 short paragraphs.') +
        ' Then give 4 to 8 key terms with definitions, 4 to 5 study questions that push deeper, and 3 to 4 suggestions for further reading described by author or type of source. ' +
        'Plain text only, no markdown. Do not invent URLs, statistics, quotes or citations; if you are unsure of something, say so.' +
        (material ? '\n\nUse this material where relevant and prefer it over your own memory:\n' + material : '');
    const data = obj(await callAI({
        system: 'You are a careful research tutor who explains topics accurately to students and is honest about uncertainty.',
        prompt,
        schema: RESEARCH_SCHEMA,
        maxTokens: deep ? 4500 : 2200,
    }));
    const sections = arr(data.sections)
        .map((s) => obj(s))
        .filter((s) => str(s.heading).trim() && str(s.body).trim())
        .map((s) => ({ heading: str(s.heading, 160).trim(), body: str(s.body, 4000).trim() }));
    const keyTerms = arr(data.keyTerms)
        .map((t) => obj(t))
        .filter((t) => str(t.term).trim() && str(t.definition).trim())
        .map((t) => ({ term: str(t.term, 100).trim(), definition: str(t.definition, 500).trim() }));
    return {
        summary: str(data.summary, 1500).trim(),
        sections,
        keyTerms,
        studyQuestions: strList(data.studyQuestions, 6),
        furtherReading: strList(data.furtherReading, 5),
        source,
    };
}));

app.post('/api/quiz', route(async (b) => {
    const material = str(b.material, 16000).trim();
    const topic = str(b.topic, 200).trim();
    if (!material && !topic) throw new HttpError(400, 'Provide a lesson or a topic.');
    const count = Math.min(20, Math.max(3, Number(b.count) || 10));
    const difficulty = ['easy', 'medium', 'hard'].includes(str(b.difficulty)) ? str(b.difficulty) : 'medium';
    const k = obj(b.kinds);
    const kinds = { mcq: k.mcq !== false, tf: k.tf !== false, short: k.short !== false };
    const p = plan(count, kinds);
    const prompt =
        'Write exactly ' + count + ' questions: ' + p.mcq + ' multiple choice (type mcq, exactly 4 options, answerIndex 0 to 3), ' +
        p.tf + ' true or false (type tf, options ["True","False"], answerIndex 0 for True or 1 for False), ' +
        p.short + ' short answer (type short, options empty array, answerIndex -1, modelAnswer a 1 to 3 sentence ideal answer). ' +
        'For mcq and tf also set modelAnswer to the correct answer text. Difficulty: ' + difficulty + '. ' +
        'Mix recall, understanding and application. Cover the whole scope evenly. Never refer to slide numbers. ' +
        'explanation: 1 to 2 sentences on why the answer is right. topic: a 1 to 3 word label. ' +
        (material ? 'Base every question only on this material:\n' + material : 'Topic: ' + topic + '. Use accurate general knowledge.');
    const data = await callAI({
        system: 'You are an expert exam writer. Questions are unambiguous, fair and have exactly one correct answer.',
        prompt,
        schema: QUIZ_SCHEMA,
        maxTokens: Math.min(8000, 380 * count + 600),
    });
    const raw = arr(obj(data).questions).map((q) => obj(q));
    const questions = [];
    for (const q of raw) {
        const type = str(q.type);
        const question = str(q.question, 600).trim();
        if (!question) continue;
        const base = {
            question,
            modelAnswer: str(q.modelAnswer, 600).trim(),
            explanation: str(q.explanation, 600).trim(),
            topic: str(q.topic, 40).trim() || 'General',
        };
        if (type === 'mcq') {
            const opts = strList(q.options, 4, 200);
            const idx = Number(q.answerIndex);
            if (opts.length !== 4 || !(idx >= 0 && idx <= 3)) continue;
            const correct = opts[idx];
            const mixed = shuffle(opts);
            questions.push({ type: 'mcq', ...base, options: mixed, answerIndex: mixed.indexOf(correct) });
        } else if (type === 'tf') {
            const idx = Number(q.answerIndex) === 1 ? 1 : 0;
            questions.push({ type: 'tf', ...base, options: ['True', 'False'], answerIndex: idx });
        } else if (type === 'short' && base.modelAnswer) {
            questions.push({ type: 'short', ...base, options: [], answerIndex: -1 });
        }
    }
    if (!questions.length) throw new HttpError(502, 'Could not build questions. Please try again.');
    return { questions: shuffle(questions) };
}));

app.post('/api/grade', route(async (b) => {
    const items = arr(b.items).slice(0, 12).map((i) => obj(i));
    if (!items.length) throw new HttpError(400, 'Nothing to grade.');
    const listing = items
        .map((i, n) => n + 1 + '. Question: ' + str(i.question, 600) + '\nIdeal answer: ' + str(i.modelAnswer, 600) + '\nStudent answer: ' + str(i.answer, 1200))
        .join('\n\n');
    const data = await callAI({
        system: 'You grade short answers fairly. Give credit for correct meaning even if the wording differs.',
        prompt:
            'Grade each student answer. score must be 1 (correct), 0.5 (partly correct) or 0 (wrong or empty). feedback: one encouraging sentence saying what was right or what was missing. Return one result per item in the same order.\n\n' + listing,
        schema: {
            type: 'object',
            properties: { results: { type: 'array', items: { type: 'object', properties: { score: N, feedback: S }, required: ['score', 'feedback'] } } },
            required: ['results'],
        },
        maxTokens: 1500,
    });
    const res = arr(obj(data).results).map((r) => obj(r));
    return {
        results: items.map((_, n) => {
            const r = res[n] || {};
            const s = Number(r.score);
            return { score: s >= 0.75 ? 1 : s >= 0.25 ? 0.5 : 0, feedback: str(r.feedback, 400).trim() };
        }),
    };
}));

app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));

const dist = path.join(__dirname, '..', 'dist');
app.use(express.static(dist, { maxAge: '1h', index: 'index.html' }));
app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));

app.listen(PORT, '0.0.0.0', () => {
    console.log('Studyhall listening on ' + PORT + ' (AI: ' + ([API_KEY && 'anthropic', GROQ_KEY && 'groq', GEMINI_KEY && 'gemini'].filter(Boolean).join(' > ') || 'not configured') + ')');
});
