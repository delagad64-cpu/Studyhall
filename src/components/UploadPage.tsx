import { useRef, useState } from 'react';
import { Check, FileText, Loader2, Upload, X } from 'lucide-react';
import type { Nav } from '../types';
import { buildLesson } from '../lib/build';
import { errMsg } from '../lib/api';

const fmtSize = (n: number) => (n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

type Stage = 'idle' | 'reading' | 'understanding' | 'finishing';

export default function UploadPage({ go }: { go: Nav }) {
    const [files, setFiles] = useState<File[]>([]);
    const [stage, setStage] = useState<Stage>('idle');
    const [read, setRead] = useState<[number, number]>([0, 0]);
    const [scenes, setScenes] = useState<[number, number]>([0, 0]);
    const [error, setError] = useState('');
    const [drag, setDrag] = useState(false);
    const cancelled = useRef(false);
    const input = useRef<HTMLInputElement>(null);
    const busy = stage !== 'idle';

    const addFiles = (list: FileList | null) => {
        if (!list) return;
        setError('');
        setFiles((prev) => prev.concat(Array.from(list)));
    };

    const start = async () => {
        setError('');
        cancelled.current = false;
        setStage('reading');
        try {
            const { lesson } = await buildLesson(files, {
                onStage: (s) => setStage(s),
                onReadProgress: (d, t) => setRead([d, t]),
                onSceneProgress: (d, t) => setScenes([d, t]),
                isCancelled: () => cancelled.current,
            });
            go({ name: 'lesson', id: lesson.id });
        } catch (e) {
            setStage('idle');
            if (!(e instanceof Error && e.message === 'cancelled')) setError(errMsg(e));
        }
    };

    const steps: { key: Stage; label: string; detail: string }[] = [
        { key: 'reading', label: 'Reading your file', detail: read[1] ? read[0] + ' of ' + read[1] + ' slides read' : '' },
        { key: 'understanding', label: 'Explaining every slide', detail: scenes[1] ? scenes[0] + ' of ' + scenes[1] + ' explained' : '' },
        { key: 'finishing', label: 'Writing the lesson overview', detail: '' },
    ];
    const order: Stage[] = ['reading', 'understanding', 'finishing'];

    return (
        <div className="max-w-2xl">
            <h1 className="text-3xl font-semibold">New lesson</h1>
            <p className="text-muted mt-2">Upload your slides. Any size works: widescreen, 4:3, portrait or square, from a handful of slides up to 200.</p>

            {!busy && (
                <>
                    <label
                        onDragOver={(e) => {
                            e.preventDefault();
                            setDrag(true);
                        }}
                        onDragLeave={() => setDrag(false)}
                        onDrop={(e) => {
                            e.preventDefault();
                            setDrag(false);
                            addFiles(e.dataTransfer.files);
                        }}
                        className={'mt-6 block border-2 border-dashed rounded-md px-6 py-10 text-center cursor-pointer ' + (drag ? 'border-spruce bg-spruce-light' : 'border-line bg-card hover:bg-spruce-light/50')}
                    >
                        <Upload className="mx-auto text-spruce" size={28} />
                        <div className="mt-3 font-semibold">Drop slides here, or choose files</div>
                        <div className="text-sm text-muted mt-1">PDF, PowerPoint (.pptx), images (PNG, JPG, WebP) or plain text notes. Up to 200 MB.</div>
                        <input
                            ref={input}
                            type="file"
                            multiple
                            className="sr-only"
                            aria-label="Choose slide files"
                            accept=".pdf,.pptx,.ppt,.png,.jpg,.jpeg,.webp,.gif,.bmp,.txt,.md,application/pdf,image/*"
                            onChange={(e) => {
                                addFiles(e.target.files);
                                e.target.value = '';
                            }}
                        />
                    </label>
                    <p className="text-xs text-muted mt-2">Using Keynote or Google Slides? Export to PDF first. Several images are treated as one slide each, in file-name order.</p>

                    {files.length > 0 && (
                        <ul className="mt-4 space-y-2">
                            {files.map((f, i) => (
                                <li key={f.name + i} className="card flex items-center gap-3 px-3 py-2 text-sm">
                                    <FileText size={16} className="text-spruce" />
                                    <span className="flex-1 truncate">{f.name}</span>
                                    <span className="text-muted">{fmtSize(f.size)}</span>
                                    <button aria-label={'Remove ' + f.name} onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                                        <X size={15} />
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                    {error && <p role="alert" className="mt-4 text-sm text-bad">{error}</p>}
                    <button className="btn btn-primary mt-6" disabled={files.length === 0} onClick={start}>
                        Build my lesson
                    </button>
                </>
            )}

            {busy && (
                <div className="card mt-6 p-6">
                    <ul className="space-y-4">
                        {steps.map((s) => {
                            const state = order.indexOf(s.key) < order.indexOf(stage as Stage) ? 'done' : s.key === stage ? 'active' : 'todo';
                            return (
                                <li key={s.key} className="flex items-start gap-3">
                                    <span className="mt-0.5">
                                        {state === 'done' ? <Check size={18} className="text-ok" /> : state === 'active' ? <Loader2 size={18} className="animate-spin text-spruce" /> : <span className="block w-[18px] h-[18px] rounded-full border border-line" />}
                                    </span>
                                    <div>
                                        <div className={state === 'todo' ? 'text-muted' : 'font-semibold'}>{s.label}</div>
                                        {state === 'active' && s.detail && <div className="text-sm text-muted">{s.detail}</div>}
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                    <p className="text-xs text-muted mt-5">Large decks take a few minutes. Keep this tab open until it finishes.</p>
                    <button
                        className="btn btn-quiet mt-4"
                        onClick={() => {
                            cancelled.current = true;
                        }}
                    >
                        Cancel
                    </button>
                </div>
            )}
        </div>
    );
}
