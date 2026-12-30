export type {
  InstallProviderCliResult,
  ManagedInstallPromotionDeps,
  ProviderCliInstallCommand,
  ProviderCliInstallIntent,
  ProviderCliInstallMode,
  ProviderCliInstallPlan,
  ProviderCliInstallPlanResult,
} from './install.js';
export {
  installProviderCli,
  planProviderCliInstall,
  promoteManagedInstallCandidate,
  resolvePlatformFromNodePlatform,
} from './install.js';
export {
  CLAUDE_SYSTEM_PROMPT_PATCH_SENTENCE,
  patchClaudeNativeBinary,
  patchClaudeNativeBinaryAt,
  restoreClaudeNativeBinary,
  applyClaudeSystemPromptPatch,
  resolveNativeClaudeBinaryCandidates,
} from './claudeBinaryPatch.js';
export type { ClaudeBinaryPatchResult, ClaudeBinaryPatchStatus } from './claudeBinaryPatch.js';
export type { ProviderCliLatestVersionFacts, ProviderCliUpdateFacts } from './update.js';
export { classifyProviderCliInstall, fetchProviderCliLatestVersion } from './update.js';
export type {
  ProviderCliCommandResolution,
  ProviderCliResolutionSource,
} from './resolution.js';
export {
  expandHomeDirPath,
  isProviderCliPathRunnable,
  providerCliPathRequiresJavaScriptRuntime,
  readBackendCliSourcePreference,
  readProviderCliOverride,
  resolveHomeDirFromEnvironment,
  resolveProviderCliCommand,
  resolveProviderCliCommandCandidates,
  resolveProviderCliManagedCommandPath,
} from './resolution.js';
export {
  ensureManagedJavaScriptRuntimeCommand,
  managedJavaScriptRuntimeBinPath,
  managedJavaScriptRuntimeInstallDir,
  readExplicitJavaScriptRuntimeCommand,
  resolveJavaScriptRuntimePathEntries,
  resolveJavaScriptRuntimeCommand,
  resolveExplicitJavaScriptRuntimeCommand,
  resolveExistingManagedJavaScriptRuntimeCommand,
} from './managedJavaScriptRuntime.js';
export { downloadGitHubReleaseAsset } from './downloadGitHubReleaseAsset.js';
export type { ManagedToolBootstrapOptions, ManagedToolBootstrapProgress } from './managedToolBootstrap.js';
export { extractGitHubReleaseAsset } from './extractGitHubReleaseAsset.js';
export {
  buildManagedPnpmEnvironment,
  ensureManagedPnpmCommand,
  managedPnpmBinPath,
  managedPnpmInstallDir,
  readManagedPnpmMinimumReleaseAgeMs,
  resolveExistingPnpmCommand,
} from './managedPnpm.js';
export { resolveHappyHomeDirFromEnvironment } from './resolveHappyHomeDir.js';
