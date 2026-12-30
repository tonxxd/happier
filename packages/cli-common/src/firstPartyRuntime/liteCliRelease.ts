/**
 * Happier Lite publishes its own Happier CLI. Every update path (the updates page, `happier self
 * update`, the desktop app and machine setup) installs that build, so an update never replaces
 * Lite's CLI with the official one.
 *
 * Lite numbers a build `<major>.<minor>.<patch><two-digit build>`: `0.2.2807` is build 7 on top of
 * the official `0.2.28`. A prerelease suffix would be refused by the version checks of apps that
 * are already installed.
 */
export const LITE_CLI_RELEASE = {
  githubRepo: 'tonxxd/happier',
  /** One rolling release that always holds the newest build. */
  releaseTag: 'cli-lite',
  minisignPublicKey: `untrusted comment: minisign public key: CC7A5A5D0ACB5AFF
RWT/WssKXVp6zHeJBffaacZWNs9sz9TTckWWa1HSn3HWOTRVouPhgv/j
`,
} as const;

const LITE_CLI_VERSION_RE = /^(\d+\.\d+)\.(\d+)(\d{2})$/;

/** The official version a Lite build is based on, or `null` when `version` is not a Lite build. */
export function readLiteCliBaseVersion(version: string): string | null {
  const match = LITE_CLI_VERSION_RE.exec(version.trim());
  // Official patch numbers stay below 1000, so four or more digits always carry a build number.
  return match && match[2].length >= 2 ? `${match[1]}.${match[2]}` : null;
}

/** The official release that carries this CLI's optional components, which Lite does not rebuild. */
export function resolveOfficialCliVersion(version: string): string {
  return readLiteCliBaseVersion(version) ?? version;
}
