import type { Scene } from '../types';
import { useSlideImage } from '../lib/hooks';

export default function SlideStage({ lessonId, scene }: { lessonId: string; scene: Scene }) {
    const url = useSlideImage(lessonId, scene.index, scene.imageKind !== 'none');
    if (scene.imageKind === 'page' && url) {
        return <img src={url} alt={'Slide ' + (scene.index + 1) + ': ' + scene.title} className="max-h-full max-w-full object-contain bg-white shadow-sm" />;
    }
    const lines = scene.sourceText.split('\n').filter((l) => l.trim()).slice(0, 14);
    return (
        <div className="w-full h-full bg-white p-6 md:p-10 overflow-hidden flex gap-6">
            <div className="flex-1 min-w-0">
                <div className="text-xs uppercase tracking-wide text-muted">Slide {scene.index + 1}</div>
                <h3 className="text-xl md:text-2xl font-semibold mt-1 text-spruce-dark">{scene.title}</h3>
                <ul className="mt-4 space-y-1.5 text-sm md:text-base">
                    {lines.map((l, i) => (
                        <li key={i} className="border-l-2 border-line pl-3">{l}</li>
                    ))}
                </ul>
            </div>
            {url && scene.imageKind === 'figure' && <img src={url} alt="Figure from the slide" className="max-h-full max-w-[40%] object-contain self-center" />}
        </div>
    );
}
