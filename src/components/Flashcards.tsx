import { useMemo, useState } from 'react';
import type { Lesson } from '../types';

interface Card {
    front: string;
    back: string;
    from: number;
}

function shuffle<T>(a: T[]): T[] {
    const out = a.slice();
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}

export default function Flashcards({ lesson }: { lesson: Lesson }) {
    const all = useMemo<Card[]>(
        () =>
            lesson.scenes
                .filter((s) => s.status === 'done')
                .flatMap((s) => {
                    const cards: Card[] = s.terms.map((t) => ({ front: 'What does "' + t.term + '" mean?', back: t.definition, from: s.index }));
                    if (s.keyPoints.length) cards.push({ front: 'Explain in your own words: ' + s.title, back: s.keyPoints.join('\n'), from: s.index });
                    return cards;
                }),
        [lesson]
    );
    const [queue, setQueue] = useState<Card[]>(() => shuffle(all));
    const [flipped, setFlipped] = useState(false);
    const [known, setKnown] = useState(0);

    if (all.length === 0) return <p className="text-muted">Flashcards appear once slides have been explained.</p>;

    const restart = () => {
        setQueue(shuffle(all));
        setKnown(0);
        setFlipped(false);
    };
    const answer = (gotIt: boolean) => {
        const [first, ...rest] = queue;
        setQueue(gotIt ? rest : rest.concat(first));
        if (gotIt) setKnown((k) => k + 1);
        setFlipped(false);
    };

    if (queue.length === 0) {
        return (
            <div className="card p-8 max-w-xl">
                <h2 className="text-xl font-semibold">Round complete</h2>
                <p className="text-muted mt-2">You worked through all {all.length} cards.</p>
                <button className="btn btn-primary mt-4" onClick={restart}>Start another round</button>
            </div>
        );
    }
    const card = queue[0];
    return (
        <div className="max-w-xl">
            <div className="text-sm text-muted mb-2">{known} of {all.length} known - {queue.length} left in this round</div>
            <button
                onClick={() => setFlipped(!flipped)}
                aria-label={flipped ? 'Show the question' : 'Show the answer'}
                className="card w-full min-h-[240px] p-8 text-left flex flex-col justify-center hover:bg-white"
            >
                <span className="text-xs uppercase tracking-wide text-muted mb-3">{flipped ? 'Answer' : 'Question'} - slide {card.from + 1}</span>
                <span className={'whitespace-pre-line ' + (flipped ? 'text-base leading-relaxed' : 'font-serif text-2xl')}>{flipped ? card.back : card.front}</span>
                {!flipped && <span className="text-xs text-muted mt-6">Try to answer first, then click to reveal.</span>}
            </button>
            {flipped && (
                <div className="flex gap-3 mt-4">
                    <button className="btn btn-quiet flex-1" onClick={() => answer(false)}>Review again</button>
                    <button className="btn btn-primary flex-1" onClick={() => answer(true)}>I knew it</button>
                </div>
            )}
        </div>
    );
}
