"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.useTextToSpeech = useTextToSpeech;
const speech_1 = require("@/domain/speech");
const TEXT_TO_SPEECH = (0, speech_1.createUnimplementedTextToSpeech)();
function useTextToSpeech() {
    return (text) => {
        void TEXT_TO_SPEECH.speak(text, 'km').catch(() => undefined);
    };
}
