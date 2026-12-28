/**
 * Normalize a Claude model name for display inside an already Claude-scoped picker.
 *
 * Anthropic's model surfaces may return names such as `Claude Sonnet 5`; the surrounding UI
 * already identifies the provider as Claude, so repeating that prefix makes dynamic rows diverge
 * from curated rows such as `Sonnet 5`. Non-Claude gateway model names remain unchanged.
 */
export function normalizeClaudeModelDisplayName(nameRaw: unknown, fallback: string): string {
  const name = typeof nameRaw === 'string' ? nameRaw.trim() : '';
  const prefixed = /^claude\s+(.+)$/iu.exec(name);
  return prefixed?.[1]?.trim() || name || fallback.trim();
}

/**
 * Name a Claude model from its id alone: `claude-opus-5-6` is `Opus 5.6`.
 *
 * Covers the `claude-<family>-<major>[-<minor>][-<date>]` ids only. Anything else, such as a gateway
 * alias or an extended-context variant, returns null so the caller keeps showing the exact id.
 */
export function formatClaudeModelIdDisplayName(modelId: string): string | null {
  const match = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?:-\d{8})?$/u.exec(modelId);
  if (!match) return null;
  const [, family, major, minor] = match;
  return `${family.charAt(0).toUpperCase()}${family.slice(1)} ${major}${minor ? `.${minor}` : ''}`;
}
