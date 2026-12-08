"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createUnimplementedTextToSpeech = createUnimplementedTextToSpeech;
exports.createUnimplementedSpeechToText = createUnimplementedSpeechToText;
function createUnimplementedTextToSpeech() {
    return {
        speak: (_text, _language) => Promise.reject(new Error('Text-to-speech is not implemented yet')),
    };
}
function createUnimplementedSpeechToText() {
    return {
        transcribe: (_language) => Promise.reject(new Error('Speech-to-text is not implemented yet')),
    };
}
