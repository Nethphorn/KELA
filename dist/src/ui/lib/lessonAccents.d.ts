import type { LessonAccent } from '@/domain/types-lessons';
export interface LessonAccentStyles {
    bar: string;
    tileBg: string;
    tileText: string;
    unitText: string;
    statusPill: string;
    fractionText: string;
}
/** Tailwind class maps keyed by the lesson accent colour. */
export declare const LESSON_ACCENT: Record<LessonAccent, LessonAccentStyles>;
