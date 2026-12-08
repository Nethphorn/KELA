export interface TextToSpeech {
    speak(text: string, language: string): Promise<void>;
}
export interface SpeechToText {
    transcribe(language: string): Promise<string>;
}
export declare function createUnimplementedTextToSpeech(): TextToSpeech;
export declare function createUnimplementedSpeechToText(): SpeechToText;
