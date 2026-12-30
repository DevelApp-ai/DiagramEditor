export type ReleaseAssetInput = {
  name: string;
  data: Uint8Array;
  contentType?: string;
};

export type PublishReleaseOptions = {
  token: string;
  repository: string;
  tag: string;
  sha: string;
  notes: string;
  assets?: ReleaseAssetInput[];
  apiUrl?: string;
  uploadUrl?: string;
  fetchImpl?: typeof fetch;
};

export type PublishReleaseAssetResult = {
  name: string;
  action: 'uploaded' | 'existing';
  sha256: string;
};

export type PublishReleaseResult = {
  action: 'created' | 'existing';
  htmlUrl: string;
  assets?: PublishReleaseAssetResult[];
};

export function publishRelease(
  options: PublishReleaseOptions
): Promise<PublishReleaseResult>;
