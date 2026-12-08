import type { ReactNode } from 'react';
interface AppShellProps {
    readonly section: string;
    readonly children: ReactNode;
}
export declare function AppShell({ section, children }: AppShellProps): import("react").JSX.Element;
export {};
