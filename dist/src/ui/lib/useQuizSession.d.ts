import type { LessonQuiz, QuizQuestion } from '@/domain/types-quiz';
export interface QuizController {
    readonly question: QuizQuestion | undefined;
    readonly selected: string | null;
    readonly finished: boolean;
    readonly total: number;
    readonly correct: number;
    readonly progress: number;
    readonly isLast: boolean;
    readonly select: (choice: string) => void;
    readonly next: () => void;
    readonly restart: () => void;
}
export declare function useQuizSession(lesson: LessonQuiz): QuizController;
