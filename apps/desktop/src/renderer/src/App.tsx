import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { ReactFlow,
  addEdge, Background, BackgroundVariant, Controls, MiniMap, MarkerType,
  useEdgesState, useNodesState, type Connection, type Edge, type Node
} from '@xyflow/react';
import { Play, Pause, StepForward, Save, FolderOpen, Workflow, Globe, Eye, Upload, Download, MousePointer2, MousePointerClick, Hand, Eraser, Keyboard, Move, ArrowDownUp, Type, Timer, Camera, Terminal, Cloud, CheckCircle2, AlertCircle, X, CircleDot, Square, ListChecks, Plus, ArrowLeftRight, ArrowLeft, ArrowRight, RefreshCw, PanelTopClose, ChevronUp, ChevronDown, ChevronRight, CopyPlus, ClipboardCopy, ClipboardPaste, Trash2, Bookmark, Search, Braces, ShieldCheck, Shield } from 'lucide-react';
import {
  ACTION_RETRY_MAX, ACTION_TIMEOUT_DEFAULT_MS, ACTION_TIMEOUT_MAX_MS, ACTION_TIMEOUT_MIN_MS,
  CONTROL_FLOW_ACTIONS, CONTROL_FLOW_MARKERS, EXPRESSION_FUNCTIONS, RETRYABLE_ACTIONS, TIMED_ACTIONS, WORKFLOW_TIMEOUT_MAX_MS,
  createDefaultWorkflow, createId, createWorkflowNode, getExecutionOrder,
  type ActionType, type ExecutionTarget, type RuntimeLog,
  type WorkflowDefinition, type WorkflowExecutionSettings, type WorkflowFunctionDefinition, type WorkflowFunctionLocalVariableDefinition, type WorkflowFunctionParameterDefinition, type WorkflowNodeDefinition, type WorkflowVariableDefinition, type RecordedAction, type RecorderTab
} from '@bas/workflow-core';

interface CanvasData extends Record<string, unknown> {
  label: string;
  action: ActionType;
  config: Record<string, string | number | boolean>;
}
type CanvasNode = Node<CanvasData>;

function fromWorkflow(nodes: WorkflowNodeDefinition[]): CanvasNode[] {
  return nodes.map((node) => ({
    id: node.id, type: 'default', position: node.position,
    data: { label: node.data.label, action: node.action, config: { ...node.data.config } }
  }));
}

function quoteExpressionString(value: string): string {
  return "'" + value
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t') + "'";
}

function expressionFunctionTemplate(name: string): string {
  const templates: Record<string, string> = {
    upper: "upper('text')",
    lower: "lower('text')",
    trim: "trim(' text ')",
    len: "len('text')",
    contains: "contains('text', 'x')",
    startsWith: "startsWith('text', 't')",
    endsWith: "endsWith('text', 't')",
    replace: "replace('text', 'x', 'y')",
    substring: "substring('text', 0, 1)",
    concat: "concat('text', 'more')",
    split: "split('a,b', ',')",
    join: "join('[\"a\",\"b\"]', ',')",
    jsonLength: "jsonLength('[]')",
    jsonItem: "jsonItem('[\"a\"]', 0)",
    jsonContains: "jsonContains('[\"a\"]', 'a')",
    jsonStringify: "jsonStringify('text')",
    toString: "toString(0)",
    toNumber: "toNumber('0')",
    toBoolean: "toBoolean('true')",
    isEmpty: "isEmpty('')",
    abs: "abs(-1)",
    round: "round(1.234, 2)",
    floor: "floor(1.8)",
    ceil: "ceil(1.2)",
    sqrt: "sqrt(4)",
    pow: "pow(2, 3)",
    min: "min(1, 2)",
    max: "max(1, 2)",
    sum: "sum(1, 2)",
    clamp: "clamp(5, 0, 10)",
    now: "now()",
    isValidDate: "isValidDate('2026-01-01')",
    dateAdd: "dateAdd('2026-01-01', 1, 'days')",
    dateDiff: "dateDiff('2026-01-01', '2026-01-02', 'days')",
    datePart: "datePart('2026-01-01', 'year')",
    formatDate: "formatDate('2026-01-01', 'YYYY-MM-DD')"
  };
  return templates[name] ?? name + '()';
}

function workflowFunctionTemplate(definition: WorkflowFunctionDefinition): string {
  const args = definition.parameters.map((parameter) => parameter.type === 'string' ? "'text'" : parameter.type === 'number' ? '0' : 'true');
  return definition.name + '(' + args.join(', ') + ')';
}

function cloneCanvasNode(source: CanvasNode): CanvasNode {
  return {
    ...source,
    id: 'node-' + crypto.randomUUID(),
    position: { ...source.position },
    data: {
      ...source.data,
      label: source.data.label + ' copy',
      config: { ...source.data.config }
    }
  };
}

function toWorkflow(name: string, nodes: CanvasNode[], edges: Edge[], base: WorkflowDefinition): WorkflowDefinition {
  return {
    ...base, name, updatedAt: new Date().toISOString(),
    nodes: nodes.map((node) => ({
      id: node.id, action: node.data.action, position: { x: node.position.x, y: node.position.y },
      data: { label: node.data.label, config: { ...node.data.config } }
    })),
    edges: edges.map((edge) => ({ id: edge.id, source: edge.source, target: edge.target }))
  };
}

const actionButtons: { action: ActionType; label: string; icon: typeof Play }[] = [
  { action: 'start', label: 'Start', icon: Play },
  { action: 'openUrl', label: 'Open URL', icon: Globe },
  { action: 'reload', label: 'Reload Page', icon: RefreshCw },
  { action: 'goBack', label: 'Go Back', icon: ArrowLeft },
  { action: 'goForward', label: 'Go Forward', icon: ArrowRight },
  { action: 'waitForLoadState', label: 'Wait for Load State', icon: Timer },
  { action: 'waitForElement', label: 'Wait for Element', icon: Eye },
  { action: 'waitForUrl', label: 'Wait for URL', icon: Globe },
  { action: 'waitForNavigation', label: 'Wait for Navigation', icon: ArrowRight },
  { action: 'waitForPopup', label: 'Wait for Popup', icon: PanelTopClose },
  { action: 'listenForDialog', label: 'Listen for Dialog', icon: AlertCircle },
  { action: 'click', label: 'Click Element', icon: MousePointer2 },
  { action: 'doubleClick', label: 'Double Click', icon: MousePointerClick },
  { action: 'rightClick', label: 'Right Click', icon: MousePointer2 },
  { action: 'hover', label: 'Hover Element', icon: Hand },
  { action: 'clearField', label: 'Clear Field', icon: Eraser },
  { action: 'check', label: 'Check Checkbox / Radio', icon: CheckCircle2 },
  { action: 'uncheck', label: 'Uncheck Checkbox', icon: Square },
  { action: 'uploadFile', label: 'Upload File', icon: Upload },
  { action: 'downloadFile', label: 'Download File', icon: Download },
  { action: 'pressKey', label: 'Press Key', icon: Keyboard },
  { action: 'dragDrop', label: 'Drag and Drop', icon: Move },
  { action: 'scroll', label: 'Scroll Page', icon: ArrowDownUp },
  { action: 'typeText', label: 'Type Text', icon: Type },
  { action: 'selectOption', label: 'Select Option', icon: ListChecks },
  { action: 'newTab', label: 'New Tab', icon: Plus },
  { action: 'switchTab', label: 'Switch Tab', icon: ArrowLeftRight },
  { action: 'closeTab', label: 'Close Tab', icon: PanelTopClose },
  { action: 'wait', label: 'Wait', icon: Timer },
  { action: 'screenshot', label: 'Screenshot', icon: Camera },
  { action: 'setVariable', label: 'Set Variable', icon: Braces },
  { action: 'if', label: 'If Condition', icon: Braces },
  { action: 'else', label: 'Else', icon: Braces },
  { action: 'endIf', label: 'End If', icon: Braces },
  { action: 'switch', label: 'Switch', icon: Braces },
  { action: 'case', label: 'Case', icon: Braces },
  { action: 'defaultCase', label: 'Default Case', icon: Braces },
  { action: 'endSwitch', label: 'End Switch', icon: Braces },
  { action: 'for', label: 'For Loop', icon: RefreshCw },
  { action: 'forEach', label: 'For Each Loop', icon: ListChecks },
  { action: 'while', label: 'While Loop', icon: RefreshCw },
  { action: 'endLoop', label: 'End Loop', icon: Braces },
  { action: 'break', label: 'Break', icon: X },
  { action: 'continue', label: 'Continue', icon: ArrowRight },
  { action: 'try', label: 'Try', icon: ShieldCheck },
  { action: 'catch', label: 'Catch', icon: AlertCircle },
  { action: 'finally', label: 'Finally', icon: Shield },
  { action: 'endTry', label: 'End Try', icon: Braces },
  { action: 'log', label: 'Log', icon: Terminal }
];

export default function App() {
  const [base, setBase] = useState<WorkflowDefinition>(() => createDefaultWorkflow());
  const [name, setName] = useState(base.name);
  const [nodes, setNodes, onNodesChange] = useNodesState<CanvasNode>(fromWorkflow(base.nodes));
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(
    base.edges.map((edge) => ({ ...edge, animated: true, markerEnd: { type: MarkerType.ArrowClosed } }))
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectionAnchorId, setSelectionAnchorId] = useState<string | null>(null);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const [logs, setLogs] = useState<RuntimeLog[]>([]);
  const [runtimeVariables, setRuntimeVariables] = useState<Record<string, string | number | boolean | null>>({});
  const [conditionBuilderVariable, setConditionBuilderVariable] = useState('');
  const [conditionBuilderOperator, setConditionBuilderOperator] = useState('==');
  const [conditionBuilderValue, setConditionBuilderValue] = useState('true');
  const [conditionBuilderJoin, setConditionBuilderJoin] = useState('&&');
  const [expressionBuilderVariable, setExpressionBuilderVariable] = useState('');
  const [expressionBuilderFunction, setExpressionBuilderFunction] = useState('upper');
  const [expressionBuilderLiteralType, setExpressionBuilderLiteralType] = useState<'string' | 'number' | 'boolean' | 'null'>('string');
  const [expressionBuilderLiteral, setExpressionBuilderLiteral] = useState('text');
  const [target, setTarget] = useState<ExecutionTarget>('local');
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('Ready to build');
  const [recording, setRecording] = useState(false);
  const [recordingBusy, setRecordingBusy] = useState(false);
  const [recordedActions, setRecordedActions] = useState<RecordedAction[]>([]);
  const [recordingTabs, setRecordingTabs] = useState<RecorderTab[]>([]);
  const [paused, setPaused] = useState(false);
  const [editorView, setEditorView] = useState<'scenario' | 'flow'>('scenario');
  const [clipboardNodes, setClipboardNodes] = useState<CanvasNode[]>([]);
  const [scenarioSearch, setScenarioSearch] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<string[]>([]);
  const runIdRef = useRef<string | null>(null);
  const completedRunIdsRef = useRef(new Set<string>());


  const selected = nodes.find((node) => node.id === selectedId);
  const conditionBuilderSelectedVariable = (base.variables ?? []).find((variable) => variable.name === conditionBuilderVariable) ?? (base.variables ?? [])[0];
  const expressionBuilderSelectedVariable = (base.variables ?? []).find((variable) => variable.name === expressionBuilderVariable) ?? (base.variables ?? [])[0];
  const expressionBuilderSelectedFunction = EXPRESSION_FUNCTIONS.find((helper) => helper.name === expressionBuilderFunction) ?? EXPRESSION_FUNCTIONS[0];
  const expressionBuilderSelectedWorkflowFunction = (base.functions ?? []).find((definition) => expressionBuilderFunction === 'workflow:' + definition.id);
  const expressionBuilderFunctionValue = expressionBuilderSelectedWorkflowFunction
    ? 'workflow:' + expressionBuilderSelectedWorkflowFunction.id
    : EXPRESSION_FUNCTIONS.some((helper) => helper.name === expressionBuilderFunction) ? expressionBuilderFunction : 'upper';
  const groupedWorkflowVariables = useMemo(() => {
    const groups = new Map<string, WorkflowVariableDefinition[]>();
    for (const variable of base.variables ?? []) {
      const groupName = variable.group?.trim() || 'General';
      const group = groups.get(groupName) ?? [];
      group.push(variable);
      groups.set(groupName, group);
    }
    return Array.from(groups.entries());
  }, [base.variables]);
  const nodeTypes = useMemo(() => ({}), []);

  useEffect(() => window.bas.automation.onLog((entry) => {
    if (entry.kind === 'variables') {
      setRuntimeVariables(entry.variables ?? {});
      return;
    }
    setLogs((current) => [...current, entry]);
  }), []);

  useEffect(() => window.bas.automation.onState(({ runId, state }) => {
    if (runIdRef.current && runIdRef.current !== runId) return;
    runIdRef.current = runId;
    setRunning(state === 'running' || state === 'paused' || state === 'stopping');
    setPaused(state === 'paused');
    if (state === 'running') setStatus('Automation running...');
    if (state === 'paused') setStatus('Automation paused between browser actions.');
    if (state === 'stopping') setStatus('Stopping after the current browser action...');
    if (state === 'timed_out') setStatus('Workflow deadline reached. Closing the browser session...');
  }), []);

  useEffect(() => window.bas.automation.onResult((result) => {
    completedRunIdsRef.current.add(result.runId);
    if (runIdRef.current && runIdRef.current !== result.runId) return;
    runIdRef.current = null;
    setRunning(false);
    setPaused(false);
    setStatus(result.status === 'completed'
      ? 'Completed: ' + result.executedNodes + ' action(s)' + (result.failedNodes ? ' · ' + result.failedNodes + ' failed and continued' : '')
      : result.status === 'cancelled'
        ? 'Stopped after ' + result.executedNodes + ' completed action(s).'
        : result.status === 'timed_out'
          ? 'Timed out: ' + (result.error ?? 'Workflow deadline reached.')
          : 'Execution failed: ' + (result.error ?? 'Unknown error'));
  }), []);

  useEffect(() => window.bas.recorder.onAction((action) => {
    setRecordedActions((items) => [...items, action]);
    setStatus('Recorded ' + action.label);
  }), []);

  useEffect(() => window.bas.recorder.onTabs((tabs) => setRecordingTabs(tabs)), []);

  useEffect(() => window.bas.recorder.onSelector((selection) => {
    const targetId = selectedIdRef.current;
    if (!targetId) {
      setStatus('Selector captured. Select a workflow node before picking its selector.');
      return;
    }
    setNodes((items) => items.map((node) => node.id === targetId
      ? { ...node, data: { ...node.data, config: { ...node.data.config, selector: selection.selector, frameSelector: selection.frameSelector } } }
      : node));
    setStatus(selection.frameSelector
      ? 'CSS selector and iframe chain captured and applied to the selected action.'
      : 'CSS selector captured and applied to the selected action.');
  }), []);

  const currentWorkflow = useCallback(
    () => toWorkflow(name, nodes, edges, base),
    [name, nodes, edges, base]
  );

  const scenarioNodes = useMemo(() => {
    try {
      const ordered = getExecutionOrder(currentWorkflow());
      const byId = new Map(nodes.map((node) => [node.id, node]));
      return ordered
        .map((definition) => byId.get(definition.id))
        .filter((node): node is CanvasNode => node !== undefined);
    } catch {
      return [];
    }
  }, [currentWorkflow, nodes]);

  const visibleScenarioNodes = useMemo(() => {
    const query = scenarioSearch.trim().toLocaleLowerCase();
    if (!query) return scenarioNodes;
    return scenarioNodes.filter((node) => {
      const comment = typeof node.data.config.comment === 'string' ? node.data.config.comment : '';
      return node.data.label.toLocaleLowerCase().includes(query)
        || node.data.action.toLocaleLowerCase().includes(query)
        || comment.toLocaleLowerCase().includes(query);
    });
  }, [scenarioNodes, scenarioSearch]);

  const scenarioSections = useMemo(() => {
    const sections: Array<{ key: string; groupName: string | null; nodes: CanvasNode[]; visibleNodes: CanvasNode[] }> = [];
    for (const node of scenarioNodes) {
      const groupName = typeof node.data.config.groupName === 'string' ? node.data.config.groupName.trim() : '';
      const previous = sections[sections.length - 1];
      if (groupName && previous?.groupName === groupName) {
        previous.nodes.push(node);
      } else {
        sections.push({ key: groupName ? groupName + ':' + node.id : node.id, groupName: groupName || null, nodes: [node], visibleNodes: [] });
      }
    }
    const visibleIds = new Set(visibleScenarioNodes.map((node) => node.id));
    return sections
      .map((section) => ({ ...section, visibleNodes: section.nodes.filter((node) => visibleIds.has(node.id)) }))
      .filter((section) => section.visibleNodes.length > 0);
  }, [scenarioNodes, visibleScenarioNodes]);

  const applyScenarioOrder = (ordered: CanvasNode[], arrange = true) => {
    const positioned = arrange ? ordered.map((node, index) => ({
      ...node,
      position: { x: 150 + index * 230, y: 170 }
    })) : ordered;
    setNodes(positioned);
    setEdges(positioned.slice(1).map((node, index) => ({
      id: 'edge-' + crypto.randomUUID(),
      source: positioned[index].id,
      target: node.id,
      animated: true,
      markerEnd: { type: MarkerType.ArrowClosed }
    })));
  };

  const toggleScenarioGroup = (key: string) => {
    setCollapsedGroups((current) => current.includes(key)
      ? current.filter((item) => item !== key)
      : [...current, key]);
  };

  const setScenarioGroupEnabled = (nodeIds: string[], enabled: boolean) => {
    const ids = new Set(nodeIds);
    setNodes((items) => items.map((node) => ids.has(node.id) && !CONTROL_FLOW_MARKERS.includes(node.data.action)
      ? { ...node, data: { ...node.data, config: { ...node.data.config, enabled } } }
      : node));
    setStatus(enabled ? 'All actions in the group enabled' : 'All actions in the group disabled');
  };

  const moveScenarioNode = (nodeId: string, direction: -1 | 1) => {
    const ordered = [...scenarioNodes];
    const index = ordered.findIndex((node) => node.id === nodeId);
    const nextIndex = index + direction;
    if (index <= 0 || nextIndex <= 0 || nextIndex >= ordered.length) return;
    [ordered[index], ordered[nextIndex]] = [ordered[nextIndex], ordered[index]];
    applyScenarioOrder(ordered);
    setSelectedId(nodeId);
    setSelectedIds([nodeId]);
    setSelectionAnchorId(nodeId);
  };

  const duplicateScenarioNode = (nodeId: string) => {
    const ordered = [...scenarioNodes];
    const index = ordered.findIndex((node) => node.id === nodeId);
    const source = ordered[index];
    if (!source || source.data.action === 'start') return;
    const duplicate = cloneCanvasNode(source);
    ordered.splice(index + 1, 0, duplicate);
    applyScenarioOrder(ordered);
    setSelectedId(duplicate.id);
    setSelectedIds([duplicate.id]);
    setSelectionAnchorId(duplicate.id);
    setStatus(source.data.label + ' duplicated');
  };

  const deleteScenarioNode = (nodeId: string) => {
    const source = scenarioNodes.find((node) => node.id === nodeId);
    if (!source || source.data.action === 'start') return;
    applyScenarioOrder(scenarioNodes.filter((node) => node.id !== nodeId));
    if (selectedId === nodeId) {
      setSelectedId(null);
      setSelectedIds([]);
      setSelectionAnchorId(null);
    } else if (selectedIds.includes(nodeId)) {
      const remaining = selectedIds.filter((id) => id !== nodeId);
      setSelectedIds(remaining);
      if (remaining.length === 0) {
        setSelectedId(null);
        setSelectionAnchorId(null);
      } else if (!remaining.includes(selectedId ?? '')) {
        setSelectedId(remaining[remaining.length - 1]);
        setSelectionAnchorId(remaining[0]);
      }
    }
    setStatus(source.data.label + ' deleted');
  };

  const selectScenarioNode = (nodeId: string, event: ReactMouseEvent<HTMLButtonElement>) => {
    const currentIndex = scenarioNodes.findIndex((node) => node.id === nodeId);
    if (event.shiftKey && selectionAnchorId) {
      const anchorIndex = scenarioNodes.findIndex((node) => node.id === selectionAnchorId);
      if (anchorIndex >= 0 && currentIndex >= 0) {
        const start = Math.min(anchorIndex, currentIndex);
        const end = Math.max(anchorIndex, currentIndex);
        setSelectedIds(scenarioNodes.slice(start, end + 1).map((node) => node.id));
        setSelectedId(nodeId);
        return;
      }
    }
    if (event.ctrlKey || event.metaKey) {
      const next = selectedIds.includes(nodeId)
        ? selectedIds.filter((id) => id !== nodeId)
        : [...selectedIds, nodeId];
      setSelectedIds(next);
      setSelectedId(next.includes(nodeId) ? nodeId : next[next.length - 1] ?? null);
      setSelectionAnchorId(nodeId);
      return;
    }
    if (selectedIds.length === 1 && selectedIds[0] === nodeId) {
      setSelectedIds([]);
      setSelectedId(null);
      setSelectionAnchorId(null);
    } else {
      setSelectedIds([nodeId]);
      setSelectedId(nodeId);
      setSelectionAnchorId(nodeId);
    }
  };

  const copyScenarioNodes = (nodeIds?: string[]) => {
    const ids = new Set(nodeIds ?? (selectedIds.length > 0 ? selectedIds : selectedId ? [selectedId] : []));
    const copies = scenarioNodes
      .filter((node) => ids.has(node.id) && node.data.action !== 'start')
      .map((node) => ({
        ...node,
        position: { ...node.position },
        data: { ...node.data, config: { ...node.data.config } }
      }));
    if (copies.length === 0) return;
    setClipboardNodes(copies);
    setStatus(copies.length + ' action(s) copied. Paste with Ctrl+V.');
  };

  const pasteScenarioNodes = () => {
    if (clipboardNodes.length === 0) return;
    if (scenarioNodes.length !== nodes.length) {
      setStatus('Cannot paste into a branched or disconnected workflow. Repair the sequence in Flow view first.');
      return;
    }
    const selectedSet = new Set(selectedIds.length > 0 ? selectedIds : selectedId ? [selectedId] : []);
    const selectedIndexes = scenarioNodes.map((node, index) => selectedSet.has(node.id) ? index : -1).filter((index) => index >= 0);
    const insertAt = selectedIndexes.length > 0 ? Math.max(1, Math.max(...selectedIndexes) + 1) : scenarioNodes.length;
    const pasted = clipboardNodes.map((node) => cloneCanvasNode(node));
    const ordered = [...scenarioNodes];
    ordered.splice(insertAt, 0, ...pasted);
    applyScenarioOrder(ordered);
    const pastedIds = pasted.map((node) => node.id);
    setSelectedIds(pastedIds);
    setSelectedId(pastedIds[pastedIds.length - 1]);
    setSelectionAnchorId(pastedIds[0]);
    setStatus(pasted.length + ' action(s) pasted');
  };

  const deleteSelectedScenarioNodes = () => {
    const ids = new Set(selectedIds.length > 0 ? selectedIds : selectedId ? [selectedId] : []);
    const removable = scenarioNodes.filter((node) => ids.has(node.id) && node.data.action !== 'start');
    if (removable.length === 0) return;
    const removedIds = new Set(removable.map((node) => node.id));
    applyScenarioOrder(scenarioNodes.filter((node) => !removedIds.has(node.id)));
    setSelectedIds([]);
    setSelectedId(null);
    setSelectionAnchorId(null);
    setStatus(removable.length + ' action(s) deleted');
  };

  const moveSelectedScenarioNodes = (direction: -1 | 1) => {
    const ids = new Set(selectedIds.length > 0 ? selectedIds : selectedId ? [selectedId] : []);
    if (ids.size === 0) return;
    const ordered = [...scenarioNodes];
    let moved = false;
    if (direction < 0) {
      for (let index = 1; index < ordered.length; index += 1) {
        if (index > 1 && ids.has(ordered[index].id) && !ids.has(ordered[index - 1].id)) {
          [ordered[index - 1], ordered[index]] = [ordered[index], ordered[index - 1]];
          moved = true;
        }
      }
    } else {
      for (let index = ordered.length - 2; index >= 1; index -= 1) {
        if (ids.has(ordered[index].id) && !ids.has(ordered[index + 1].id)) {
          [ordered[index + 1], ordered[index]] = [ordered[index], ordered[index + 1]];
          moved = true;
        }
      }
    }
    if (moved) applyScenarioOrder(ordered);
  };

  const duplicateSelectedScenarioNodes = () => {
    const ids = new Set(selectedIds.length > 0 ? selectedIds : selectedId ? [selectedId] : []);
    const sources = scenarioNodes.filter((node) => ids.has(node.id) && node.data.action !== 'start');
    if (sources.length === 0) return;
    const lastSelectedIndex = Math.max(...sources.map((node) => scenarioNodes.findIndex((item) => item.id === node.id)));
    const duplicates = sources.map((node) => cloneCanvasNode(node));
    const ordered = [...scenarioNodes];
    ordered.splice(lastSelectedIndex + 1, 0, ...duplicates);
    applyScenarioOrder(ordered);
    const duplicateIds = duplicates.map((node) => node.id);
    setSelectedIds(duplicateIds);
    setSelectedId(duplicateIds[duplicateIds.length - 1]);
    setSelectionAnchorId(duplicateIds[0]);
    setStatus(duplicates.length + ' action(s) duplicated');
  };

  const addAction = (action: ActionType) => {
    if (action === 'start' && nodes.some((node) => node.data.action === 'start')) {
      setStatus('A workflow can have only one Start node.');
      return;
    }
    const definition = createWorkflowNode(action, { x: 140 + (nodes.length % 3) * 40, y: 120 + nodes.length * 35 });
    const node: CanvasNode = {
      id: definition.id, type: 'default', position: definition.position,
      data: { label: definition.data.label, action, config: { ...definition.data.config } }
    };
    if (editorView === 'scenario') {
      if (scenarioNodes.length !== nodes.length) {
        setStatus('This workflow has disconnected actions. Switch to Flow view and connect them before adding to the scenario.');
        return;
      }
      const selectedIndex = scenarioNodes.findIndex((item) => item.id === selectedId);
      const insertAt = selectedIndex >= 0 ? selectedIndex + 1 : scenarioNodes.length;
      const ordered = [...scenarioNodes];
      ordered.splice(insertAt, 0, node);
      applyScenarioOrder(ordered);
    } else {
      setNodes((items) => [...items, node]);
    }
    setSelectedId(node.id);
    setSelectedIds([node.id]);
    setSelectionAnchorId(node.id);
    setStatus(definition.data.label + ' added');
  };

  const updateSelected = (key: string, value: string | number | boolean) => {
    if (!selectedId) return;
    setNodes((items) => items.map((node) => {
      if (node.id !== selectedId) return node;
      if (key === 'label') return { ...node, data: { ...node.data, label: String(value) } };
      const config = { ...node.data.config };
      if (key === 'onError' && value === 'default') delete config.onError;
      else config[key] = value;
      return { ...node, data: { ...node.data, config } };
    }));
  };

  const browseActionFile = async () => {
    if (!selected) return;
    try {
      const chosen = selected.data.action === 'uploadFile'
        ? await window.bas.files.pickUploadFile()
        : selected.data.action === 'downloadFile'
          ? await window.bas.files.pickDownloadPath('download.bin')
          : null;
      if (chosen) updateSelected(selected.data.action === 'uploadFile' ? 'filePath' : 'savePath', chosen);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not open the file picker.');
    }
  };

  const appendConditionFromBuilder = () => {
    if (!selected || !conditionBuilderSelectedVariable) return;
    const variable = conditionBuilderSelectedVariable;
    let literal: string;
    if (variable.type === 'string') literal = quoteExpressionString(conditionBuilderValue);
    else if (variable.type === 'boolean') literal = conditionBuilderValue === 'false' ? 'false' : 'true';
    else {
      if (!conditionBuilderValue.trim() || !Number.isFinite(Number(conditionBuilderValue))) {
        setStatus('Enter a valid finite number for the condition.');
        return;
      }
      literal = String(Number(conditionBuilderValue));
    }
    const expressionKey = selected.data.action === 'if' ? 'expression' : 'conditionExpression';
    const condition = variable.name + ' ' + conditionBuilderOperator + ' ' + literal;
    const existing = String(selected.data.config[expressionKey] ?? '').trim();
    const baseExpression = existing === 'true' || existing === 'false' ? '' : existing;
    updateSelected(expressionKey, baseExpression ? '(' + baseExpression + ') ' + conditionBuilderJoin + ' (' + condition + ')' : condition);
    setStatus('Condition added to the expression.');
  };

  const appendExpressionToken = (expressionKey: string, token: string, kind: 'value' | 'operator' | 'open' | 'close' | 'comma' = 'value') => {
    if (!selected) return;
    const existing = String(selected.data.config[expressionKey] ?? '').trimEnd();
    if (kind === 'open') {
      const separator = existing && /[A-Za-z0-9_)]$/.test(existing) ? '' : existing ? ' ' : '';
      updateSelected(expressionKey, existing + separator + '(');
      return;
    }
    if (kind === 'close') {
      updateSelected(expressionKey, existing + ')');
      return;
    }
    if (kind === 'comma') {
      updateSelected(expressionKey, existing + ', ');
      return;
    }
    if (kind === 'operator') {
      const separator = existing && !/(?:\(|\[|\{|,)$/.test(existing) ? ' ' : '';
      updateSelected(expressionKey, existing + separator + token + ' ');
      return;
    }
    const separator = existing && !/(?:\(|\[|\{|,)$/.test(existing) ? ' ' : '';
    updateSelected(expressionKey, existing + separator + token);
  };

  const insertExpressionLiteral = (expressionKey: string) => {
    let literal: string;
    if (expressionBuilderLiteralType === 'string') literal = quoteExpressionString(expressionBuilderLiteral);
    else if (expressionBuilderLiteralType === 'number') {
      const numberValue = Number(expressionBuilderLiteral);
      if (!expressionBuilderLiteral.trim() || !Number.isFinite(numberValue)) {
        setStatus('Enter a valid finite number before inserting the literal.');
        return;
      }
      literal = String(numberValue);
    } else if (expressionBuilderLiteralType === 'boolean') {
      literal = expressionBuilderLiteral === 'false' ? 'false' : 'true';
    } else literal = 'null';
    appendExpressionToken(expressionKey, literal);
    setStatus('Literal added to the expression.');
  };

  const renderExpressionBuilder = (expressionKey: string) => (
    <details className="expression-builder">
      <summary>Visual expression builder</summary>
      <div className="expression-builder-content">
        <div className="expression-builder-row">
          <label>Workflow variable
            <select disabled={running || !expressionBuilderSelectedVariable} value={expressionBuilderSelectedVariable?.name ?? ''} onChange={(event) => setExpressionBuilderVariable(event.target.value)}>
              {(base.variables ?? []).map((variable) => <option key={variable.id} value={variable.name}>{variable.name} · {variable.type}</option>)}
            </select>
          </label>
          <button type="button" className="expression-insert-button" disabled={running || !expressionBuilderSelectedVariable} onClick={() => expressionBuilderSelectedVariable && appendExpressionToken(expressionKey, expressionBuilderSelectedVariable.name)}>Insert variable</button>
        </div>
        <div className="expression-builder-row">
          <label>Function
            <select disabled={running} value={expressionBuilderFunctionValue} onChange={(event) => setExpressionBuilderFunction(event.target.value)}>
              {['String', 'Number', 'Date', 'Array / JSON', 'Conversion'].map((category) => (
                <optgroup key={category} label={category}>
                  {EXPRESSION_FUNCTIONS.filter((helper) => helper.category === category).map((helper) => <option key={helper.name} value={helper.name}>{helper.signature}</option>)}
                </optgroup>
              ))}
              {(base.functions ?? []).length > 0 && <optgroup label="Workflow functions">
                {(base.functions ?? []).map((definition) => <option key={definition.id} value={'workflow:' + definition.id}>{definition.name}({definition.parameters.map((parameter) => parameter.name).join(', ')}) → {definition.returnType}</option>)}
              </optgroup>}
            </select>
          </label>
          <button type="button" className="expression-insert-button" disabled={running || (!expressionBuilderSelectedWorkflowFunction && !expressionBuilderSelectedFunction)} onClick={() => {
            if (expressionBuilderSelectedWorkflowFunction) appendExpressionToken(expressionKey, workflowFunctionTemplate(expressionBuilderSelectedWorkflowFunction));
            else if (expressionBuilderSelectedFunction) appendExpressionToken(expressionKey, expressionFunctionTemplate(expressionBuilderSelectedFunction.name));
          }}>Insert function</button>
        </div>
        <div className="expression-builder-row">
          <label>Literal type
            <select disabled={running} value={expressionBuilderLiteralType} onChange={(event) => {
              const type = event.target.value as 'string' | 'number' | 'boolean' | 'null';
              setExpressionBuilderLiteralType(type);
              setExpressionBuilderLiteral(type === 'number' ? '0' : type === 'boolean' ? 'true' : 'text');
            }}>
              <option value="string">String</option><option value="number">Number</option><option value="boolean">Boolean</option><option value="null">Null</option>
            </select>
          </label>
          {expressionBuilderLiteralType === 'boolean'
            ? <label>Literal value<select disabled={running} value={expressionBuilderLiteral === 'false' ? 'false' : 'true'} onChange={(event) => setExpressionBuilderLiteral(event.target.value)}><option value="true">True</option><option value="false">False</option></select></label>
            : expressionBuilderLiteralType !== 'null'
              ? <label>Literal value<input disabled={running} type={expressionBuilderLiteralType === 'number' ? 'number' : 'text'} step={expressionBuilderLiteralType === 'number' ? 'any' : undefined} value={expressionBuilderLiteral} onChange={(event) => setExpressionBuilderLiteral(event.target.value)} /></label>
              : <div className="expression-null-hint">Inserts the null literal.</div>}
          <button type="button" className="expression-insert-button" disabled={running} onClick={() => insertExpressionLiteral(expressionKey)}>Insert literal</button>
        </div>
        <div className="expression-token-group">
          <span>Operators</span>
          <div className="expression-token-grid">
            {['+', '-', '*', '/', '%', '==', '!=', '>', '>=', '<', '<=', '&&', '||', '!'].map((token) => (
              <button type="button" key={token} disabled={running} onClick={() => appendExpressionToken(expressionKey, token, 'operator')}>{token}</button>
            ))}
            <button type="button" disabled={running} onClick={() => appendExpressionToken(expressionKey, '(', 'open')}>(</button>
            <button type="button" disabled={running} onClick={() => appendExpressionToken(expressionKey, ')', 'close')}>)</button>
            <button type="button" disabled={running} onClick={() => appendExpressionToken(expressionKey, ',', 'comma')}>,</button>
          </div>
        </div>
        <div className="hint">Tokens are appended to the end of this expression. You can edit the expression directly above. Function templates use built-in or defined workflow functions only; arbitrary JavaScript is not evaluated.</div>
      </div>
    </details>
  );

  const updateWorkflowExecution = (key: 'timeoutMs' | 'failureMode', value: number | string) => {
    setBase((current) => ({
      ...current,
      execution: { ...current.execution, [key]: value } as WorkflowExecutionSettings
    }));
  };

  const addWorkflowVariable = () => {
    const existing = new Set((base.variables ?? []).map((variable) => variable.name));
    let suffix = 1;
    while (existing.has('variable' + suffix)) suffix += 1;
    const variable: WorkflowVariableDefinition = {
      id: createId('variable'), name: 'variable' + suffix, type: 'string', initialValue: '', scope: 'workflow', group: 'General'
    };
    setBase((current) => ({ ...current, variables: [...(current.variables ?? []), variable] }));
    setStatus('Workflow variable added.');
  };

  const updateWorkflowVariable = (id: string, patch: Partial<WorkflowVariableDefinition>) => {
    setBase((current) => ({
      ...current,
      variables: (current.variables ?? []).map((variable) => variable.id === id ? { ...variable, ...patch } : variable)
    }));
  };

  const removeWorkflowVariable = (id: string) => {
    setBase((current) => ({
      ...current,
      variables: (current.variables ?? []).filter((variable) => variable.id !== id)
    }));
    setStatus('Workflow variable removed.');
  };

  const addWorkflowFunction = () => {
    const existing = new Set([...(base.functions ?? []).map((definition) => definition.name.toLowerCase()), ...(base.variables ?? []).map((variable) => variable.name.toLowerCase()), ...EXPRESSION_FUNCTIONS.map((helper) => helper.name.toLowerCase())]);
    let suffix = 1;
    while (existing.has('customfunction' + suffix)) suffix += 1;
    const definition: WorkflowFunctionDefinition = {
      id: createId('function'), name: 'customFunction' + suffix,
      parameters: [{ id: createId('parameter'), name: 'value', type: 'number' }],
      localVariables: [], returnType: 'number', returnExpression: 'value * 2'
    };
    setBase((current) => ({ ...current, functions: [...(current.functions ?? []), definition] }));
    setStatus('Reusable workflow function added.');
  };

  const updateWorkflowFunction = (id: string, patch: Partial<WorkflowFunctionDefinition>) => {
    setBase((current) => ({
      ...current,
      functions: (current.functions ?? []).map((definition) => definition.id === id ? { ...definition, ...patch } : definition)
    }));
  };

  const removeWorkflowFunction = (id: string) => {
    setBase((current) => ({ ...current, functions: (current.functions ?? []).filter((definition) => definition.id !== id) }));
    setStatus('Workflow function removed. Any expressions calling it must be updated.');
  };

  const addFunctionParameter = (functionId: string) => {
    setBase((current) => ({
      ...current,
      functions: (current.functions ?? []).map((definition) => {
        if (definition.id !== functionId) return definition;
        const used = new Set([...definition.parameters.map((item) => item.name), ...(definition.localVariables ?? []).map((item) => item.name)]);
        let suffix = 1;
        while (used.has('parameter' + suffix)) suffix += 1;
        return { ...definition, parameters: [...definition.parameters, { id: createId('parameter'), name: 'parameter' + suffix, type: 'string' as const }] };
      })
    }));
  };

  const updateFunctionParameter = (functionId: string, parameterId: string, patch: Partial<WorkflowFunctionParameterDefinition>) => {
    setBase((current) => ({
      ...current,
      functions: (current.functions ?? []).map((definition) => definition.id === functionId
        ? { ...definition, parameters: definition.parameters.map((parameter) => parameter.id === parameterId ? { ...parameter, ...patch } : parameter) }
        : definition)
    }));
  };

  const removeFunctionParameter = (functionId: string, parameterId: string) => {
    setBase((current) => ({
      ...current,
      functions: (current.functions ?? []).map((definition) => definition.id === functionId
        ? { ...definition, parameters: definition.parameters.filter((parameter) => parameter.id !== parameterId) }
        : definition)
    }));
  };

  const addFunctionLocalVariable = (functionId: string) => {
    setBase((current) => ({
      ...current,
      functions: (current.functions ?? []).map((definition) => {
        if (definition.id !== functionId) return definition;
        const locals = definition.localVariables ?? [];
        const used = new Set([...definition.parameters.map((item) => item.name), ...locals.map((item) => item.name)]);
        let suffix = 1;
        while (used.has('local' + suffix)) suffix += 1;
        return { ...definition, localVariables: [...locals, { id: createId('local'), name: 'local' + suffix, type: 'number' as const, expression: '0' }] };
      })
    }));
  };

  const updateFunctionLocalVariable = (functionId: string, localId: string, patch: Partial<WorkflowFunctionLocalVariableDefinition>) => {
    setBase((current) => ({
      ...current,
      functions: (current.functions ?? []).map((definition) => definition.id === functionId
        ? { ...definition, localVariables: (definition.localVariables ?? []).map((local) => local.id === localId ? { ...local, ...patch } : local) }
        : definition)
    }));
  };

  const removeFunctionLocalVariable = (functionId: string, localId: string) => {
    setBase((current) => ({
      ...current,
      functions: (current.functions ?? []).map((definition) => definition.id === functionId
        ? { ...definition, localVariables: (definition.localVariables ?? []).filter((local) => local.id !== localId) }
        : definition)
    }));
  };

  const appendRecordedActions = (actions: RecordedAction[]) => {
    if (actions.length === 0) return;
    let order: WorkflowNodeDefinition[];
    try {
      order = getExecutionOrder(currentWorkflow());
    } catch (error) {
      setStatus('Recorded actions were not added: ' + (error instanceof Error ? error.message : String(error)));
      return;
    }

    const lastNode = order[order.length - 1];
    const startX = Math.max(...nodes.map((node) => node.position.x), lastNode.position.x) + 240;
    const addedNodes: CanvasNode[] = [];
    const addedEdges: Edge[] = [];
    let previousId = lastNode.id;

    actions.forEach((action, index) => {
      const definition = createWorkflowNode(action.action, { x: startX + index * 230, y: lastNode.position.y });
      const node: CanvasNode = {
        id: definition.id,
        type: 'default',
        position: definition.position,
        data: { label: action.label, action: action.action, config: { ...action.config } }
      };
      addedNodes.push(node);
      addedEdges.push({
        id: 'edge-' + crypto.randomUUID(),
        source: previousId,
        target: node.id,
        animated: true,
        markerEnd: { type: MarkerType.ArrowClosed }
      });
      previousId = node.id;
    });

    if (editorView === 'scenario') {
      const orderedCanvas = order
        .map((definition) => nodes.find((node) => node.id === definition.id))
        .filter((node): node is CanvasNode => node !== undefined);
      const selectedIndex = orderedCanvas.findIndex((node) => node.id === selectedId);
      const insertAt = selectedIndex >= 0 ? selectedIndex + 1 : orderedCanvas.length;
      const next = [...orderedCanvas];
      next.splice(insertAt, 0, ...addedNodes);
      applyScenarioOrder(next);
    } else {
      setNodes((items) => [...items, ...addedNodes]);
      setEdges((items) => [...items, ...addedEdges]);
    }
    const lastAddedId = addedNodes[addedNodes.length - 1].id;
    setSelectedId(lastAddedId);
    setSelectedIds([lastAddedId]);
    setSelectionAnchorId(lastAddedId);
  };

  const startRecording = async () => {
    if (recording || recordingBusy || running) return;
    try {
      getExecutionOrder(currentWorkflow());
    } catch (error) {
      setStatus('Connect the workflow into one sequence before recording: ' + (error instanceof Error ? error.message : String(error)));
      return;
    }
    setRecordingBusy(true);
    setRecordedActions([]);
    try {
      await window.bas.recorder.start();
      setRecordingTabs(await window.bas.recorder.tabs());
      setRecording(true);
      setStatus('Recording started. Use the tab strip to manage Chromium tabs.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not start browser recording.');
    } finally {
      setRecordingBusy(false);
    }
  };

  const stopRecording = async () => {
    if (!recording || recordingBusy) return;
    setRecordingBusy(true);
    try {
      const actions = await window.bas.recorder.stop();
      setRecordedActions(actions);
      setRecordingTabs([]);
      setRecording(false);
      appendRecordedActions(actions);
      setStatus('Recording stopped. ' + actions.length + ' action(s) added to the workflow.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not stop browser recording.');
    } finally {
      setRecording(false);
      setRecordingBusy(false);
    }
  };

  const openRecorderTab = async () => {
    if (!recording || recordingBusy) return;
    try {
      setRecordingTabs(await window.bas.recorder.newTab());
      setStatus('New browser tab opened.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not open a new browser tab.');
    }
  };

  const activateRecorderTab = async (tabId: string) => {
    try {
      setRecordingTabs(await window.bas.recorder.activateTab(tabId));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not switch browser tabs.');
    }
  };

  const closeRecorderTab = async (tabId: string) => {
    if (recordingTabs.length <= 1) return;
    try {
      setRecordingTabs(await window.bas.recorder.closeTab(tabId));
      setStatus('Browser tab closed.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not close browser tab.');
    }
  };

  const pickSelector = async () => {
    if (!recording || recordingBusy) {
      setStatus('Start browser recording before using the selector picker.');
      return;
    }
    try {
      await window.bas.recorder.pickSelector(String(selected?.data.config.frameSelector ?? ''));
      setStatus('Selector picker active. Click the desired element in Chromium, or press Escape to cancel.');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not start selector picker.');
    }
  };

  const save = async () => {
    try {
      const file = await window.bas.workflows.save(currentWorkflow());
      if (file) setStatus('Saved: ' + file);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not save workflow.');
    }
  };

  const load = async () => {
    try {
      const workflow = await window.bas.workflows.load();
      if (!workflow) return;
      setBase(workflow);
      setName(workflow.name);
      setNodes(fromWorkflow(workflow.nodes));
      setEdges(workflow.edges.map((edge) => ({ ...edge, animated: true, markerEnd: { type: MarkerType.ArrowClosed } })));
      setSelectedId(null);
      setSelectedIds([]);
      setSelectionAnchorId(null);
      setStatus('Loaded: ' + workflow.name);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not load workflow.');
    }
  };

  const run = async (startAtNodeId?: string, endAtNodeId?: string) => {
    if (running || recording || recordingBusy) return;
    setLogs([]);
    setRuntimeVariables((current) => Object.fromEntries((base.variables ?? []).map((variable) => [
      variable.name,
      variable.scope === 'global' && Object.prototype.hasOwnProperty.call(current, variable.name)
        ? current[variable.name] as string | number | boolean | null
        : variable.initialValue
    ])));
    setRunning(true);
    setPaused(false);
    setStatus(startAtNodeId && endAtNodeId === startAtNodeId
      ? 'Running the selected action only...'
      : startAtNodeId ? 'Starting from the selected action...' : 'Starting ' + target + ' runtime...');
    try {
      const started = await window.bas.automation.start(currentWorkflow(), target, startAtNodeId, endAtNodeId);
      if (completedRunIdsRef.current.has(started.runId)) return;
      runIdRef.current = started.runId;
      setRunning(true);
    } catch (error) {
      runIdRef.current = null;
      setRunning(false);
      setPaused(false);
      setStatus(error instanceof Error ? error.message : 'Execution failed to start.');
    }
  };

  const pauseExecution = async () => {
    const runId = runIdRef.current;
    if (!runId || !running || paused) return;
    try {
      await window.bas.automation.pause(runId);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not pause execution.');
    }
  };

  const resumeExecution = async () => {
    const runId = runIdRef.current;
    if (!runId || !running || !paused) return;
    try {
      await window.bas.automation.resume(runId);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not resume execution.');
    }
  };

  const stepExecution = async () => {
    const runId = runIdRef.current;
    if (!runId || !running || !paused) return;
    try {
      await window.bas.automation.step(runId);
      setStatus('Executing one action, then pausing again...');
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not step execution.');
    }
  };

  const stopExecution = async () => {
    const runId = runIdRef.current;
    if (!runId || !running) return;
    try {
      await window.bas.automation.stop(runId);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not stop execution.');
    }
  };

  const configField = selected?.data.action === 'openUrl' ? 'url'
    : selected?.data.action === 'click' || selected?.data.action === 'doubleClick' || selected?.data.action === 'rightClick' || selected?.data.action === 'hover' || selected?.data.action === 'clearField' || selected?.data.action === 'check' || selected?.data.action === 'uncheck' || selected?.data.action === 'uploadFile' || selected?.data.action === 'downloadFile' ? 'selector'
    : selected?.data.action === 'dragDrop' ? 'sourceSelector'
    : selected?.data.action === 'pressKey' ? 'key'
    : selected?.data.action === 'scroll' ? 'direction'
    : selected?.data.action === 'typeText' ? 'selector'
    : selected?.data.action === 'selectOption' ? 'selector'
    : selected?.data.action === 'newTab' || selected?.data.action === 'switchTab' || selected?.data.action === 'closeTab' ? 'tabName'
    : selected?.data.action === 'wait' ? 'durationMs'
    : selected?.data.action === 'waitForLoadState' ? 'state'
    : selected?.data.action === 'waitForElement' ? 'selector'
    : selected?.data.action === 'waitForUrl' ? 'urlPattern'
    : selected?.data.action === 'waitForNavigation' ? 'state'
    : selected?.data.action === 'waitForPopup' ? 'tabName'
    : selected?.data.action === 'log' ? 'message' : null;
  const secondaryField = selected?.data.action === 'typeText' ? 'text'
    : selected?.data.action === 'selectOption' ? 'value'
    : selected?.data.action === 'newTab' ? 'url'
    : selected?.data.action === 'dragDrop' ? 'targetSelector'
    : selected?.data.action === 'scroll' ? 'distancePx'
    : selected?.data.action === 'waitForElement' ? 'state'
    : selected?.data.action === 'waitForPopup' ? 'state'
    : selected?.data.action === 'uploadFile' ? 'filePath'
    : selected?.data.action === 'downloadFile' ? 'savePath' : null;
  const selectedVariableName = selected?.data.action === 'setVariable' ? String(selected.data.config.variableName ?? '') : '';
  const selectedVariable = (base.variables ?? []).find((variable) => variable.name === selectedVariableName);
  const supportsTimeout = selected ? TIMED_ACTIONS.includes(selected.data.action) : false;
  const supportsRetries = selected ? RETRYABLE_ACTIONS.includes(selected.data.action) : false;

  useEffect(() => {
    const handleScenarioShortcut = (event: KeyboardEvent) => {
      if (editorView !== 'scenario' || running || recording || recordingBusy) return;
      const targetElement = event.target;
      if (targetElement instanceof HTMLElement && (
        targetElement.isContentEditable
        || targetElement.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')
      )) return;

      const key = event.key.toLowerCase();
      const modifier = event.ctrlKey || event.metaKey;
      const selectedSet = new Set(selectedIds.length > 0 ? selectedIds : selectedId ? [selectedId] : []);
      const selectedActions = scenarioNodes.filter((node) => selectedSet.has(node.id) && node.data.action !== 'start');
      if (modifier && key === 'c' && selectedActions.length > 0) {
        event.preventDefault();
        copyScenarioNodes();
        return;
      }
      if (modifier && key === 'v' && clipboardNodes.length > 0) {
        event.preventDefault();
        pasteScenarioNodes();
        return;
      }
      if (modifier && key === 'd' && selectedActions.length > 0) {
        event.preventDefault();
        duplicateSelectedScenarioNodes();
        return;
      }
      if ((key === 'delete' || key === 'backspace') && selectedActions.length > 0) {
        event.preventDefault();
        deleteSelectedScenarioNodes();
        return;
      }
      if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown') && selectedActions.length > 0) {
        event.preventDefault();
        moveSelectedScenarioNodes(event.key === 'ArrowUp' ? -1 : 1);
      }
    };

    window.addEventListener('keydown', handleScenarioShortcut);
    return () => window.removeEventListener('keydown', handleScenarioShortcut);
  });

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><span className="brand-icon"><Workflow size={19} /></span><b>BAS Studio</b><small> BROWSER AUTOMATION</small></div>
        <div className="workflow-name"><span>Workflows /</span><input value={name} onChange={(event) => setName(event.target.value)} /></div>
        <div className="toolbar-actions">
          {recording
            ? <button className="record-stop" onClick={() => void stopRecording()} disabled={recordingBusy}><Square size={13} fill="currentColor" /> Stop · {recordedActions.length}</button>
            : <button className="record-start" onClick={() => void startRecording()} disabled={recordingBusy || running}><CircleDot size={14} /> {recordingBusy ? 'Starting...' : 'Record'}</button>}

          <select value={target} onChange={(event) => setTarget(event.target.value as ExecutionTarget)}>
            <option value="local">Local runtime</option>
            <option value="cloud">Cloud runtime (Phase 2)</option>
          </select>
          <button className="secondary" onClick={load}><FolderOpen size={15} /> Open</button>
          <button className="secondary" onClick={save}><Save size={15} /> Save</button>
          {running && !paused && <button className="secondary" onClick={() => void pauseExecution()}><Pause size={14} /> Pause</button>}
          {running && paused && <button className="secondary" onClick={() => void resumeExecution()}><Play size={14} /> Resume</button>}
          {running && paused && <button className="secondary" onClick={() => void stepExecution()}><StepForward size={14} /> Step</button>}
          {running && <button className="secondary" onClick={() => void stopExecution()}><Square size={13} /> Stop</button>}
          <button className="run" onClick={() => void run()} disabled={running || recording || recordingBusy}><Play size={14} fill="currentColor" /> {running ? 'Running...' : 'Run workflow'}</button>
        </div>
      </header>

      {recording && (
        <nav className="browser-tabbar" aria-label="Browser tabs">
          <div className="browser-tab-list">
            {recordingTabs.map((tab) => (
              <div className={'browser-tab' + (tab.active ? ' active' : '')} key={tab.id}>
                <button className="browser-tab-select" title={tab.url || tab.name} onClick={() => void activateRecorderTab(tab.id)}>
                  <span className="browser-tab-title">{tab.title.trim() || tab.name}</span>
                  <small>{tab.name}</small>
                </button>
                <button className="browser-tab-close" title="Close tab" aria-label={'Close ' + (tab.title || tab.name)}
                  disabled={recordingTabs.length <= 1} onClick={() => void closeRecorderTab(tab.id)}><X size={12} /></button>
              </div>
            ))}
          </div>
          <button className="browser-tab-add" onClick={() => void openRecorderTab()} disabled={recordingBusy}><Plus size={13} /> New tab</button>
          <span className="browser-tab-count">{recordingTabs.length} TABS</span>
        </nav>
      )}

      <main className="layout">
        <aside className="palette">
          <h3>ACTION LIBRARY</h3>
          <p>CLICK TO ADD</p>
          {actionButtons.map((item) => {
            const Icon = item.icon;
            return <button className="action-button" key={item.action} onClick={() => addAction(item.action)}>
              <span><Icon size={16} /></span>{item.label}<b>+</b>
            </button>;
          })}
          <div className="coming"><Cloud size={15} /><span>Cloud workers and advanced flow control are planned for Phase 2.</span></div>
        </aside>

        <section className="canvas">
          <div className="panel-title">
            <span>{editorView === 'scenario' ? 'SCENARIO EDITOR' : 'WORKFLOW CANVAS'}</span>
            <div className="editor-view-switch">
              <button className={editorView === 'scenario' ? 'active' : ''} onClick={() => setEditorView('scenario')}><ListChecks size={12} /> Scenario</button>
              <button className={editorView === 'flow' ? 'active' : ''} onClick={() => setEditorView('flow')}><Workflow size={12} /> Flow</button>
            </div>
            <small>{nodes.length} ACTIONS · {edges.length} CONNECTIONS</small>
          </div>
          {editorView === 'scenario' ? (
            <div className="scenario-list">
              <div className="scenario-tools">
                <div className="scenario-search">
                  <Search size={13} />
                  <input type="search" aria-label="Search scenario actions" placeholder="Search actions, types or comments..." value={scenarioSearch} onChange={(event) => setScenarioSearch(event.target.value)} />
                </div>
                <span>{clipboardNodes.length > 0 ? clipboardNodes.length + ' copied action(s)' : 'Action clipboard is empty'}</span>
                <button disabled={selectedIds.length === 0 && !selectedId || running || recording || recordingBusy} onClick={() => copyScenarioNodes()}>
                  <ClipboardCopy size={13} /> Copy selection
                </button>
                <button disabled={clipboardNodes.length === 0 || scenarioNodes.length !== nodes.length || running || recording || recordingBusy} onClick={pasteScenarioNodes}>
                  <ClipboardPaste size={13} /> Paste {clipboardNodes.length > 0 ? clipboardNodes.length : ''} action(s) <kbd>Ctrl+V</kbd>
                </button>
              </div>
              {scenarioNodes.length !== nodes.length ? (
                <div className="scenario-invalid">
                  <AlertCircle size={17} />
                  <div><strong>Scenario sequence needs attention</strong><p>Some actions are disconnected or the flow branches. Switch to Flow view to repair the connections before editing this sequence.</p></div>
                  <button onClick={() => setEditorView('flow')}>Open Flow view</button>
                </div>
              ) : scenarioNodes.length === 0 ? (
                <div className="empty">Add an action from the Action Library to start building your scenario.</div>
              ) : visibleScenarioNodes.length === 0 ? (
                <div className="empty">No actions match “{scenarioSearch}”. Try another name, action type or comment.</div>
              ) : (
                scenarioSections.map((section) => (
                  <div className="scenario-section" key={section.key}>
                    {section.groupName && (
                      <div className="scenario-group-header">
                        <button className="scenario-group-toggle" aria-expanded={!collapsedGroups.includes(section.key)} onClick={() => toggleScenarioGroup(section.key)}>
                          {collapsedGroups.includes(section.key) ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                          <strong>{section.groupName}</strong>
                          <small>{section.nodes.length} ACTION{section.nodes.length === 1 ? '' : 'S'}</small>
                        </button>
                        <div className="scenario-group-controls">
                          <button title="Run this group" disabled={running || recording || recordingBusy || scenarioSearch.trim().length > 0 || section.nodes.some((node) => CONTROL_FLOW_ACTIONS.includes(node.data.action))} onClick={() => void run(section.nodes[0].id, section.nodes[section.nodes.length - 1].id)}><Play size={12} /> Run group</button>
                          <button title={section.nodes.filter((node) => !CONTROL_FLOW_MARKERS.includes(node.data.action)).every((node) => node.data.config.enabled === false) ? 'Enable group' : 'Disable group'} disabled={running || recording || recordingBusy || section.nodes.every((node) => CONTROL_FLOW_ACTIONS.includes(node.data.action))} onClick={() => setScenarioGroupEnabled(section.nodes.map((node) => node.id), section.nodes.filter((node) => !CONTROL_FLOW_MARKERS.includes(node.data.action)).every((node) => node.data.config.enabled === false))}>
                            {section.nodes.filter((node) => !CONTROL_FLOW_MARKERS.includes(node.data.action)).every((node) => node.data.config.enabled === false) ? 'Enable all' : 'Disable all'}
                          </button>
                        </div>
                      </div>
                    )}
                    {(!section.groupName || !collapsedGroups.includes(section.key)) && section.visibleNodes.map((node) => {
                      const index = scenarioNodes.findIndex((item) => item.id === node.id);
                      const meta = actionButtons.find((item) => item.action === node.data.action);
                      const Icon = meta?.icon ?? Workflow;
                      return (
                        <div className={'scenario-row' + (selectedIds.includes(node.id) ? ' selected' : '') + (node.data.config.enabled === false ? ' disabled' : '')} key={node.id}>
                          <button className="scenario-row-main" aria-pressed={selectedIds.includes(node.id)} onClick={(event) => selectScenarioNode(node.id, event)}>
                            <span className="scenario-index">{index === 0 ? 'START' : String(index).padStart(2, '0')}</span>
                            <span className="scenario-icon"><Icon size={15} /></span>
                            <span className="scenario-copy">
                              <strong>{node.data.label}{node.data.config.bookmarked === true && <Bookmark size={11} className="scenario-bookmark" fill="currentColor" />}</strong>
                              <small>{meta?.label ?? node.data.action}{node.data.config.enabled === false ? ' · DISABLED' : ''}</small>
                              {typeof node.data.config.comment === 'string' && node.data.config.comment.trim() !== '' && <small className="scenario-comment">{node.data.config.comment}</small>}
                            </span>
                          </button>
                          <div className="scenario-controls">
                            <button title="Run from here" aria-label={'Run workflow from ' + node.data.label} disabled={running || recording || recordingBusy || CONTROL_FLOW_ACTIONS.includes(node.data.action)} onClick={() => void run(node.id)}><Play size={13} /></button>
                            <button title="Run only this action" aria-label={'Run only ' + node.data.label} disabled={running || recording || recordingBusy || node.data.action === 'start' || CONTROL_FLOW_ACTIONS.includes(node.data.action)} onClick={() => void run(node.id, node.id)}><StepForward size={13} /></button>
                            <button title="Move up" aria-label={'Move ' + node.data.label + ' up'} disabled={index <= 1} onClick={() => moveScenarioNode(node.id, -1)}><ChevronUp size={14} /></button>
                            <button title="Move down" aria-label={'Move ' + node.data.label + ' down'} disabled={index === 0 || index >= scenarioNodes.length - 1} onClick={() => moveScenarioNode(node.id, 1)}><ChevronDown size={14} /></button>
                            <button title="Copy action" aria-label={'Copy ' + node.data.label} disabled={index === 0} onClick={() => copyScenarioNodes([node.id])}><ClipboardCopy size={13} /></button>
                            <button title="Duplicate action" aria-label={'Duplicate ' + node.data.label} disabled={index === 0} onClick={() => duplicateScenarioNode(node.id)}><CopyPlus size={13} /></button>
                            <button title="Delete action" aria-label={'Delete ' + node.data.label} disabled={index === 0} onClick={() => deleteScenarioNode(node.id)}><Trash2 size={13} /></button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))
              )}
              <div className="scenario-tip">Click to select one action, Shift+click for a range, or Ctrl+click to add/remove individual actions. Copy, duplicate, delete, move or paste the selected block. New steps are inserted after the selected range.</div>
              <div className="scenario-shortcuts">
                <span><kbd>Ctrl+C</kbd> Copy selection</span><span><kbd>Ctrl+V</kbd> Paste block</span><span><kbd>Ctrl+D</kbd> Duplicate block</span><span><kbd>Delete</kbd> Remove selection</span><span><kbd>Alt+↑/↓</kbd> Move selection</span>
              </div>
            </div>
          ) : (
            <div className="flow-area">
              <ReactFlow
                nodes={nodes} edges={edges} nodeTypes={nodeTypes}
                onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
                onConnect={(connection: Connection) => setEdges((items) => addEdge({
                  ...connection, id: 'edge-' + crypto.randomUUID(), animated: true,
                  markerEnd: { type: MarkerType.ArrowClosed }
                }, items))}
                onNodeClick={(_event, node) => { setSelectedId(node.id); setSelectedIds([node.id]); setSelectionAnchorId(node.id); }}
                onPaneClick={() => { setSelectedId(null); setSelectedIds([]); setSelectionAnchorId(null); }}
                fitView fitViewOptions={{ padding: 0.25 }}
                deleteKeyCode={['Backspace', 'Delete']}
                defaultEdgeOptions={{ animated: true, style: { stroke: '#6f91ca', strokeWidth: 1.7 } }}
                proOptions={{ hideAttribution: true }}
              >
                <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="#26334c" />
                <Controls />
                <MiniMap pannable zoomable />
              </ReactFlow>
            </div>
          )}
        </section>

        <aside className="inspector">
          <div className="panel-title">PROPERTIES</div>
          {!selected ? (
            <div className="properties">
              <div className="properties-section-title">WORKFLOW SETTINGS</div>
              <label>Workflow timeout (seconds)
                <input
                  type="number"
                  min={0}
                  max={WORKFLOW_TIMEOUT_MAX_MS / 1000}
                  step={1}
                  disabled={running}
                  value={String(Math.floor((base.execution?.timeoutMs ?? 0) / 1000))}
                  onChange={(event) => updateWorkflowExecution('timeoutMs', Math.max(0, Math.min(WORKFLOW_TIMEOUT_MAX_MS, Number(event.target.value) * 1000)))}
                />
              </label>
              <label>Default action failure
                <select
                  disabled={running}
                  value={base.execution?.failureMode ?? 'stop'}
                  onChange={(event) => updateWorkflowExecution('failureMode', event.target.value)}
                >
                  <option value="stop">Stop workflow</option>
                  <option value="continue">Continue to next action</option>
                </select>
              </label>
              <div className="hint">Set timeout to 0 for no workflow deadline. A deadline closes the active browser context. Failure policy applies after safe retries are exhausted; individual actions can override it.</div>
              <div className="properties-section-title">WORKFLOW VARIABLES</div>
              <div className="hint">Create typed variables and organize them into groups. Workflow variables reset to their initial values on each run. Global variables are shared by name across workflows until BAS Studio closes; their initial value is used only the first time. Concurrent workflows cannot use the same global variable at once.</div>
              <button type="button" className="variable-add" disabled={running} onClick={addWorkflowVariable}><Plus size={13} /> Add variable</button>
              {groupedWorkflowVariables.map(([groupName, groupVariables]) => (
                <div className="variable-group" key={groupName}>
                  <div className="variable-group-heading">{groupName}</div>
                  {groupVariables.map((variable) => (
                    <div className="variable-card" key={variable.id}>
                      <div className="variable-row">
                        <input aria-label="Variable name" disabled={running} value={variable.name} onChange={(event) => updateWorkflowVariable(variable.id, { name: event.target.value })} />
                        <select aria-label="Variable type" disabled={running} value={variable.type} onChange={(event) => {
                          const type = event.target.value as WorkflowVariableDefinition['type'];
                          updateWorkflowVariable(variable.id, { type, initialValue: type === 'number' ? 0 : type === 'boolean' ? false : '' });
                        }}>
                          <option value="string">String</option><option value="number">Number</option><option value="boolean">Boolean</option>
                        </select>
                        <button type="button" aria-label={'Remove variable ' + variable.name} disabled={running} onClick={() => removeWorkflowVariable(variable.id)}><Trash2 size={13} /></button>
                      </div>
                      <div className="variable-meta-row">
                        <label>Group<input type="text" maxLength={64} disabled={running} placeholder="General" value={variable.group ?? ''} onChange={(event) => updateWorkflowVariable(variable.id, { group: event.target.value })} /></label>
                        <label>Scope<select disabled={running} value={variable.scope ?? 'workflow'} onChange={(event) => updateWorkflowVariable(variable.id, { scope: event.target.value as WorkflowVariableDefinition['scope'] })}>
                          <option value="workflow">Workflow</option><option value="global">Global (session)</option>
                        </select></label>
                      </div>
                      <label>Initial value
                        {variable.type === 'boolean'
                          ? <select disabled={running} value={String(variable.initialValue)} onChange={(event) => updateWorkflowVariable(variable.id, { initialValue: event.target.value === 'true' })}><option value="true">True</option><option value="false">False</option></select>
                          : <input disabled={running} type={variable.type === 'number' ? 'number' : 'text'} step={variable.type === 'number' ? 'any' : undefined} value={String(variable.initialValue)} onChange={(event) => updateWorkflowVariable(variable.id, { initialValue: variable.type === 'number' ? Number(event.target.value) : event.target.value })} />}
                      </label>
                    </div>
                  ))}
                </div>
              ))}
              {(base.variables ?? []).length === 0 && <div className="field-hint">No variables created yet.</div>}

              <div className="properties-section-title">WORKFLOW FUNCTIONS</div>
              <div className="hint">Create reusable, pure functions with typed parameters, ordered local variables and a typed return expression. A function can access only its own parameters and local variables, not workflow/global variables. Call it from any expression using its name, for example <code>customFunction1(5)</code>.</div>
              <button type="button" className="variable-add" disabled={running} onClick={addWorkflowFunction}><Plus size={13} /> Add function</button>
              {(base.functions ?? []).map((definition) => (
                <details className="workflow-function-card" key={definition.id}>
                  <summary>{definition.name} · returns {definition.returnType}</summary>
                  <div className="workflow-function-content">
                    <label>Function name
                      <input disabled={running} value={definition.name} onChange={(event) => updateWorkflowFunction(definition.id, { name: event.target.value })} />
                    </label>
                    <label>Return type
                      <select disabled={running} value={definition.returnType} onChange={(event) => updateWorkflowFunction(definition.id, { returnType: event.target.value as WorkflowFunctionDefinition['returnType'] })}>
                        <option value="string">String</option><option value="number">Number</option><option value="boolean">Boolean</option>
                      </select>
                    </label>
                    <div className="workflow-function-subtitle">PARAMETERS</div>
                    {(definition.parameters ?? []).map((parameter) => (
                      <div className="workflow-function-variable" key={parameter.id}>
                        <input aria-label="Parameter name" disabled={running} value={parameter.name} onChange={(event) => updateFunctionParameter(definition.id, parameter.id, { name: event.target.value })} />
                        <select aria-label="Parameter type" disabled={running} value={parameter.type} onChange={(event) => updateFunctionParameter(definition.id, parameter.id, { type: event.target.value as WorkflowFunctionParameterDefinition['type'] })}>
                          <option value="string">String</option><option value="number">Number</option><option value="boolean">Boolean</option>
                        </select>
                        <button type="button" aria-label={'Remove parameter ' + parameter.name} disabled={running} onClick={() => removeFunctionParameter(definition.id, parameter.id)}><Trash2 size={12} /></button>
                      </div>
                    ))}
                    <button type="button" className="variable-add" disabled={running || definition.parameters.length >= 20} onClick={() => addFunctionParameter(definition.id)}><Plus size={12} /> Add parameter</button>
                    <div className="workflow-function-subtitle">LOCAL VARIABLES</div>
                    {(definition.localVariables ?? []).map((local) => (
                      <div className="workflow-function-local" key={local.id}>
                        <div className="workflow-function-variable">
                          <input aria-label="Local variable name" disabled={running} value={local.name} onChange={(event) => updateFunctionLocalVariable(definition.id, local.id, { name: event.target.value })} />
                          <select aria-label="Local variable type" disabled={running} value={local.type} onChange={(event) => updateFunctionLocalVariable(definition.id, local.id, { type: event.target.value as WorkflowFunctionLocalVariableDefinition['type'] })}>
                            <option value="string">String</option><option value="number">Number</option><option value="boolean">Boolean</option>
                          </select>
                          <button type="button" aria-label={'Remove local variable ' + local.name} disabled={running} onClick={() => removeFunctionLocalVariable(definition.id, local.id)}><Trash2 size={12} /></button>
                        </div>
                        <label>Expression
                          <textarea rows={2} spellCheck={false} disabled={running} value={local.expression} onChange={(event) => updateFunctionLocalVariable(definition.id, local.id, { expression: event.target.value })} />
                        </label>
                      </div>
                    ))}
                    <button type="button" className="variable-add" disabled={running || (definition.localVariables ?? []).length >= 20} onClick={() => addFunctionLocalVariable(definition.id)}><Plus size={12} /> Add local variable</button>
                    <label>Return expression
                      <textarea rows={3} spellCheck={false} disabled={running} value={definition.returnExpression} onChange={(event) => updateWorkflowFunction(definition.id, { returnExpression: event.target.value })} />
                    </label>
                    <div className="hint">Local expressions run from top to bottom. Each parameter, local value and final result must match its declared type. Other workflow functions can be called here; recursive calls are blocked.</div>
                    <button type="button" className="workflow-function-remove" disabled={running} onClick={() => removeWorkflowFunction(definition.id)}><Trash2 size={12} /> Remove function</button>
                  </div>
                </details>
              ))}
              {(base.functions ?? []).length === 0 && <div className="field-hint">No reusable functions created yet.</div>}

            </div>
          ) : (
            <div className="properties">
              <label>Node name<input value={selected.data.label} onChange={(event) => updateSelected('label', event.target.value)} /></label>
              <label>Action type<div className="readonly">{selected.data.action}</div></label>
              <label>Action comment<textarea rows={3} placeholder="Add a note about what this action does..." value={String(selected.data.config.comment ?? '')} onChange={(event) => updateSelected('comment', event.target.value)} /></label>
              {selected.data.action !== 'start' && <label>Action group
                <input type="text" maxLength={64} placeholder="e.g. Login or Checkout" value={String(selected.data.config.groupName ?? '')} onChange={(event) => updateSelected('groupName', event.target.value)} />
                <span className="field-hint">Use the same group name on adjacent actions to create a collapsible section.</span>
              </label>}
              <label className="toggle-row">
                <span>Bookmark this action</span>
                <input type="checkbox" checked={selected.data.config.bookmarked === true} onChange={(event) => updateSelected('bookmarked', event.target.checked)} />
              </label>
              {selected.data.action !== 'setVariable' && <div className="hint">Dynamic text is supported in text fields: use <code>{'{{variableName}}'}</code> or <code>{'{{expression}}'}</code>. Expressions support arithmetic, comparisons and boolean operators; they do not execute JavaScript.</div>}
              {['if', 'switch', 'case'].includes(selected.data.action) && <>
                <label>{selected.data.action === 'if' ? 'Condition expression' : selected.data.action === 'switch' ? 'Switch expression' : 'Case match expression'}
                  <textarea rows={3} spellCheck={false} placeholder={selected.data.action === 'if' ? 'total >= minimum && isActive' : selected.data.action === 'switch' ? 'status' : "'approved'"} value={String(selected.data.config.expression ?? '')} onChange={(event) => updateSelected('expression', event.target.value)} />
                </label>
                <div className="hint">Use workflow variables, operators and the allowlisted built-in expression helpers. If uses Else and End If markers. Switch compares each Case expression by exact value and type; each Case is a separate branch with no fall-through.</div>
                {renderExpressionBuilder('expression')}
              </>}
              {['for', 'forEach'].includes(selected.data.action) && <>
                <label>Loop variable
                  <select value={String(selected.data.config.variableName ?? '')} onChange={(event) => updateSelected('variableName', event.target.value)}>
                    <option value="">Choose a variable</option>
                    {(base.variables ?? []).filter((variable) => selected.data.action !== 'for' || variable.type === 'number').map((variable) => <option key={variable.id} value={variable.name}>{variable.name} · {variable.type}</option>)}
                  </select>
                </label>
                {selected.data.action === 'for' ? <>
                  <label>Start expression<textarea rows={2} spellCheck={false} value={String(selected.data.config.startExpression ?? '0')} onChange={(event) => updateSelected('startExpression', event.target.value)} /></label>
                  {renderExpressionBuilder('startExpression')}
                  <label>End expression (inclusive)<textarea rows={2} spellCheck={false} value={String(selected.data.config.endExpression ?? '4')} onChange={(event) => updateSelected('endExpression', event.target.value)} /></label>
                  {renderExpressionBuilder('endExpression')}
                  <label>Step expression<textarea rows={2} spellCheck={false} value={String(selected.data.config.stepExpression ?? '1')} onChange={(event) => updateSelected('stepExpression', event.target.value)} /></label>
                  {renderExpressionBuilder('stepExpression')}
                  <div className="hint">Runs from Start through End, inclusive. Use a positive step to count up or a negative step to count down. The counter must be a Number variable and the step cannot be zero.</div>
                </> : <>
                  <label>Items expression (JSON array text)
                    <textarea rows={3} spellCheck={false} placeholder={"'[\"red\", \"green\", \"blue\"]'"} value={String(selected.data.config.itemsExpression ?? "'[\"one\", \"two\"]'")} onChange={(event) => updateSelected('itemsExpression', event.target.value)} />
                  </label>
                  <div className="hint">The expression must return JSON array text containing primitive values, for example <code>{'\'["red", "green"]\''}</code>. Each item is assigned to the selected workflow variable.</div>
                  {renderExpressionBuilder('itemsExpression')}
                </>}
              </>}
              {selected.data.action === 'while' && <>
                <label>While condition expression<textarea rows={3} spellCheck={false} placeholder="counter < 10" value={String(selected.data.config.conditionExpression ?? 'false')} onChange={(event) => updateSelected('conditionExpression', event.target.value)} /></label>
                <div className="hint">The condition is checked before the first iteration and again at each End Loop. Update the variables used by the condition inside the loop.</div>
                {renderExpressionBuilder('conditionExpression')}
              </>}
              {selected.data.action === 'try' && <>
                <label>Error message variable (optional)
                  <select value={String(selected.data.config.errorVariableName ?? '')} onChange={(event) => updateSelected('errorVariableName', event.target.value)}>
                    <option value="">Do not store error message</option>
                    {(base.variables ?? []).filter((variable) => variable.type === 'string').map((variable) => <option key={variable.id} value={variable.name}>{variable.name}</option>)}
                  </select>
                </label>
                <div className="hint">Place actions that may fail between Try and Catch. If an action fails, execution jumps to Catch. The optional String variable receives the error message.</div>
              </>}
              {selected.data.action === 'catch' && <div className="hint">Catch runs only when an action in the matching Try block fails. If the Try block succeeds, this section is skipped.</div>}
              {selected.data.action === 'finally' && <div className="hint">Finally runs after the Try/Catch path, whether the Try block succeeds or fails. It also runs before Break or Continue exits a surrounding loop.</div>}
              {['else', 'endIf', 'defaultCase', 'endSwitch', 'endLoop', 'endTry'].includes(selected.data.action) && <div className="hint">This is a structural control-flow marker. Keep it paired with its matching If, Switch, Loop or Try block and do not disable or run it by itself.</div>}
              {['break', 'continue'].includes(selected.data.action) && <div className="hint">This action must be placed inside a loop. Break exits the innermost loop; Continue skips to its next iteration. Any enclosing Finally blocks run before control leaves the Try block.</div>}
              {['if', 'while'].includes(selected.data.action) && <div className="condition-builder">
                <div className="condition-builder-title">VISUAL CONDITION BUILDER</div>
                {(base.variables ?? []).length > 0 ? <>
                  <label>Variable
                    <select value={conditionBuilderSelectedVariable?.name ?? ''} onChange={(event) => {
                      setConditionBuilderVariable(event.target.value);
                      setConditionBuilderOperator('==');
                      const nextVariable = (base.variables ?? []).find((variable) => variable.name === event.target.value);
                      if (nextVariable) setConditionBuilderValue(String(nextVariable.initialValue));
                    }}>
                      {(base.variables ?? []).map((variable) => <option key={variable.id} value={variable.name}>{variable.name} · {variable.type}</option>)}
                    </select>
                  </label>
                  <div className="condition-builder-row">
                    <label>Operator
                      <select value={conditionBuilderOperator} onChange={(event) => setConditionBuilderOperator(event.target.value)}>
                        <option value="==">equals</option><option value="!=">does not equal</option>
                        {conditionBuilderSelectedVariable?.type !== 'boolean' && <><option value=">">greater than</option><option value=">=">greater or equal</option><option value="<">less than</option><option value="<=">less or equal</option></>}
                      </select>
                    </label>
                    <label>Value
                      {conditionBuilderSelectedVariable?.type === 'boolean'
                        ? <select value={conditionBuilderValue === 'false' ? 'false' : 'true'} onChange={(event) => setConditionBuilderValue(event.target.value)}><option value="true">True</option><option value="false">False</option></select>
                        : <input type={conditionBuilderSelectedVariable?.type === 'number' ? 'number' : 'text'} step={conditionBuilderSelectedVariable?.type === 'number' ? 'any' : undefined} value={conditionBuilderValue} onChange={(event) => setConditionBuilderValue(event.target.value)} />}
                    </label>
                  </div>
                  <div className="condition-builder-row">
                    <label>Combine with
                      <select value={conditionBuilderJoin} onChange={(event) => setConditionBuilderJoin(event.target.value)}><option value="&&">AND</option><option value="||">OR</option></select>
                    </label>
                    <button type="button" className="variable-add" onClick={appendConditionFromBuilder}>Add condition</button>
                  </div>
                </> : <div className="hint">Create a workflow variable before building a condition. <button type="button" className="inline-add-variable" onClick={addWorkflowVariable}><Plus size={12} /> Add variable</button></div>}
                <div className="hint">Builds a safe comparison using a workflow variable. You can combine multiple conditions with AND or OR.</div>
              </div>}
              {['if', 'switch', 'case', 'setVariable', 'for', 'forEach', 'while'].includes(selected.data.action) && <details className="expression-functions">
                <summary>Built-in expression helpers ({EXPRESSION_FUNCTIONS.length})</summary>
                <div className="expression-function-list">
                  {['String', 'Number', 'Date', 'Array / JSON', 'Conversion'].map((category) => (
                    <div className="expression-function-group" key={category}>
                      <div className="expression-function-category">{category}</div>
                      {EXPRESSION_FUNCTIONS.filter((helper) => helper.category === category).map((helper) => (
                        <div className="expression-function" key={helper.name}>
                          <code>{helper.signature}</code><span>{helper.description}</span>
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              </details>}
              {selected.data.action === 'setVariable' && <>
                <label>Variable to update
                  <select value={String(selected.data.config.variableName ?? '')} onChange={(event) => {
                    const variable = (base.variables ?? []).find((item) => item.name === event.target.value);
                    updateSelected('variableName', event.target.value);
                    if (variable) updateSelected('value', variable.initialValue);
                  }}>
                    <option value="">Choose a variable</option>
                    {(base.variables ?? []).map((variable) => <option key={variable.id} value={variable.name}>{variable.name} · {variable.type}</option>)}
                  </select>
                </label>
                {(base.variables ?? []).length === 0 && <div className="hint">Create a workflow variable before configuring this action. <button type="button" className="inline-add-variable" onClick={addWorkflowVariable}><Plus size={12} /> Add variable</button></div>}
                <label>Value source
                  <select value={String(selected.data.config.valueMode ?? 'literal')} onChange={(event) => updateSelected('valueMode', event.target.value)}>
                    <option value="literal">Literal value</option><option value="expression">Expression</option>
                  </select>
                </label>
                {selected.data.config.valueMode === 'expression'
                  ? <label>Expression
                    <textarea rows={3} spellCheck={false} placeholder="price * quantity + tax" value={String(selected.data.config.expression ?? '')} onChange={(event) => updateSelected('expression', event.target.value)} />
                  </label>
                  : selectedVariable?.type === 'number'
                    ? <label>Number value
                      <input type="number" step="any" value={String(selected.data.config.value ?? selectedVariable.initialValue)} onChange={(event) => updateSelected('value', Number(event.target.value))} />
                    </label>
                    : selectedVariable?.type === 'boolean'
                      ? <label>Boolean value
                        <select value={String(selected.data.config.value ?? selectedVariable.initialValue)} onChange={(event) => updateSelected('value', event.target.value === 'true')}><option value="true">True</option><option value="false">False</option></select>
                      </label>
                      : selectedVariable && <label>Text value
                        <input type="text" value={String(selected.data.config.value ?? '')} onChange={(event) => updateSelected('value', event.target.value)} />
                      </label>}
                <div className="hint">Use variables by name, e.g. <code>price * quantity</code>. Supported operators: +, -, *, /, %, comparisons, &&, || and !. Only allowlisted built-in functions are available; arbitrary JavaScript is never evaluated.</div>
                {selected.data.config.valueMode === 'expression' && renderExpressionBuilder('expression')}
              </>}
              {selected.data.action === 'listenForDialog' && <>
                <label>Dialog type
                  <select value={String(selected.data.config.dialogType ?? 'any')} onChange={(event) => updateSelected('dialogType', event.target.value)}>
                    <option value="any">Any dialog</option><option value="alert">Alert</option><option value="confirm">Confirm</option><option value="prompt">Prompt</option><option value="beforeunload">Before unload</option>
                  </select>
                </label>
                <label>Dialog response
                  <select value={String(selected.data.config.dialogAction ?? 'accept')} onChange={(event) => updateSelected('dialogAction', event.target.value)}>
                    <option value="accept">Accept</option><option value="dismiss">Dismiss</option><option value="prompt">Accept prompt with text</option>
                  </select>
                </label>
                {selected.data.config.dialogAction === 'prompt' && <label>Prompt response
                  <input type="text" value={String(selected.data.config.dialogPromptText ?? '')} onChange={(event) => updateSelected('dialogPromptText', event.target.value)} />
                </label>}
                <div className="hint">Registers a persistent listener on the currently active tab. Add it before the action that opens a dialog. It remains active until replaced or the workflow ends. Dialogs of a different selected type are dismissed automatically so they cannot block the browser.</div>
              </>}
              {['click', 'doubleClick', 'rightClick', 'hover', 'dragDrop'].includes(selected.data.action) && <>
                <label>Pointer input mode
                  <select value={String(selected.data.config.inputMode ?? 'locator')} onChange={(event) => updateSelected('inputMode', event.target.value)}>
                    <option value="locator">Locator action (auto-wait)</option>
                    <option value="mouse">Mouse API (coordinates)</option>
                  </select>
                </label>
                <div className="hint">Mouse API scrolls the target into view and sends pointer events at its centre. Locator mode provides Playwright actionability checks and is recommended for most pages.</div>
              </>}
              {selected.data.action === 'typeText' && <>
                <label>Text input mode
                  <select value={String(selected.data.config.inputMode ?? 'fill')} onChange={(event) => updateSelected('inputMode', event.target.value)}>
                    <option value="fill">Fill field (fast)</option>
                    <option value="type">Type sequentially (keyboard events)</option>
                    <option value="insertText">Insert text (without key events)</option>
                  </select>
                </label>
                <div className="hint">Sequential typing emits keyboard events. Insert Text writes into the focused field without keydown/keyup events. Automatic retries are only available for Fill Field mode.</div>
              </>}
              {selected.data.action === 'pressKey' && <>
                <label>Keyboard target
                  <select value={String(selected.data.config.keyboardMode ?? 'page')} onChange={(event) => updateSelected('keyboardMode', event.target.value)}>
                    <option value="page">Currently focused page element</option>
                    <option value="element">CSS selector target</option>
                  </select>
                </label>
                {selected.data.config.keyboardMode === 'element' && <label>Target element CSS selector
                  <input type="text" value={String(selected.data.config.selector ?? '')} onChange={(event) => updateSelected('selector', event.target.value)} />
                </label>}
                <div className="hint">Page mode sends the key to the current focus. Element mode focuses the selected element and sends the key there; it also supports the configured iframe chain.</div>
              </>}
              {selected.data.action === 'click' && <>
                <label>JavaScript dialog handling
                  <select value={String(selected.data.config.dialogAction ?? 'none')} onChange={(event) => updateSelected('dialogAction', event.target.value)}>
                    <option value="none">Default (auto-dismiss)</option>
                    <option value="accept">Accept alert / confirm</option>
                    <option value="dismiss">Dismiss alert / confirm</option>
                    <option value="prompt">Accept prompt with text</option>
                  </select>
                </label>
                {selected.data.config.dialogAction === 'prompt' && <label>Prompt response
                  <input type="text" value={String(selected.data.config.dialogPromptText ?? '')} onChange={(event) => updateSelected('dialogPromptText', event.target.value)} />
                </label>}
                <div className="hint">Handles a JavaScript dialog triggered by this click only. This temporary setting overrides a persistent Listen for Dialog action for this click, then restores that listener.</div>
              </>}
              {(selected.data.action === 'click' || selected.data.action === 'pressKey' || selected.data.action === 'selectOption') && <>
                <label className="toggle-row">
                  <span>Wait for navigation</span>
                  <input type="checkbox" checked={selected.data.config.waitForNavigation === true} onChange={(event) => updateSelected('waitForNavigation', event.target.checked)} />
                </label>
                {selected.data.config.waitForNavigation === true && <label>Navigation wait condition
                  <select value={String(selected.data.config.navigationWaitUntil ?? 'domcontentloaded')} onChange={(event) => updateSelected('navigationWaitUntil', event.target.value)}>
                    <option value="domcontentloaded">DOM content loaded</option>
                    <option value="load">Load</option>
                    <option value="networkidle">Network idle</option>
                  </select>
                </label>}
                <div className="hint">When enabled, this action waits for a full-page or same-document navigation and records the response status when available. It fails if no navigation occurs before the action timeout.</div>
              </>}
              {selected && ['click', 'doubleClick', 'rightClick', 'hover', 'clearField', 'check', 'uncheck', 'uploadFile', 'downloadFile', 'dragDrop', 'typeText', 'selectOption', 'waitForElement', 'pressKey'].includes(selected.data.action) && (selected.data.action !== 'pressKey' || selected.data.config.keyboardMode === 'element') && <label>Frame selector chain (optional)
                <input type="text" maxLength={512} placeholder="iframe[name='outer'] || iframe[name='inner']" value={String(selected.data.config.frameSelector ?? '')} onChange={(event) => updateSelected('frameSelector', event.target.value)} />
                <span className="field-hint">Leave blank for the main page. Enter an iframe CSS selector to target elements inside that frame.</span>
              </label>}
              {configField && <label>{configField === 'url' ? 'Website URL' : configField === 'selector' ? 'CSS selector' : configField === 'sourceSelector' ? 'Source CSS selector' : configField === 'key' ? 'Key to press' : configField === 'direction' ? 'Scroll direction' : configField === 'urlPattern' ? 'URL pattern (glob)' : configField === 'tabName' ? 'Tab name' : configField === 'durationMs' ? 'Duration (ms)' : configField === 'state' ? 'Wait until' : 'Log message'}
                {configField === 'message' ? <textarea value={String(selected.data.config[configField] ?? '')} onChange={(event) => updateSelected(configField, event.target.value)} />
                  : configField === 'state' ? <select value={String(selected.data.config.state ?? 'load')} onChange={(event) => updateSelected('state', event.target.value)}>
                    <option value="domcontentloaded">DOM content loaded</option>
                    <option value="load">Load</option>
                    <option value="networkidle">Network idle</option>
                  </select>
                  : configField === 'direction' ? <select value={String(selected.data.config.direction ?? 'down')} onChange={(event) => updateSelected('direction', event.target.value)}>
                    <option value="down">Down</option><option value="up">Up</option><option value="left">Left</option><option value="right">Right</option>
                  </select>
                  : configField === 'sourceSelector' || configField === 'selector' ? <div className="selector-field-row">
                    <input type="text" value={String(selected.data.config[configField] ?? '')} onChange={(event) => updateSelected(configField, event.target.value)} />
                    <button type="button" className="pick-selector-button" onClick={() => void pickSelector()} disabled={!recording || recordingBusy} title={String(selected.data.config.frameSelector ?? '').trim() ? 'Pick a selector inside the configured iframe chain' : 'Pick a selector from the recorded page'}>Pick</button>
                  </div>
                  : <input type={configField === 'durationMs' ? 'number' : 'text'} value={String(selected.data.config[configField] ?? '')}
                    onChange={(event) => updateSelected(configField, configField === 'durationMs' ? Number(event.target.value) : event.target.value)} />}
              </label>}
              {secondaryField && <label>{selected?.data.action === 'selectOption' ? 'Option value' : selected?.data.action === 'newTab' ? 'Initial URL (optional)' : selected?.data.action === 'dragDrop' ? 'Drop target CSS selector' : selected?.data.action === 'scroll' ? 'Scroll distance (px)' : selected?.data.action === 'waitForPopup' ? 'Popup readiness condition' : selected?.data.action === 'uploadFile' ? 'Local file to upload' : selected?.data.action === 'downloadFile' ? 'Download destination' : 'Text to enter'}
                {selected?.data.action === 'newTab'
                  ? <input type="url" placeholder="https://example.com" value={String(selected.data.config[secondaryField] ?? '')} onChange={(event) => updateSelected(secondaryField, event.target.value)} />
                  : selected?.data.action === 'waitForPopup'
                    ? <select value={String(selected.data.config.state ?? 'domcontentloaded')} onChange={(event) => updateSelected('state', event.target.value)}>
                      <option value="domcontentloaded">DOM content loaded</option><option value="load">Load</option><option value="networkidle">Network idle</option>
                    </select>
                    : selected?.data.action === 'waitForElement'
                      ? <select value={String(selected.data.config.state ?? 'visible')} onChange={(event) => updateSelected('state', event.target.value)}>
                        <option value="visible">Visible</option><option value="hidden">Hidden</option><option value="attached">Attached</option><option value="detached">Detached</option>
                      </select>
                  : selected?.data.action === 'scroll'
                    ? <input type="number" min={1} max={5000} step={50} value={String(selected.data.config[secondaryField] ?? 600)} onChange={(event) => updateSelected(secondaryField, Number(event.target.value))} />
                    : selected?.data.action === 'dragDrop'
                      ? <input type="text" placeholder=".drop-target" value={String(selected.data.config[secondaryField] ?? '')} onChange={(event) => updateSelected(secondaryField, event.target.value)} />
                      : selected?.data.action === 'uploadFile' || selected?.data.action === 'downloadFile'
                        ? <div className="selector-field-row">
                          <input type="text" readOnly placeholder={selected.data.action === 'uploadFile' ? 'Choose a local file...' : 'Choose a save location...'} value={String(selected.data.config[secondaryField] ?? '')} />
                          <button type="button" className="pick-selector-button" onClick={() => void browseActionFile()}>{selected.data.action === 'uploadFile' ? 'Browse' : 'Save as'}</button>
                        </div>
                        : <textarea value={String(selected.data.config[secondaryField] ?? '')} onChange={(event) => updateSelected(secondaryField, event.target.value)} />}
              </label>}
              {selected.data.action !== 'start' && !CONTROL_FLOW_MARKERS.includes(selected.data.action) && (
                <label className="toggle-row">
                  <span>Enable this action</span>
                  <input type="checkbox" checked={selected.data.config.enabled !== false} onChange={(event) => updateSelected('enabled', event.target.checked)} />
                </label>
              )}
              {selected.data.action !== 'start' && (
                <label>On action failure
                  <select
                    value={String(selected.data.config.onError ?? 'default')}
                    onChange={(event) => updateSelected('onError', event.target.value)}
                  >
                    <option value="default">Use workflow default</option>
                    <option value="stop">Stop workflow</option>
                    <option value="continue">Continue to next action</option>
                  </select>
                </label>
              )}
              {supportsTimeout && (
                <div className="execution-policy">
                  <div className="execution-policy-title">EXECUTION POLICY</div>
                  <label>Action timeout (ms)
                    <input
                      type="number"
                      min={ACTION_TIMEOUT_MIN_MS}
                      max={ACTION_TIMEOUT_MAX_MS}
                      step={100}
                      value={String(selected.data.config.timeoutMs ?? ACTION_TIMEOUT_DEFAULT_MS)}
                      onChange={(event) => updateSelected('timeoutMs', Number(event.target.value))}
                    />
                  </label>
                  {supportsRetries ? (
                    <>
                      <label>Retry count (0–{ACTION_RETRY_MAX})
                        <input
                          type="number"
                          min={0}
                          max={ACTION_RETRY_MAX}
                          step={1}
                          value={String(selected.data.config.retryCount ?? 0)}
                          onChange={(event) => updateSelected('retryCount', Number(event.target.value))}
                        />
                      </label>
                      <div className="hint">Retries are off by default and only run for transient timeout or network failures.</div>
                    </>
                  ) : (
                    <div className="hint">Automatic retries are disabled for this action to avoid repeating a possible side effect.</div>
                  )}
                </div>
              )}
              {(selected.data.action === 'doubleClick' || selected.data.action === 'rightClick' || selected.data.action === 'hover' || selected.data.action === 'clearField' || selected.data.action === 'check' || selected.data.action === 'uncheck' || selected.data.action === 'dragDrop' || selected.data.action === 'pressKey') && <div className="hint">This action can trigger page-side effects and is not automatically retried.</div>}
              {selected.data.action === 'check' && <div className="hint">Checks a checkbox or radio input. The target must be a supported checkbox/radio element.</div>}
              {selected.data.action === 'uncheck' && <div className="hint">Unchecks a checkbox. Radio inputs cannot be unchecked; use another radio option instead.</div>}
              {selected.data.action === 'scroll' && <div className="hint">Scrolls the active page by the selected pixel distance. Positive and negative direction is handled automatically.</div>}
              {selected && ['click', 'doubleClick', 'rightClick', 'hover', 'clearField', 'check', 'uncheck', 'uploadFile', 'downloadFile', 'dragDrop', 'typeText', 'selectOption', 'waitForElement', 'pressKey'].includes(selected.data.action) && (selected.data.action !== 'pressKey' || selected.data.config.keyboardMode === 'element') && String(selected.data.config.frameSelector ?? '').trim() !== '' && <div className="hint">Use one CSS selector for a single iframe, or separate nested iframe selectors with || from outermost to innermost (maximum 8 levels). Example: iframe[name='outer'] || iframe[name='inner']. The selector picker opens inside the configured iframe chain.</div>}
              {selected.data.action === 'waitForElement' && <div className="hint">Waits for an element to become visible, hidden, attached or detached. Supports the optional iframe selector.</div>}
              {selected.data.action === 'uploadFile' && <div className="hint">Uploads the selected local file to a file input. The absolute path is stored in this workflow and may need to be selected again on another PC.</div>}
              {selected.data.action === 'downloadFile' && <div className="hint">Clicks the selected element, waits for a browser download and saves it to the chosen destination. The save path is local to this PC.</div>}
              {selected.data.action === 'waitForUrl' && <div className="hint">Waits until the main page URL matches a Playwright glob pattern, for example https://example.com/**.</div>}
              {selected.data.action === 'waitForNavigation' && <div className="hint">Waits for the next main-frame navigation initiated by the page or an earlier external event. The action records the destination URL and HTTP status when available.</div>}
              {selected.data.action === 'waitForPopup' && <div className="hint">Captures a popup opened by the active tab, including one created by the preceding action, assigns its tab name and switches execution to it. Use Switch Tab later to return.</div>}
              {selected.data.action === 'waitForLoadState' && <div className="hint">Waits for the current page to reach the selected document/network load state. Network idle waits until requests settle.</div>}
              {(selected.data.action === 'reload' || selected.data.action === 'goBack' || selected.data.action === 'goForward') && <div className="hint">Uses the active browser tab and respects the action timeout configured below.</div>}
              {(selected.data.action === 'newTab' || selected.data.action === 'switchTab' || selected.data.action === 'closeTab') && <div className="hint">Use a unique tab name. New Tab creates it; Switch Tab and Close Tab target that same name.</div>}
              {selected.data.action === 'screenshot' && <div className="hint">Full-page PNG will be saved in your Windows Pictures/BAS Studio folder.</div>}
              {selected.data.action === 'start' && <div className="hint">Connect Start to the first action in your workflow.</div>}
            </div>
          )}
        </aside>

        <section className="console">
          <div className="panel-title">EXECUTION LOGS <button onClick={() => setLogs([])}>Clear</button>{paused ? <span className="live">Ⅱ PAUSED</span> : running && <span className="live">● RUNNING</span>}</div>
          {(base.variables ?? []).length > 0 && <div className="console-variable-watch">
            <span className="console-variable-title">VARIABLE WATCH</span>
            <div className="console-variable-list">
              {groupedWorkflowVariables.map(([groupName, groupVariables]) => (
                <div className="console-variable-group" key={'watch-group-' + groupName}>
                  <span className="console-variable-group-title">{groupName}</span>
                  <div className="console-variable-group-items">
                    {groupVariables.map((variable) => {
                      const hasRuntimeValue = Object.prototype.hasOwnProperty.call(runtimeVariables, variable.name);
                      const value = hasRuntimeValue ? runtimeVariables[variable.name] : variable.initialValue;
                      return <div className="console-variable-item" key={'console-watch-' + variable.id}>
                        <span>{variable.name}{variable.scope === 'global' ? ' · Global' : ''}</span><code>{value === null ? 'null' : String(value)}</code>
                      </div>;
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>}
          <div className="log-list">
            {logs.length === 0 ? <div className="empty">Run your workflow to see browser execution output.</div> : logs.map((entry) => (
              <div className={'log ' + entry.level} key={entry.id}>
                {entry.level === 'error' ? <AlertCircle size={13} /> : <CheckCircle2 size={13} />}
                <time>{new Date(entry.timestamp).toLocaleTimeString()}</time><span>{entry.message}</span>
              </div>
            ))}
          </div>
        </section>
      </main>

      <footer><span>● Engine ready</span><span>{status}</span><span>BAS STUDIO · LOCAL ENGINE</span></footer>
    </div>
  );
}
