import type { ProgressTone } from '@/domain/types';
interface ProgressBarProps {
    readonly value: number;
    readonly tone?: ProgressTone;
    readonly gradient?: boolean;
    readonly heightClass?: string;
    readonly trackClass?: string;
}
export declare function ProgressBar({ value, tone, gradient, heightClass, trackClass, }: ProgressBarProps): import("react").JSX.Element;
export {};
