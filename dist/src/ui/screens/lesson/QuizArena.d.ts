import type { QuizQuestion } from '@/domain/types-quiz';
interface QuizArenaProps {
    readonly question: QuizQuestion;
    readonly selected: string | null;
    readonly onSelect: (choice: string) => void;
    readonly onNext: () => void;
    readonly onHint: () => void;
    readonly onReadAloud: () => void;
    readonly isLast: boolean;
}
export declare function QuizArena({ question, selected, onSelect, onNext, onHint, onReadAloud, isLast, }: QuizArenaProps): import("react").JSX.Element;
export {};
