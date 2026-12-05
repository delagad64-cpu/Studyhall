import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2, Pause, Play, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import type { Lesson, Scene } from '../types';
import SlideStage from './SlideStage';
import Whiteboard from './Whiteboard';
import { askTutor, errMsg } from '../lib/api';

function splitSentences(t: string): string[] {
    const parts = t.replace(/\s+/g, ' ').trim().replace(/([.!?])\s+/g, '$1\u0001').split('\u0001');
    return parts.map((p) => p.trim()).filter(Boolean);
}

interface Beat {
    text: string;
    view: 'slide' | 'board';
    step: number;
}

function beatsFor(scene: Scene | undefined): Beat[] {
    if (!scene) return [];
    const out: Beat[] = splitSentences(scene.narration).map((text) => ({ text, view: 'slide' as const, step: -1 }));
    const steps = scene.board ? scene.board.steps : [];
    if (steps.length && out.length) out.push({ text: "Now let's work through it on the whiteboard.", view: 'board', step: -1 });
    steps.forEach((s, i) => splitSentences(s.say).forEach((text) => out.push({ text, view: 'board', step: i })));
    return out;
}

// Voices: prefer Ghanaian English, then other West and East African English, then British.
const REGION_NAMES: Record<string, string> = {
    GH: 'Ghana', NG: 'Nigeria', SL: 'Sierra Leone', LR: 'Liberia', KE: 'Kenya', TZ: 'Tanzania', UG: 'Uganda',
    ZA: 'South Africa', ZW: 'Zimbabwe', GB: 'UK', IE: 'Ireland', AU: 'Australia', US: 'US', CA: 'Canada', IN: 'India', NZ: 'New Zealand',
};
const REGION_SCORE: Record<string, number> = {
    GH: 100, NG: 90, SL: 85, LR: 85, KE: 70, TZ: 70, UG: 70, ZA: 65, ZW: 60, GB: 40, IE: 30, AU: 20, US: 10,
};
const regionOf = (v: SpeechSynthesisVoice) => (v.lang || '').replace('_', '-').split('-')[1]?.toUpperCase() || '';
const voiceScore = (v: SpeechSynthesisVoice) =>
    (REGION_SCORE[regionOf(v)] || 0) + (/natural|neural|online/i.test(v.name) ? 8 : 0) + (/google/i.test(v.name) ? 2 : 0);

function AskTutor({ lesson, si, onAsk }: { lesson: Lesson; si: number; onAsk: () => void }) {
    const [q, setQ] = useState('');
    const [busy, setBusy] = useState(false);
    const [err, setErr] = useState('');
    const [thread, setThread] = useState<{ q: string; a: string }[]>([]);
    const scene = lesson.scenes[si];

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!q.trim() || busy) return;
        onAsk();
        setBusy(true);
        setErr('');
        const question = q.trim();
        try {
            const slide = scene.title + '\n' + scene.sourceText + '\n' + scene.narration;
            const a = await askTutor(question, slide, lesson.overview);
            setThread((t) => [{ q: question, a }, ...t]);
            setQ('');
        } catch (e2) {
            setErr(errMsg(e2));
        } finally {
            setBusy(false);
        }
    };

    return (
        <section className="card p-4 mt-6">
            <h3 className="text-lg font-semibold">Ask about this slide</h3>
            <p className="text-xs text-muted">Stuck on something? Ask in your own words and the tutor answers using slide {si + 1}.</p>
            <form onSubmit={submit} className="flex gap-2 mt-3">
                <input className="field" value={q} onChange={(e) => setQ(e.target.value)} placeholder="For example: why does this matter?" aria-label="Question about this slide" />
                <button className="btn btn-primary" disabled={busy || !q.trim()}>
                    {busy ? <Loader2 size={15} className="animate-spin" /> : 'Ask'}
                </button>
            </form>
            {err && <p role="alert" className="text-sm text-bad mt-2">{err}</p>}
            <div className="mt-3 space-y-3">
                {thread.map((t, i) => (
                    <div key={i} className="text-sm">
                        <div className="font-semibold">{t.q}</div>
                        <p className="mt-1 whitespace-pre-line">{t.a}</p>
                    </div>
                ))}
            </div>
        </section>
    );
}

export default function Player({
    lesson,
    onRegenerate,
    onRegenerateAll,
    onAddBoards,
}: {
    lesson: Lesson;
    onRegenerate: (index: number) => Promise<void>;
    onRegenerateAll: (progress: (done: number, total: number) => void) => Promise<void>;
    onAddBoards: (progress: (done: number, total: number) => void) => Promise<void>;
}) {
    const scenes = lesson.scenes;
    const synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
    const [si, setSi] = useState(0);
    const [sent, setSent] = useState(0);
    const [playing, setPlaying] = useState(false);
    const [rate, setRate] = useState(1);
    const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
    const [voiceURI, setVoiceURI] = useState(() => {
        try {
            return localStorage.getItem('studyhall-voice') || '';
        } catch {
            return '';
        }
    });
    const [silent, setSilent] = useState(false);
    const [busy, setBusy] = useState(false);
    const [tab, setTab] = useState<'slide' | 'board'>('slide');
    const stageRef = useRef<HTMLDivElement>(null);
    const recRef = useRef<MediaRecorder | null>(null);
    const [recording, setRecording] = useState(false);
    const [recMsg, setRecMsg] = useState('');
    const canRecord = typeof navigator !== 'undefined' && !!navigator.mediaDevices && 'getDisplayMedia' in navigator.mediaDevices && typeof MediaRecorder !== 'undefined';
    const [allProg, setAllProg] = useState<{ d: number; t: number } | null>(null);
    const missingScenes = scenes.filter((x) => x.status !== 'done').length;
    const [boardProg, setBoardProg] = useState<{ d: number; t: number } | null>(null);
    const scene = scenes[si];
    const beats = useMemo(() => beatsFor(scene), [scene]);
    const cur = beats[Math.min(sent, beats.length - 1)];

    useEffect(() => {
        if (!synth) return;
        const load = () => {
            const list = synth
                .getVoices()
                .filter((v) => v.lang.toLowerCase().startsWith('en'))
                .sort((a, b) => voiceScore(b) - voiceScore(a) || a.name.localeCompare(b.name));
            setVoices(list);
            setVoiceURI((cur0) => cur0 || (list[0] && voiceScore(list[0]) >= 60 ? list[0].voiceURI : ''));
        };
        load();
        synth.addEventListener('voiceschanged', load);
        return () => synth.removeEventListener('voiceschanged', load);
    }, [synth]);

    useEffect(() => {
        if (!playing || !scene) return;
        if (sent >= beats.length) {
            const t = window.setTimeout(() => {
                if (si < scenes.length - 1) {
                    setSi(si + 1);
                    setSent(0);
                } else {
                    setPlaying(false);
                    setSent(0);
                }
            }, 900);
            return () => window.clearTimeout(t);
        }
        const beat = beats[sent];
        const text = beat.text;
        let cancelled = false;
        let timer: number | undefined;
        const advance = () => {
            if (!cancelled) setSent((n) => n + 1);
        };
        if (synth && !silent) {
            const u = new SpeechSynthesisUtterance(text);
            u.rate = rate;
            let v = voices.find((x) => x.voiceURI === voiceURI);
            // Offline: online-only voices stay silent, so use the best voice installed on this device instead.
            if (!navigator.onLine && (!v || !v.localService)) v = voices.find((x) => x.localService) || v;
            if (v) {
                u.voice = v;
                u.lang = v.lang;
            }
            u.onend = advance;
            u.onerror = advance;
            synth.cancel();
            synth.speak(u);
        } else {
            const words = text.split(/\s+/).length;
            timer = window.setTimeout(advance, Math.max(beat.view === 'board' ? 2800 : 1400, (words * 400) / rate));
        }
        return () => {
            cancelled = true;
            if (timer) window.clearTimeout(timer);
            if (synth) synth.cancel();
        };
    }, [playing, si, sent, beats, rate, voiceURI, voices, silent, synth, scene, scenes.length]);

    // While playing, the stage follows the lesson: slide first, then the whiteboard.
    useEffect(() => {
        if (playing && cur) setTab(cur.view);
    }, [playing, cur ? cur.view : '', si, sent]); // eslint-disable-line react-hooks/exhaustive-deps

    const jump = (i: number) => {
        setSi(Math.max(0, Math.min(scenes.length - 1, i)));
        setSent(0);
        setTab('slide');
    };

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const tag = (e.target as HTMLElement).tagName;
            if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
            if (e.key === ' ') {
                e.preventDefault();
                setPlaying((p) => !p);
            } else if (e.key === 'ArrowRight') jump(si + 1);
            else if (e.key === 'ArrowLeft') jump(si - 1);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    });

    if (!scene) return <p className="text-muted">This lesson has no slides.</p>;

    const kp = scene.keyPoints;
    const slideCount = Math.max(1, beats.filter((b) => b.view === 'slide').length);
    const visible = playing ? Math.min(kp.length, Math.ceil((kp.length * Math.min(sent + 1, slideCount)) / slideCount)) : kp.length;
    const overall = ((si + Math.min(1, sent / Math.max(1, beats.length))) / scenes.length) * 100;

    const stepTotal = scene.board ? scene.board.steps.length : 0;
    const progressed = playing || sent > 0;
    let shown = stepTotal;
    if (progressed && sent < beats.length) {
        shown = 0;
        for (let k = 0; k <= sent; k++) if (beats[k].step >= 0) shown = beats[k].step + 1;
    }

    const missingBoards = scenes.filter((s) => s.status === 'done' && !s.board).length;
    const picked = voices.find((v) => v.voiceURI === voiceURI);
    const offlineVoice = typeof navigator !== 'undefined' && !navigator.onLine ? voices.find((x) => x.localService) : undefined;
    const voiceNote = offlineVoice ? 'You are offline, so the narration uses a voice installed on this device: ' + offlineVoice.name : !synth ? '' : picked ? 'Ghanaian tutor voice: ' + picked.name : 'Pick your voice from the list and it will be remembered as the tutor voice.';

    const regenerate = async () => {
        setBusy(true);
        try {
            await onRegenerate(si);
        } finally {
            setBusy(false);
        }
    };

    const regenerateAll = async () => {
        setAllProg({ d: 0, t: missingScenes });
        try {
            await onRegenerateAll((d, t) => setAllProg({ d, t }));
        } finally {
            setAllProg(null);
        }
    };

    const addBoards = async () => {
        setBoardProg({ d: 0, t: missingBoards });
        try {
            await onAddBoards((d, t) => setBoardProg({ d, t }));
        } finally {
            setBoardProg(null);
        }
    };

    // Lesson ends (or is paused) while recording: finish the file.
    useEffect(() => {
        if (recording && !playing && recRef.current && recRef.current.state === 'recording') {
            const t = window.setTimeout(() => {
                if (recRef.current && recRef.current.state === 'recording') recRef.current.stop();
            }, 1200);
            return () => window.clearTimeout(t);
        }
    }, [recording, playing]);

    const downloadVideo = async () => {
        setRecMsg('');
        try {
            const md = navigator.mediaDevices as MediaDevices & { getDisplayMedia: (c: unknown) => Promise<MediaStream> };
            const stream = await md.getDisplayMedia({
                video: { frameRate: 30 },
                audio: true,
                preferCurrentTab: true,
                selfBrowserSurface: 'include',
                systemAudio: 'include',
            });
            const vt = stream.getVideoTracks()[0];
            try {
                const CT = (window as unknown as { CropTarget?: { fromElement: (el: Element) => Promise<unknown> } }).CropTarget;
                if (CT && stageRef.current && 'cropTo' in vt) {
                    stageRef.current.scrollIntoView({ block: 'center' });
                    await (vt as unknown as { cropTo: (t: unknown) => Promise<void> }).cropTo(await CT.fromElement(stageRef.current));
                }
            } catch {
                // cropping not supported: the whole tab is recorded instead
            }
            const hasAudio = stream.getAudioTracks().length > 0;
            const types = ['video/mp4;codecs=avc1,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
            const mime = types.find((t) => MediaRecorder.isTypeSupported(t)) || '';
            const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 3_000_000 } : undefined);
            const chunks: Blob[] = [];
            rec.ondataavailable = (e) => {
                if (e.data.size) chunks.push(e.data);
            };
            rec.onstop = () => {
                stream.getTracks().forEach((t) => t.stop());
                setRecording(false);
                setPlaying(false);
                recRef.current = null;
                const type = rec.mimeType || 'video/webm';
                const blob = new Blob(chunks, { type });
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = (lesson.title || 'lesson').replace(/[^\w\- ]+/g, '').trim().slice(0, 60) + (type.includes('mp4') ? '.mp4' : '.webm');
                document.body.appendChild(a);
                a.click();
                a.remove();
                window.setTimeout(() => URL.revokeObjectURL(a.href), 60000);
                setRecMsg('Your video was saved to your Downloads folder.');
            };
            vt.addEventListener('ended', () => {
                if (rec.state === 'recording') rec.stop();
            });
            if (!hasAudio && !silent) setRecMsg('Sound was not shared, so the video will have no narration. Next time tick "Also share tab audio".');
            recRef.current = rec;
            setSilent(false);
            setSi(0);
            setSent(0);
            setTab('slide');
            rec.start(1000);
            setRecording(true);
            window.setTimeout(() => setPlaying(true), 800);
        } catch {
            setRecMsg('Recording was cancelled or is not allowed in this browser. Use Chrome or Edge on a computer.');
        }
    };

    return (
        <div>
            <div className="grid lg:grid-cols-[1fr_280px] gap-6">
                <div>
                    <div className="flex items-center gap-1 mb-2" role="tablist" aria-label="Stage view">
                        {([['slide', 'Slide'], ['board', 'Whiteboard']] as const).map(([k, label]) => (
                            <button
                                key={k}
                                role="tab"
                                aria-selected={tab === k}
                                onClick={() => setTab(k)}
                                className={'px-3 py-1 text-sm font-semibold rounded border ' + (tab === k ? 'bg-spruce text-white border-spruce' : 'bg-card border-line hover:bg-spruce-light')}
                            >
                                {label}
                                {k === 'board' && stepTotal > 0 && <span className="ml-1.5 text-xs opacity-80">{stepTotal} steps</span>}
                            </button>
                        ))}
                    </div>
                    <div ref={stageRef} className="aspect-video bg-[#E4DFD2] border border-line rounded-md overflow-hidden p-2 md:p-4">
                        <div key={'s' + scene.index} className={'scene-in w-full h-full items-center justify-center ' + (tab === 'slide' ? 'flex' : 'hidden')}>
                            <SlideStage lessonId={lesson.id} scene={scene} />
                        </div>
                        <div key={'b' + scene.index} className={'w-full h-full ' + (tab === 'board' ? 'block' : 'hidden')}>
                            <Whiteboard scene={scene} shown={shown} />
                        </div>
                    </div>

                    <div className="mt-3 h-1.5 bg-line rounded overflow-hidden" aria-hidden>
                        <div className="h-full bg-spruce transition-all" style={{ width: overall + '%' }} />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 mt-3">
                        <button className="btn btn-quiet" aria-label="Previous slide" onClick={() => jump(si - 1)} disabled={si === 0}>
                            <SkipBack size={16} />
                        </button>
                        <button className="btn btn-primary min-w-[110px]" onClick={() => setPlaying(!playing)}>
                            {playing ? <Pause size={16} /> : <Play size={16} />} {playing ? 'Pause' : 'Play'}
                        </button>
                        <button className="btn btn-quiet" aria-label="Next slide" onClick={() => jump(si + 1)} disabled={si === scenes.length - 1}>
                            <SkipForward size={16} />
                        </button>
                        <span className="text-sm text-muted ml-1">Slide {si + 1} of {scenes.length}</span>
                        <span className="flex-1" />
                        <select className="field !w-auto" aria-label="Speed" value={rate} onChange={(e) => setRate(Number(e.target.value))}>
                            {[0.8, 1, 1.2, 1.5].map((r) => (
                                <option key={r} value={r}>{r}x</option>
                            ))}
                        </select>
                        {voices.length > 0 && (
                            <select
                                className="field !w-auto max-w-[220px]"
                                aria-label="Voice"
                                value={voiceURI}
                                onChange={(e) => {
                                    setVoiceURI(e.target.value);
                                    try {
                                        localStorage.setItem('studyhall-voice', e.target.value);
                                    } catch {
                                        // storage unavailable; the choice just will not be remembered
                                    }
                                }}
                            >
                                <option value="">Default voice</option>
                                {voices.map((v) => (
                                    <option key={v.voiceURI} value={v.voiceURI}>
                                        {v.name}{REGION_NAMES[regionOf(v)] ? ' (' + REGION_NAMES[regionOf(v)] + ')' : ''}
                                    </option>
                                ))}
                            </select>
                        )}
                        {canRecord && (
                            <button className="btn btn-primary" onClick={() => (recording ? recRef.current?.stop() : downloadVideo())}>
                                <Download size={16} /> {recording ? 'Stop and save' : 'Download video'}
                            </button>
                        )}
                        {synth && (
                            <button className="btn btn-quiet" aria-label={silent ? 'Turn narration on' : 'Mute narration'} onClick={() => setSilent(!silent)}>
                                {silent ? <VolumeX size={16} /> : <Volume2 size={16} />}
                            </button>
                        )}
                    </div>
                    {voiceNote && <p className="text-xs text-muted mt-2">{voiceNote}</p>}
                    {canRecord && !recording && !recMsg && (
                        <p className="text-xs text-muted mt-1">Download video: when your browser asks, choose <b>This Tab</b> and tick <b>Also share tab audio</b>. The whole lesson then plays and is saved as a video file.</p>
                    )}
                    {recording && <p className="text-xs font-semibold mt-1">Recording the lesson. Keep this tab open until it finishes.</p>}
                    {recMsg && <p className="text-xs mt-1">{recMsg}</p>}
                    {!synth && <p className="text-xs text-muted mt-2">This browser cannot speak aloud, so captions advance on a timer.</p>}

                    {missingScenes > 0 && (
                        <div className="card p-3 mt-3 flex flex-wrap items-center gap-3">
                            <p className="text-sm flex-1 min-w-[200px]">
                                {missingScenes} slide{missingScenes === 1 ? ' was' : 's were'} not written. Press the button to write all of them in one go, then add their whiteboards.
                            </p>
                            <button className="btn btn-primary" onClick={regenerateAll} disabled={!!allProg}>
                                {allProg ? (
                                    <>
                                        <Loader2 size={15} className="animate-spin" /> Writing {allProg.d}/{allProg.t}
                                    </>
                                ) : (
                                    'Regenerate all missing slides'
                                )}
                            </button>
                        </div>
                    )}

                    {missingBoards > 0 && (
                        <div className="card p-3 mt-3 flex flex-wrap items-center gap-3">
                            <p className="text-sm flex-1 min-w-[200px]">
                                {missingBoards} slide{missingBoards === 1 ? ' has' : 's have'} no whiteboard walkthrough yet. They are being added in the background; you can also press the button to retry.
                            </p>
                            <button className="btn btn-primary" onClick={addBoards} disabled={!!boardProg}>
                                {boardProg ? (
                                    <>
                                        <Loader2 size={15} className="animate-spin" /> Adding {boardProg.d}/{boardProg.t}
                                    </>
                                ) : (
                                    'Add whiteboard'
                                )}
                            </button>
                        </div>
                    )}

                    {scene.status !== 'done' ? (
                        <div className="card p-4 mt-4">
                            <p className="text-sm">The explanation for this slide could not be written{scene.error ? ': ' + scene.error : '.'}</p>
                            <button className="btn btn-primary mt-3" onClick={regenerate} disabled={busy}>
                                {busy ? <Loader2 size={15} className="animate-spin" /> : 'Regenerate this slide'}
                            </button>
                        </div>
                    ) : (
                        <>
                            <div className="mt-4 min-h-[3.5rem] px-4 py-3 bg-ink text-paper rounded-md text-base md:text-lg leading-snug" aria-live="polite">
                                {cur ? cur.text : ''}
                            </div>
                            <div className="mt-4">
                                <h3 className="text-lg font-semibold">{scene.title}</h3>
                                <ul className="mt-2 space-y-1.5">
                                    {kp.slice(0, visible).map((k, i) => (
                                        <li key={i} className="scene-in text-sm border-l-2 border-clay pl-3">{k}</li>
                                    ))}
                                </ul>
                            </div>
                            <details className="mt-4">
                                <summary className="cursor-pointer text-sm font-semibold text-spruce-dark">Read the full transcript</summary>
                                <p className="text-sm mt-2 leading-relaxed">
                                    {beats.map((b, i) => (
                                        <span key={i} className={playing && i === sent ? 'bg-clay-light' : ''}>{b.text} </span>
                                    ))}
                                </p>
                            </details>
                        </>
                    )}
                </div>

                <aside aria-label="Slides in this lesson">
                    <h3 className="text-sm font-semibold uppercase tracking-wide text-muted mb-2">Slides</h3>
                    <ol className="max-h-[60vh] overflow-y-auto border border-line rounded-md bg-card divide-y divide-line">
                        {scenes.map((s, i) => (
                            <li key={s.index}>
                                <button onClick={() => jump(i)} className={'w-full text-left px-3 py-2 text-sm flex gap-2 ' + (i === si ? 'bg-spruce-light font-semibold' : 'hover:bg-paper')}>
                                    <span className="text-muted w-6 shrink-0">{i + 1}</span>
                                    <span className="flex-1">{s.title}</span>
                                    {s.status !== 'done' && <span className="text-clay text-xs">retry</span>}
                                </button>
                            </li>
                        ))}
                    </ol>
                </aside>
            </div>

            <AskTutor lesson={lesson} si={si} onAsk={() => setPlaying(false)} />
        </div>
    );
}
