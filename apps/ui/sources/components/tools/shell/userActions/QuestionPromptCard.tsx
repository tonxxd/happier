import * as React from 'react';

import type { Metadata } from '@/sync/domains/state/storageTypes';
import type { PendingPermissionRequest } from '@/utils/sessions/sessionUtils';
import { AskUserQuestionView } from '@/components/tools/renderers/workflow/AskUserQuestionView';
import { buildPermissionPromptModel } from '@/components/tools/shell/permissions/presentation/buildPermissionPromptModel';

const NO_MESSAGES: [] = [];

/** A pending question, answered directly above the message box. */
export const QuestionPromptCard = React.memo(function QuestionPromptCard(props: Readonly<{
    request: PendingPermissionRequest;
    sessionId: string;
    metadata: Metadata | null;
    canApprovePermissions: boolean;
    disabledReason?: 'public' | 'readOnly' | 'notGranted' | 'inactive';
    maxHeightPx: number;
}>) {
    const { tool } = React.useMemo(
        () => buildPermissionPromptModel({ request: props.request, metadata: props.metadata, nowMs: Date.now() }),
        [props.metadata, props.request],
    );
    const interaction = React.useMemo(() => ({
        canSendMessages: false,
        canApprovePermissions: props.canApprovePermissions,
        permissionDisabledReason: props.disabledReason,
    }), [props.canApprovePermissions, props.disabledReason]);

    return (
        <AskUserQuestionView
            layout="composer"
            maxHeightPx={props.maxHeightPx}
            tool={tool}
            metadata={props.metadata}
            messages={NO_MESSAGES}
            sessionId={props.sessionId}
            interaction={interaction}
        />
    );
});
