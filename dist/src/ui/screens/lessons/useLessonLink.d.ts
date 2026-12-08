import type { KeyboardEvent } from 'react';
export interface LessonLinkProps {
    onClick?: () => void;
    role?: 'button';
    tabIndex?: number;
    onKeyDown?: (event: KeyboardEvent) => void;
}
/**
 * Interaction props that turn a quest card into a keyboard-accessible link to
 * its playable lesson quiz. Returns empty props when the card has no lesson.
 */
export declare function useLessonLink(lessonId: number | undefined): {
    hasLesson: boolean;
    linkProps: LessonLinkProps;
};
