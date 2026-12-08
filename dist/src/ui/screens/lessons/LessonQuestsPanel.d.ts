import type { LessonCatalogItem } from '@/domain/types-lessons';
interface LessonQuestsPanelProps {
    readonly items: readonly LessonCatalogItem[];
    readonly activeCount: number;
}
/** Left column: scrollable list of lesson quest cards under a header. */
export declare function LessonQuestsPanel({ items, activeCount, }: LessonQuestsPanelProps): import("react").JSX.Element;
export {};
