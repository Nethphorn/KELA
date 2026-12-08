"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const globals_1 = require("@jest/globals");
const lessons_1 = require("../src/domain/content/lessons");
(0, globals_1.describe)('getLessonQuiz', () => {
    (0, globals_1.it)('parses the lesson 2 fraction quiz from data', () => {
        const lesson = (0, lessons_1.getLessonQuiz)(2);
        (0, globals_1.expect)(lesson?.lessonId).toBe(2);
        (0, globals_1.expect)(lesson?.questions.length).toBeGreaterThan(0);
    });
    (0, globals_1.it)('parses the lesson 3 addition quiz from data', () => {
        const lesson = (0, lessons_1.getLessonQuiz)(3);
        (0, globals_1.expect)(lesson?.lessonId).toBe(3);
        (0, globals_1.expect)(lesson?.questions).toHaveLength(5);
    });
    (0, globals_1.it)('keeps every answer among its choices', () => {
        const lesson = (0, lessons_1.getLessonQuiz)(3);
        for (const question of lesson?.questions ?? []) {
            (0, globals_1.expect)(question.choices).toContain(question.answer);
        }
    });
    (0, globals_1.it)('returns undefined for an unregistered lesson', () => {
        (0, globals_1.expect)((0, lessons_1.getLessonQuiz)(99)).toBeUndefined();
    });
});
