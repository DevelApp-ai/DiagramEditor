export type SmokeInstalledServerOptions = {
  command: string;
  args?: string[];
  cwd: string;
  expectedVersion: string;
};

export type SmokeResult = {
  version: string;
  tools: string[];
};

export type SmokePackedReleaseOptions = {
  root?: string;
  assetDir?: string;
};

export function smokeInstalledServer(
  options: SmokeInstalledServerOptions
): Promise<SmokeResult>;

export function smokePackedRelease(
  options?: SmokePackedReleaseOptions
): Promise<{ packed: SmokeResult; sourced: SmokeResult }>;
