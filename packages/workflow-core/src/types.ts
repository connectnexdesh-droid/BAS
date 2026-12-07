export type ActionType = 'start' | 'openUrl' | 'reload' | 'goBack' | 'goForward' | 'waitForLoadState' | 'waitForElement' | 'waitForUrl' | 'waitForNavigation' | 'waitForPopup' | 'listenForDialog' | 'click' | 'doubleClick' | 'rightClick' | 'hover' | 'clearField' | 'check' | 'uncheck' | 'uploadFile' | 'downloadFile' | 'pressKey' | 'dragDrop' | 'scroll' | 'typeText' | 'selectOption' | 'newTab' | 'switchTab' | 'closeTab' | 'wait' | 'screenshot' | 'setVariable' | 'if' | 'else' | 'endIf' | 'switch' | 'case' | 'defaultCase' | 'endSwitch' | 'for' | 'forEach' | 'while' | 'endLoop' | 'break' | 'continue' | 'try' | 'catch' | 'finally' | 'endTry' | 'log';
export type RecordedActionType = Extract<ActionType, 'openUrl' | 'click' | 'typeText' | 'selectOption' | 'newTab' | 'switchTab' | 'closeTab'>;
export interface RecorderTab {
  id: string;
  name: string;
  title: string;
  url: string;
  active: boolean;
}

export type ProxyProtocol = 'http' | 'https' | 'socks5';

export interface RecordedAction {
  action: RecordedActionType;
  label: string;
  config: Record<string, string | number | boolean>;
}
export type ExecutionTarget = 'local' | 'cloud';
export type LogLevel = 'info' | 'success' | 'warning' | 'error';
export type ExecutionState = 'idle' | 'running' | 'paused' | 'stopping' | 'completed' | 'failed' | 'cancelled' | 'timed_out';

export interface ExecutionStateEvent {
  runId: string;
  state: ExecutionState;
}


export interface WorkflowNodeDefinition {
  id: string;
  action: ActionType;
  position: { x: number; y: number };
  data: { label: string; config: Record<string, string | number | boolean> };
}

export interface WorkflowEdgeDefinition { id: string; source: string; target: string; }

export interface WorkflowExecutionSettings {
  /** Total wall-clock run deadline in milliseconds; 0 disables the deadline. */
  timeoutMs?: number;
  /** Default behaviour after an action fails and all safe retries are exhausted. */
  failureMode?: 'stop' | 'continue';
}

export type WorkflowVariableType = 'string' | 'number' | 'boolean';

export type WorkflowVariableScope = 'workflow' | 'global';

export interface WorkflowVariableDefinition {
  id: string;
  name: string;
  type: WorkflowVariableType;
  initialValue: string | number | boolean;
  /** Workflow variables reset on each run; global variables are shared by name for the current BAS Studio session. */
  scope?: WorkflowVariableScope;
  /** Optional presentation group; it does not change the variable's runtime name or visibility. */
  group?: string;
}

export interface WorkflowFunctionParameterDefinition {
  id: string;
  name: string;
  type: WorkflowVariableType;
}

export interface WorkflowFunctionLocalVariableDefinition {
  id: string;
  name: string;
  type: WorkflowVariableType;
  /** Evaluated in declaration order using only parameters and earlier local variables. */
  expression: string;
}

/** A safe, pure, reusable expression function with an isolated parameter/local scope. */
export interface WorkflowFunctionDefinition {
  id: string;
  name: string;
  parameters: WorkflowFunctionParameterDefinition[];
  localVariables?: WorkflowFunctionLocalVariableDefinition[];
  returnType: WorkflowVariableType;
  returnExpression: string;
}

export interface WorkflowDefinition {
  id: string;
  name: string;
  schemaVersion: 1;
  createdAt: string;
  updatedAt: string;
  execution?: WorkflowExecutionSettings;
  /** Optional for backwards compatibility with earlier workflow JSON files. */
  variables?: WorkflowVariableDefinition[];
  /** Optional pure expression functions; older workflow files remain valid. */
  functions?: WorkflowFunctionDefinition[];
  nodes: WorkflowNodeDefinition[];
  edges: WorkflowEdgeDefinition[];
}

export interface RuntimeLog {
  id: string;
  timestamp: string;
  level: LogLevel;
  message: string;
  nodeId?: string;
  /** Internal IPC event used to update the live variable watch without adding a console log row. */
  kind?: 'log' | 'variables';
  variables?: Record<string, string | number | boolean | null>;
}

export interface ExecutionResult {
  runId: string;
  status: 'completed' | 'failed' | 'cancelled' | 'timed_out';
  startedAt: string;
  finishedAt: string;
  executedNodes: number;
  failedNodes: number;
  screenshotPaths: string[];
  error?: string;
}
