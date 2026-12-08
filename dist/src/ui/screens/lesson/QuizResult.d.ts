interface QuizResultProps {
    readonly total: number;
    readonly correct: number;
    readonly onReplay: () => void;
}
export declare function QuizResult({ total, correct, onReplay }: QuizResultProps): import("react").JSX.Element;
export {};
