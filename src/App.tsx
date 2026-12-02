import { useState } from 'react';
import { ClipboardCheck, Library as LibraryIcon, Search, TrendingUp, Upload } from 'lucide-react';
import type { View } from './types';
import Library from './components/Library';
import UploadPage from './components/UploadPage';
import LessonPage from './components/LessonPage';
import TestsPage from './components/TestsPage';
import ResearchPage from './components/ResearchPage';
import ProgressPage from './components/ProgressPage';

const NAV = [
    { name: 'library', label: 'Library', icon: LibraryIcon },
    { name: 'upload', label: 'New lesson', icon: Upload },
    { name: 'research', label: 'Research', icon: Search },
    { name: 'tests', label: 'Quizzes & tests', icon: ClipboardCheck },
    { name: 'progress', label: 'Progress', icon: TrendingUp },
] as const;

function App() {
    const [view, setView] = useState<View>({ name: 'library' });
    const go = (v: View) => {
        setView(v);
        window.scrollTo(0, 0);
    };
    const active = view.name === 'lesson' ? 'library' : view.name;

    return (
        <div className="min-h-screen md:flex">
            <aside className="md:w-60 md:shrink-0 md:min-h-screen border-b md:border-b-0 md:border-r border-line bg-card px-4 py-4 md:py-8">
                <div className="mb-4 md:mb-10">
                    <div className="font-serif text-2xl font-semibold text-spruce-dark">Studyhall</div>
                    <div className="text-xs text-muted mt-1">Learn from your own slides</div>
                </div>
                <nav className="flex md:flex-col gap-1 overflow-x-auto">
                    {NAV.map((n) => (
                        <button
                            key={n.name}
                            onClick={() => go({ name: n.name } as View)}
                            aria-current={active === n.name ? 'page' : undefined}
                            className={'flex items-center gap-3 px-3 py-2 rounded text-sm whitespace-nowrap text-left ' + (active === n.name ? 'bg-spruce-light text-spruce-dark font-semibold' : 'text-ink hover:bg-paper')}
                        >
                            <n.icon size={17} />
                            {n.label}
                        </button>
                    ))}
                </nav>
            </aside>
            <main className="flex-1 min-w-0 px-5 md:px-10 py-8">
                {view.name === 'library' && <Library go={go} />}
                {view.name === 'upload' && <UploadPage go={go} />}
                {view.name === 'lesson' && <LessonPage key={view.id} id={view.id} go={go} />}
                {view.name === 'research' && <ResearchPage key={view.seed ? view.seed.query : 'r'} seed={view.seed} go={go} />}
                {view.name === 'tests' && <TestsPage key={view.lessonId || 't'} initialLessonId={view.lessonId} go={go} />}
                {view.name === 'progress' && <ProgressPage go={go} />}
            </main>
        </div>
    );
}

export default App;
