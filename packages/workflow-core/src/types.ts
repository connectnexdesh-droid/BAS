export type ActionType = 'start' | 'openUrl' | 'click' | 'typeText' | 'selectOption' | 'newTab' | 'switchTab' | 'closeTab' | 'wait' | 'screenshot' | 'log';
export type RecordedActionType = Extract<ActionType, 'openUrl' | 'click' | 'typeText' | 'selectOption' | 'newTab' | 'switchTab' | 'closeTab'>;
export interface RecorderTab {
  id: string;
  name: string;
  title: string;
  url: string;
  active: boolean;
}

export type ProxyProtocol = 'http' | 'https' | 'socks5';

export interface ProxyProfileSettings {
  enabled: boolean;
  protocol: ProxyProtocol;
  host: string;
  port: number;
  bypass: string;
  hasCredentials: boolean;
}

export interface ProxySettingsInput {
  enabled: boolean;
  protocol: ProxyProtocol;
  host: string;
  port: number;
  bypass?: string;
  username?: string;
  password?: string;
  clearCredentials?: boolean;
}

export interface ProxyTestResult {
  success: boolean;
  message: string;
  statusCode?: number;
  latencyMs?: number;
}

export type ProxyRotationStrategy = 'sticky' | 'round-robin' | 'failover';
export type ProxyHealthStatus = 'unknown' | 'healthy' | 'failed';

export interface ProxyPoolProxyInput {
  id?: string;
  name: string;
  enabled: boolean;
  protocol: ProxyProtocol;
  host: string;
  port: number;
  bypass?: string;
  username?: string;
  password?: string;
  clearCredentials?: boolean;
}

export interface ProxyPoolInput {
  id?: string;
  name: string;
  proxies: ProxyPoolProxyInput[];
}

export interface ProxyPoolProxySummary {
  id: string;
  name: string;
  enabled: boolean;
  protocol: ProxyProtocol;
  host: string;
  port: number;
  bypass: string;
  hasCredentials: boolean;
  healthStatus: ProxyHealthStatus;
  lastCheckedAt?: string;
  latencyMs?: number;
  lastError?: string;
}

export interface ProxyPoolSummary {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  proxies: ProxyPoolProxySummary[];
}

export interface ProxyPoolAssignmentInput {
  poolId: string;
  strategy: ProxyRotationStrategy;
}

export interface ProxyPoolAssignmentSummary {
  profileId: string;
  poolId: string;
  poolName: string;
  strategy: ProxyRotationStrategy;
  activeProxyId?: string;
  activeProxyName?: string;
}

export interface RecordedAction {
  action: RecordedActionType;
  label: string;
  config: Record<string, string | number | boolean>;
}
export type ExecutionTarget = 'local' | 'cloud';
export type LogLevel = 'info' | 'success' | 'warning' | 'error';

export interface BrowserProfile {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt?: string;
}

export interface WorkflowNodeDefinition {
  id: string;
  action: ActionType;
  position: { x: number; y: number };
  data: { label: string; config: Record<string, string | number | boolean> };
}

export interface WorkflowEdgeDefinition { id: string; source: string; target: string; }

export interface WorkflowDefinition {
  id: string;
  name: string;
  schemaVersion: 1;
  createdAt: string;
  updatedAt: string;
  nodes: WorkflowNodeDefinition[];
  edges: WorkflowEdgeDefinition[];
}

export interface RuntimeLog {
  id: string;
  timestamp: string;
  level: LogLevel;
  message: string;
  nodeId?: string;
}

export interface ExecutionResult {
  runId: string;
  status: 'completed' | 'failed';
  startedAt: string;
  finishedAt: string;
  executedNodes: number;
  screenshotPaths: string[];
  error?: string;
}
