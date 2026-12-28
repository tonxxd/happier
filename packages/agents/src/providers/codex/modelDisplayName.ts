/** Reads a Codex model name out of its id: `gpt-6.3-astra` becomes `GPT 6.3 Astra`. */
export function normalizeCodexModelDisplayName(value: string): string {
  const normalizedSeparators = value.replace(/[_-]+/g, ' ').trim();
  if (!normalizedSeparators) return value;

  return normalizedSeparators
    .split(/\s+/)
    .map((token) => {
      if (/^gpt$/i.test(token)) return 'GPT';
      if (/^[a-z]+$/.test(token)) {
        return token.charAt(0).toUpperCase() + token.slice(1);
      }
      return token;
    })
    .join(' ');
}
