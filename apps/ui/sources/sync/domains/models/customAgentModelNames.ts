import { createPersistentProbedResourceCache } from '@/sync/runtime/probedResources/createPersistentProbedResourceCache';

/**
 * What custom agents call their models, by model id.
 *
 * Model lists are cached per computer, folder and profile, so a new combination has no list until
 * the computer answers. The name rarely differs between them, which makes the last one seen a
 * better placeholder than the id.
 */
const NAMES_KEY = 'names';
const MAX_NAMES = 200;

type ModelNames = Readonly<Record<string, string>>;

function normalizeNames(raw: unknown): ModelNames | null {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    return Object.fromEntries(Object.entries(raw).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
}

const cache = createPersistentProbedResourceCache<ModelNames>({
    cacheId: 'custom-agent-model-names',
    persistKey: 'custom-agent-model-names-v1',
    persistVersion: 1,
    persistMaxEntries: 1,
    persistMaxAgeMs: 365 * 24 * 60 * 60_000,
    staleTimeMs: Number.MAX_SAFE_INTEGER,
    errorCooldownMs: 0,
    normalizePersistedValue: normalizeNames,
});

export function resetCustomAgentModelNamesForTests(): void {
    cache.resetForTests();
}

export function rememberCustomAgentModelNames(models: ReadonlyArray<Readonly<{ id: string; name: string }>>): void {
    const known = cache.getSnapshot(NAMES_KEY).data ?? {};
    const learned = models.filter(({ id, name }) => name.trim() && name !== id && known[id] !== name);
    if (learned.length === 0) return;
    const learnedIds = new Set(learned.map(({ id }) => id));
    cache.writeSuccess(NAMES_KEY, Object.fromEntries([
        ...Object.entries(known).filter(([id]) => !learnedIds.has(id)),
        ...learned.map(({ id, name }) => [id, name] as const),
    ].slice(-MAX_NAMES)));
}

const WORD_SPELLINGS: Readonly<Record<string, string>> = { deepseek: 'DeepSeek', gpt: 'GPT', glm: 'GLM', openai: 'OpenAI' };

/** The model part of an id some agents write as `["provider","model"]`, spelled as a name. */
function readProviderModelPairName(modelId: string): string | null {
    if (!modelId.startsWith('[')) return null;
    let parsed: unknown;
    try {
        parsed = JSON.parse(modelId);
    } catch {
        return null;
    }
    const model = Array.isArray(parsed) ? parsed.at(-1) : null;
    if (typeof model !== 'string') return null;
    const words = model.slice(model.lastIndexOf('/') + 1).split(/[-_\s]+/).filter(Boolean);
    return words.map((word) => WORD_SPELLINGS[word.toLowerCase()] ?? word[0]!.toUpperCase() + word.slice(1)).join(' ') || null;
}

export function describeCustomAgentModelId(modelId: string): string | null {
    return cache.getSnapshot(NAMES_KEY).data?.[modelId] ?? readProviderModelPairName(modelId);
}
