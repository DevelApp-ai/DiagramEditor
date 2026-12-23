export type PublishReleaseOptions = {
  token: string;
  repository: string;
  tag: string;
  sha: string;
  notes: string;
  apiUrl?: string;
  fetchImpl?: typeof fetch;
};

export type PublishReleaseResult = {
  action: 'created' | 'existing';
  htmlUrl: string;
};

export function publishRelease(
  options: PublishReleaseOptions
): Promise<PublishReleaseResult>;
