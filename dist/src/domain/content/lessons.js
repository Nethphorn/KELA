"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getLessonQuiz = getLessonQuiz;
const lesson_1_json_1 = __importDefault(require("../../data/lessons/lesson_1.json"));
const lesson_2_json_1 = __importDefault(require("../../data/lessons/lesson_2.json"));
const lesson_3_json_1 = __importDefault(require("../../data/lessons/lesson_3.json"));
function asRecord(value) {
    if (typeof value === 'object' && value !== null) {
        return value;
    }
    return null;
}
function asString(value) {
    return typeof value === 'string' ? value : null;
}
function requireField(record, key, label) {
    const value = asString(record[key]);
    if (value === null) {
        throw new Error(`${label}: missing ${key}`);
    }
    return value;
}
function parseChoices(value, id) {
    if (!Array.isArray(value)) {
        throw new Error(`lesson question "${id}": choices must be an array`);
    }
    const list = value;
    return list.map((item) => {
        const choice = asString(item);
        if (choice === null) {
            throw new Error(`lesson question "${id}": every choice must be a string`);
        }
        return choice;
    });
}
function parseQuestion(value, index) {
    const record = asRecord(value);
    if (record === null) {
        throw new Error(`lesson question #${String(index)}: must be an object`);
    }
    const id = asString(record.id);
    if (id === null) {
        throw new Error(`lesson question #${String(index)}: missing id`);
    }
    const label = `lesson question "${id}"`;
    const prompt = requireField(record, 'prompt', label);
    const answer = requireField(record, 'answer', label);
    const choices = parseChoices(record.choices, id);
    if (choices.length < 2) {
        throw new Error(`${label}: needs at least 2 choices`);
    }
    if (!choices.includes(answer)) {
        throw new Error(`${label}: answer is not among the choices`);
    }
    return {
        id,
        prompt,
        choices,
        answer,
        image: asString(record.image),
        audioText: asString(record.audioText),
    };
}
function assertUniqueIds(questions) {
    const seen = new Set();
    for (const question of questions) {
        if (seen.has(question.id)) {
            throw new Error(`lesson: duplicate question id "${question.id}"`);
        }
        seen.add(question.id);
    }
}
function parseLesson(value) {
    const record = asRecord(value);
    if (record === null) {
        throw new Error('lesson: must be an object');
    }
    const lessonId = typeof record.lessonId === 'number' ? record.lessonId : null;
    if (lessonId === null) {
        throw new Error('lesson: missing lessonId');
    }
    const title = requireField(record, 'title', 'lesson');
    const subject = requireField(record, 'subject', 'lesson');
    const rawQuestions = record.questions;
    if (!Array.isArray(rawQuestions)) {
        throw new Error('lesson: questions must be an array');
    }
    const questions = rawQuestions.map((item, index) => parseQuestion(item, index));
    assertUniqueIds(questions);
    return { lessonId, title, subject, questions };
}
const LESSONS = [
    parseLesson(lesson_1_json_1.default),
    parseLesson(lesson_2_json_1.default),
    parseLesson(lesson_3_json_1.default),
];
function getLessonQuiz(id) {
    return LESSONS.find((lesson) => lesson.lessonId === id);
}
