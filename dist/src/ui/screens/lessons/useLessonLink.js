"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.useLessonLink = useLessonLink;
const react_router_dom_1 = require("react-router-dom");
/**
 * Interaction props that turn a quest card into a keyboard-accessible link to
 * its playable lesson quiz. Returns empty props when the card has no lesson.
 */
function useLessonLink(lessonId) {
    const navigate = (0, react_router_dom_1.useNavigate)();
    const hasLesson = lessonId !== undefined;
    if (lessonId === undefined) {
        return { hasLesson, linkProps: {} };
    }
    const openLesson = () => {
        void navigate(`/lesson/${String(lessonId)}`);
    };
    return {
        hasLesson,
        linkProps: {
            onClick: openLesson,
            role: 'button',
            tabIndex: 0,
            onKeyDown: (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    openLesson();
                }
            },
        },
    };
}
