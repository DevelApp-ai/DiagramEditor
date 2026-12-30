export type PackedAsset = {
  name: string;
  bytes: number;
  sha256: string;
};

export type PackReleaseOptions = {
  root?: string;
  outDir?: string;
};

export type PackReleaseResult = {
  outDir: string;
  assets: PackedAsset[];
  checksums: string;
};

export function packRelease(options?: PackReleaseOptions): PackReleaseResult;

export function extractTarGz(archive: Uint8Array, destination: string): string[];
