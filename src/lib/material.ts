import type { Lesson } from '../types';

export function buildMaterial(lesson: Lesson, from: number, to: number, maxChars: number): string {
    const sel = lesson.scenes.filter((s) => s.index >= from && s.index <= to && s.status === 'done');
    if (!sel.length) return '';
    const per = Math.max(300, Math.floor(maxChars / sel.length));
    const body = sel
        .map((s) => {
            const head = 'Slide ' + (s.index + 1) + ': ' + s.title + '\nKey points: ' + s.keyPoints.join('; ') + '\n';
            return head + 'Explanation: ' + s.narration.slice(0, Math.max(0, per - head.length));
        })
        .join('\n\n');
    return 'Deck: ' + lesson.title + '\n\n' + body;
}
