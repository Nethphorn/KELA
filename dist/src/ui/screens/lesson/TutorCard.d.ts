interface TutorCardProps {
    readonly speechKm: string;
    readonly speechEn: string;
    readonly onHint: () => void;
    readonly onReadAloud?: () => void;
}
export declare function TutorCard({ speechKm, speechEn, onHint, onReadAloud, }: TutorCardProps): import("react").JSX.Element;
export {};
