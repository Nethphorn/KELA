import type { QuizQuestion, QuizResult } from './types-quiz';
export interface QuizSession {
    readonly questions: readonly QuizQuestion[];
    readonly index: number;
    readonly correct: number;
}
export declare function createSession(questions: readonly QuizQuestion[], count: number, random?: () => number): QuizSession;
export declare function currentQuestion(session: QuizSession): QuizQuestion | undefined;
export declare function isCorrect(question: QuizQuestion, choice: string): boolean;
export declare function advance(session: QuizSession, wasCorrect: boolean): QuizSession;
export declare function isFinished(session: QuizSession): boolean;
export declare function toResult(session: QuizSession): QuizResult;
