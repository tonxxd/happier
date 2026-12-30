import {
    DEFAULT_MODEL_ROUTE_REPLY_TIMEOUT_MS,
    ModelRouteProviderV1Schema,
    type ModelRouteProviderV1,
} from '@happier-dev/protocol';

import { randomUUID } from '@/platform/randomUUID';

/** A provider while it is being edited: fields may still be empty and the wait is what was typed. */
export type ModelRouteProviderDraft = Readonly<Omit<ModelRouteProviderV1, 'replyTimeoutMs'> & { waitSeconds: string }>;

export function createModelRouteProviderDraft(): ModelRouteProviderDraft {
    return {
        id: randomUUID(),
        name: '',
        baseUrl: '',
        model: '',
        apiKey: { t: 'savedSecret', secretId: '' },
        waitSeconds: String(DEFAULT_MODEL_ROUTE_REPLY_TIMEOUT_MS / 1000),
        enabled: true,
    };
}

export function toModelRouteProviderDraft({ replyTimeoutMs, ...provider }: ModelRouteProviderV1): ModelRouteProviderDraft {
    return { ...provider, waitSeconds: String(replyTimeoutMs / 1000) };
}

/** `null` while a field is missing or not usable. */
export function parseModelRouteProviderDraft({ waitSeconds, ...draft }: ModelRouteProviderDraft): ModelRouteProviderV1 | null {
    const parsed = ModelRouteProviderV1Schema.safeParse({
        ...draft,
        replyTimeoutMs: Math.round(Number(waitSeconds.trim().replace(',', '.')) * 1000),
    });
    return parsed.success ? parsed.data : null;
}
