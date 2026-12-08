import type { ReactNode } from 'react';
export type ButtonTone = 'primary' | 'secondary' | 'tertiary' | 'success';
interface ChunkyButtonProps {
    readonly children: ReactNode;
    readonly onClick?: () => void;
    readonly tone?: ButtonTone;
    readonly icon?: string;
    readonly iconFilled?: boolean;
    readonly className?: string;
    readonly type?: 'button' | 'submit';
    readonly ariaLabel?: string;
}
export declare function ChunkyButton({ children, onClick, tone, icon, iconFilled, className, type, ariaLabel, }: ChunkyButtonProps): import("react").JSX.Element;
export {};
