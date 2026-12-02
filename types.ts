export interface Term {
  term: string;
  definition: string;
}

export interface BoardCurve {
  expr?: string;
  points?: { x: number; y: number }[];
  label?: string;
}

export interface BoardMark {
  x: number;
  y: number;
  label?: string;
}

export interface BoardStep {
  say: string;
  write: string[];
  curve?: BoardCurve;
  mark?: BoardMark;
}

export interface BoardGraph {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  xLabel?: string;
  yLabel?: string;
}

export interface Board {
  graph?: BoardGraph;
  steps: BoardStep[];
}

export interface Scene {
  index: number;
  title: string;
  narration: string;
  keyPoints: string[];
  terms: Term[];
  visual: string;
  sourceText: string;
  imageKind: 'page' | 'figure' | 'none';
  board?: Board;
  status: 'pending' | 'done' | 'error';
  error?: string;
}

export interface Lesson {
  id: string;
  title: string;
  fileName: string;
  createdAt: number;
  overview: string;
  scenes: Scene[];
}

export type QType = 'mcq' | 'tf' | 'short';

export interface Question {
  type: QType;
  question: string;
  options: string[];
  answerIndex: number;
  modelAnswer: string;
  explanation: string;
  topic: string;
}

export interface Attempt {
  id: string;
  lessonId: string | null;
  lessonTitle: string;
  mode: 'practice' | 'test';
  score: number;
  total: number;
  at: number;
  weakTopics: string[];
}

export interface ResearchSection {
  heading: string;
  body: string;
}

export interface ResearchResult {
  summary: string;
  sections: ResearchSection[];
  keyTerms: Term[];
  studyQuestions: string[];
  furtherReading: string[];
  source: string | null;
}

export interface ResearchEntry {
  id: string;
  query: string;
  at: number;
  lessonId: string | null;
  result: ResearchResult;
}

export type View =
  | { name: 'library' }
  | { name: 'upload' }
  | { name: 'lesson'; id: string }
  | { name: 'research'; seed?: { query: string; lessonId?: string } }
  | { name: 'tests'; lessonId?: string }
  | { name: 'progress' };

export type Nav = (v: View) => void;
