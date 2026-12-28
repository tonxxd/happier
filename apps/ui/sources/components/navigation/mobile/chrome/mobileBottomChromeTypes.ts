import type { SessionMobileSurface } from '@/components/workspaceCockpit/session/sessionCockpitState';

export type MobileBottomChromeModel =
    | Readonly<{ kind: 'hidden' }>
    | Readonly<{
        kind: 'sessionCockpit';
        sessionId: string;
        surface: SessionMobileSurface;
        terminalTabAvailable: boolean;
    }>;
