export type CheckRun = {
  id?: number;
  name: string;
  status: string;
  conclusion?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
};

export type RacePair = {
  name: string;
  local: string;
  hosted: string;
};

export type GateResult = {
  state: 'success' | 'failure' | 'pending';
  description: string;
  failed: string[];
  pending: string[];
  green: string[];
};

export const CODEQL_CHECK: string;
export const RACE_PAIRS: readonly RacePair[];

export function capDescription(value: string, maximum?: number): string;
export function classifyChecks(
  checkRuns: CheckRun[],
  options?: {
    pairs?: readonly RacePair[];
    requiredSolo?: string[];
    includeUnknown?: boolean;
  }
): GateResult;
