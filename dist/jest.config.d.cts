export let preset: string;
export let testEnvironment: string;
export let testMatch: string[];
export let moduleDirectories: string[];
export let moduleNameMapper: {
    '^@/(.*)$': string;
};
export let setupFiles: string[];
export let testPathIgnorePatterns: string[];
