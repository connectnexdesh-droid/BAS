import type { ActionType, WorkflowDefinition, WorkflowNodeDefinition } from './types';
export * from './types';

const defaults: Record<ActionType, { label: string; config: Record<string, string | number | boolean> }> = {
  start: { label: 'Start', config: {} },
  openUrl: { label: 'Open URL', config: { url: 'https://example.com' } },
  click: { label: 'Click Element', config: { selector: 'button' } },
  typeText: { label: 'Type Text', config: { selector: 'input', text: 'Hello world' } },
  wait: { label: 'Wait', config: { durationMs: 1000 } },
  screenshot: { label: 'Screenshot', config: {} },
  log: { label: 'Log', config: { message: 'Workflow step completed.' } }
};

export function createId(prefix = 'id'): string {
  const uuid = globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2);
  return prefix + '-' + uuid;
}

export function createWorkflowNode(action: ActionType, position: { x: number; y: number }): WorkflowNodeDefinition {
  const item = defaults[action];
  return { id: createId('node'), action, position, data: { label: item.label, config: { ...item.config } } };
}

export function createDefaultWorkflow(): WorkflowDefinition {
  const start = createWorkflowNode('start', { x: 100, y: 160 });
  const log = createWorkflowNode('log', { x: 410, y: 160 });
  return {
    id: createId('workflow'), name: 'My First Workflow', schemaVersion: 1,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    nodes: [start, log],
    edges: [{ id: createId('edge'), source: start.id, target: log.id }]
  };
}

export function validateWorkflow(input: unknown): asserts input is WorkflowDefinition {
  if (!input || typeof input !== 'object') throw new Error('Workflow JSON must be an object.');
  const workflow = input as Partial<WorkflowDefinition>;
  if (workflow.schemaVersion !== 1) throw new Error('Unsupported workflow schema version.');
  if (!workflow.name?.trim()) throw new Error('Workflow name is required.');
  if (!Array.isArray(workflow.nodes) || workflow.nodes.length === 0) throw new Error('Workflow needs at least one node.');
  if (!Array.isArray(workflow.edges)) throw new Error('Workflow edges must be an array.');

  const ids = new Set<string>();
  let starts = 0;
  const actions: ActionType[] = ['start', 'openUrl', 'click', 'typeText', 'wait', 'screenshot', 'log'];
  for (const node of workflow.nodes) {
    if (!node.id || ids.has(node.id)) throw new Error('Node IDs must be present and unique.');
    ids.add(node.id);
    if (!actions.includes(node.action)) throw new Error('Unsupported node action: ' + node.action);
    if (node.action === 'start') starts += 1;
    if (!node.data || typeof node.data.label !== 'string' || !node.data.config || typeof node.data.config !== 'object') {
      throw new Error('Invalid node data: ' + node.id);
    }
  }
  if (starts !== 1) throw new Error('A workflow must have exactly one Start node.');
  for (const edge of workflow.edges) {
    if (!edge.id || !ids.has(edge.source) || !ids.has(edge.target)) throw new Error('Connection references a missing node.');
    if (edge.source === edge.target) throw new Error('A node cannot connect to itself.');
  }
}

export function deserializeWorkflow(json: string): WorkflowDefinition {
  let value: unknown;
  try { value = JSON.parse(json); } catch { throw new Error('Selected file is not valid JSON.'); }
  validateWorkflow(value);
  return value;
}

export function getExecutionOrder(workflow: WorkflowDefinition): WorkflowNodeDefinition[] {
  validateWorkflow(workflow);
  const byId = new Map(workflow.nodes.map((node) => [node.id, node]));
  const indegree = new Map(workflow.nodes.map((node) => [node.id, 0]));
  const outgoing = new Map<string, string[]>();
  for (const edge of workflow.edges) {
    indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1);
    outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge.target]);
  }
  const queue = workflow.nodes.filter((node) => indegree.get(node.id) === 0).map((node) => node.id);
  const ordered: WorkflowNodeDefinition[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    const node = byId.get(id);
    if (node) ordered.push(node);
    for (const next of outgoing.get(id) ?? []) {
      const degree = (indegree.get(next) ?? 0) - 1;
      indegree.set(next, degree);
      if (degree === 0) queue.push(next);
    }
  }
  if (ordered.length !== workflow.nodes.length) throw new Error('Workflow contains a cycle; loops are not supported in Phase 1.');
  const startIndex = ordered.findIndex((node) => node.action === 'start');
  if (startIndex > 0) ordered.unshift(...ordered.splice(startIndex, 1));
  return ordered;
}