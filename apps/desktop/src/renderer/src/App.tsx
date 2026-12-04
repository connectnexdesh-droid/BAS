import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ReactFlow,
  addEdge, Background, BackgroundVariant, Controls, MiniMap, MarkerType,
  useEdgesState, useNodesState, type Connection, type Edge, type Node
} from '@xyflow/react';
import { Play, Pause, StepForward, Save, FolderOpen, Workflow, Globe, MousePointer2, Type, Timer, Camera, Terminal, Cloud, CheckCircle2, AlertCircle, X, CircleDot, Square, ListChecks, Plus, ArrowLeftRight, PanelTopClose, ChevronUp, ChevronDown, Copy, CopyPlus, ClipboardCopy, ClipboardPaste, Trash2, Bookmark, Search } from 'lucide-react';
import {
  ACTION_RETRY_MAX, ACTION_TIMEOUT_DEFAULT_MS, ACTION_TIMEOUT_MAX_MS, ACTION_TIMEOUT_MIN_MS,
  RETRYABLE_ACTIONS, TIMED_ACTIONS, WORKFLOW_TIMEOUT_MAX_MS,
  createDefaultWorkflow, createWorkflowNode, getExecutionOrder,
  type ActionType, type ExecutionTarget, type RuntimeLog,
  type WorkflowDefinition, type WorkflowExecutionSettings, type WorkflowNodeDefinition, type RecordedAction, type RecorderTab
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
  { action: 'click', label: 'Click Element', icon: MousePointer2 },
  { action: 'typeText', label: 'Type Text', icon: Type },
  { action: 'selectOption', label: 'Select Option', icon: ListChecks },
  { action: 'newTab', label: 'New Tab', icon: Plus },
  { action: 'switchTab', label: 'Switch Tab', icon: ArrowLeftRight },
  { action: 'closeTab', label: 'Close Tab', icon: PanelTopClose },
  { action: 'wait', label: 'Wait', icon: Timer },
  { action: 'screenshot', label: 'Screenshot', icon: Camera },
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
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const [logs, setLogs] = useState<RuntimeLog[]>([]);
  const [target, setTarget] = useState<ExecutionTarget>('local');
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('Ready to build');
  const [recording, setRecording] = useState(false);
  const [recordingBusy, setRecordingBusy] = useState(false);
  const [recordedActions, setRecordedActions] = useState<RecordedAction[]>([]);
  const [recordingTabs, setRecordingTabs] = useState<RecorderTab[]>([]);
  const [paused, setPaused] = useState(false);
  const [editorView, setEditorView] = useState<'scenario' | 'flow'>('scenario');
  const [clipboardNode, setClipboardNode] = useState<CanvasNode | null>(null);
  const [scenarioSearch, setScenarioSearch] = useState('');
  const runIdRef = useRef<string | null>(null);
  const completedRunIdsRef = useRef(new Set<string>());


  const selected = nodes.find((node) => node.id === selectedId);
  const nodeTypes = useMemo(() => ({}), []);

  useEffect(() => window.bas.automation.onLog((entry) => setLogs((current) => [...current, entry])), []);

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

  useEffect(() => window.bas.recorder.onSelector((selector) => {
    const targetId = selectedIdRef.current;
    if (!targetId) {
      setStatus('Selector captured. Select a workflow node before picking its selector.');
      return;
    }
    setNodes((items) => items.map((node) => node.id === targetId
      ? { ...node, data: { ...node.data, config: { ...node.data.config, selector } } }
      : node));
    setStatus('CSS selector captured and applied to the selected node.');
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

  const moveScenarioNode = (nodeId: string, direction: -1 | 1) => {
    const ordered = [...scenarioNodes];
    const index = ordered.findIndex((node) => node.id === nodeId);
    const nextIndex = index + direction;
    if (index <= 0 || nextIndex <= 0 || nextIndex >= ordered.length) return;
    [ordered[index], ordered[nextIndex]] = [ordered[nextIndex], ordered[index]];
    applyScenarioOrder(ordered);
    setSelectedId(nodeId);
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
    setStatus(source.data.label + ' duplicated');
  };

  const deleteScenarioNode = (nodeId: string) => {
    const source = scenarioNodes.find((node) => node.id === nodeId);
    if (!source || source.data.action === 'start') return;
    applyScenarioOrder(scenarioNodes.filter((node) => node.id !== nodeId));
    if (selectedId === nodeId) setSelectedId(null);
    setStatus(source.data.label + ' deleted');
  };

  const copyScenarioNode = (nodeId: string) => {
    const source = scenarioNodes.find((node) => node.id === nodeId);
    if (!source || source.data.action === 'start') return;
    setClipboardNode({
      ...source,
      position: { ...source.position },
      data: { ...source.data, config: { ...source.data.config } }
    });
    setStatus(source.data.label + ' copied. Paste it with Ctrl+V.');
  };

  const pasteScenarioNode = () => {
    if (!clipboardNode) return;
    if (scenarioNodes.length !== nodes.length) {
      setStatus('Cannot paste into a branched or disconnected workflow. Repair the sequence in Flow view first.');
      return;
    }
    const selectedIndex = scenarioNodes.findIndex((node) => node.id === selectedId);
    const insertAt = selectedIndex >= 0 ? Math.max(1, selectedIndex + 1) : scenarioNodes.length;
    const pasted = cloneCanvasNode(clipboardNode);
    const ordered = [...scenarioNodes];
    ordered.splice(insertAt, 0, pasted);
    applyScenarioOrder(ordered);
    setSelectedId(pasted.id);
    setStatus(clipboardNode.data.label + ' pasted');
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

  const updateWorkflowExecution = (key: 'timeoutMs' | 'failureMode', value: number | string) => {
    setBase((current) => ({
      ...current,
      execution: { ...current.execution, [key]: value } as WorkflowExecutionSettings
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
    setSelectedId(addedNodes[addedNodes.length - 1].id);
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
      await window.bas.recorder.pickSelector();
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
      setStatus('Loaded: ' + workflow.name);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not load workflow.');
    }
  };

  const run = async (startAtNodeId?: string, endAtNodeId?: string) => {
    if (running || recording || recordingBusy) return;
    setLogs([]);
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
    : selected?.data.action === 'click' ? 'selector'
    : selected?.data.action === 'typeText' ? 'selector'
    : selected?.data.action === 'selectOption' ? 'selector'
    : selected?.data.action === 'newTab' || selected?.data.action === 'switchTab' || selected?.data.action === 'closeTab' ? 'tabName'
    : selected?.data.action === 'wait' ? 'durationMs'
    : selected?.data.action === 'log' ? 'message' : null;
  const secondaryField = selected?.data.action === 'typeText' ? 'text'
    : selected?.data.action === 'selectOption' ? 'value'
    : selected?.data.action === 'newTab' ? 'url' : null;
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
      const activeNode = scenarioNodes.find((node) => node.id === selectedId);
      if (modifier && key === 'c' && activeNode && activeNode.data.action !== 'start') {
        event.preventDefault();
        copyScenarioNode(activeNode.id);
        return;
      }
      if (modifier && key === 'v' && clipboardNode) {
        event.preventDefault();
        pasteScenarioNode();
        return;
      }
      if (modifier && key === 'd' && activeNode && activeNode.data.action !== 'start') {
        event.preventDefault();
        duplicateScenarioNode(activeNode.id);
        return;
      }
      if ((key === 'delete' || key === 'backspace') && activeNode && activeNode.data.action !== 'start') {
        event.preventDefault();
        deleteScenarioNode(activeNode.id);
        return;
      }
      if (event.altKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown') && activeNode) {
        event.preventDefault();
        moveScenarioNode(activeNode.id, event.key === 'ArrowUp' ? -1 : 1);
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
                <span>{clipboardNode ? 'Copied: ' + clipboardNode.data.label : 'Action clipboard is empty'}</span>
                <button disabled={!clipboardNode || scenarioNodes.length !== nodes.length || running || recording || recordingBusy} onClick={pasteScenarioNode}>
                  <ClipboardPaste size={13} /> Paste action <kbd>Ctrl+V</kbd>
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
                visibleScenarioNodes.map((node) => {
                  const index = scenarioNodes.findIndex((item) => item.id === node.id);
                  const meta = actionButtons.find((item) => item.action === node.data.action);
                  const Icon = meta?.icon ?? Workflow;
                  return (
                    <div className={'scenario-row' + (selectedId === node.id ? ' selected' : '') + (node.data.config.enabled === false ? ' disabled' : '')} key={node.id}>
                      <button className="scenario-row-main" onClick={() => setSelectedId((current) => current === node.id ? null : node.id)}>
                        <span className="scenario-index">{index === 0 ? 'START' : String(index).padStart(2, '0')}</span>
                        <span className="scenario-icon"><Icon size={15} /></span>
                        <span className="scenario-copy">
                          <strong>{node.data.label}{node.data.config.bookmarked === true && <Bookmark size={11} className="scenario-bookmark" fill="currentColor" />}</strong>
                          <small>{meta?.label ?? node.data.action}{node.data.config.enabled === false ? ' · DISABLED' : ''}</small>
                          {typeof node.data.config.comment === 'string' && node.data.config.comment.trim() !== '' && <small className="scenario-comment">{node.data.config.comment}</small>}
                        </span>
                      </button>
                      <div className="scenario-controls">
                        <button title="Run from here" aria-label={'Run workflow from ' + node.data.label} disabled={running || recording || recordingBusy} onClick={() => void run(node.id)}><Play size={13} /></button>
                        <button title="Run only this action" aria-label={'Run only ' + node.data.label} disabled={running || recording || recordingBusy || node.data.action === 'start'} onClick={() => void run(node.id, node.id)}><StepForward size={13} /></button>
                        <button title="Move up" aria-label={'Move ' + node.data.label + ' up'} disabled={index <= 1} onClick={() => moveScenarioNode(node.id, -1)}><ChevronUp size={14} /></button>
                        <button title="Move down" aria-label={'Move ' + node.data.label + ' down'} disabled={index === 0 || index >= scenarioNodes.length - 1} onClick={() => moveScenarioNode(node.id, 1)}><ChevronDown size={14} /></button>
                        <button title="Copy action" aria-label={'Copy ' + node.data.label} disabled={index === 0} onClick={() => copyScenarioNode(node.id)}><ClipboardCopy size={13} /></button>
                        <button title="Duplicate action" aria-label={'Duplicate ' + node.data.label} disabled={index === 0} onClick={() => duplicateScenarioNode(node.id)}><CopyPlus size={13} /></button>
                        <button title="Delete action" aria-label={'Delete ' + node.data.label} disabled={index === 0} onClick={() => deleteScenarioNode(node.id)}><Trash2 size={13} /></button>
                      </div>
                    </div>
                  );
                })
              )}
              <div className="scenario-tip">Select an action to insert or paste steps immediately after it; click it again to clear selection and append to the end. Run from here or run one action with the play controls.</div>
              <div className="scenario-shortcuts">
                <span><kbd>Ctrl+C</kbd> Copy</span><span><kbd>Ctrl+V</kbd> Paste</span><span><kbd>Ctrl+D</kbd> Duplicate</span><span><kbd>Delete</kbd> Remove</span><span><kbd>Alt+↑/↓</kbd> Reorder</span>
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
                onNodeClick={(_event, node) => setSelectedId(node.id)}
                onPaneClick={() => setSelectedId(null)}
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
            </div>
          ) : (
            <div className="properties">
              <label>Node name<input value={selected.data.label} onChange={(event) => updateSelected('label', event.target.value)} /></label>
              <label>Action type<div className="readonly">{selected.data.action}</div></label>
              <label>Action comment<textarea rows={3} placeholder="Add a note about what this action does..." value={String(selected.data.config.comment ?? '')} onChange={(event) => updateSelected('comment', event.target.value)} /></label>
              <label className="toggle-row">
                <span>Bookmark this action</span>
                <input type="checkbox" checked={selected.data.config.bookmarked === true} onChange={(event) => updateSelected('bookmarked', event.target.checked)} />
              </label>
              {configField && <label>{configField === 'url' ? 'Website URL' : configField === 'selector' ? 'CSS selector' : configField === 'tabName' ? 'Tab name' : configField === 'durationMs' ? 'Duration (ms)' : 'Log message'}
                {configField === 'message' ? <textarea value={String(selected.data.config[configField] ?? '')} onChange={(event) => updateSelected(configField, event.target.value)} />
                  : configField === 'selector' ? <div className="selector-field-row">
                    <input type="text" value={String(selected.data.config[configField] ?? '')} onChange={(event) => updateSelected(configField, event.target.value)} />
                    <button type="button" className="pick-selector-button" onClick={() => void pickSelector()} disabled={!recording || recordingBusy}>Pick</button>
                  </div>
                  : <input type={configField === 'durationMs' ? 'number' : 'text'} value={String(selected.data.config[configField] ?? '')}
                    onChange={(event) => updateSelected(configField, configField === 'durationMs' ? Number(event.target.value) : event.target.value)} />}
              </label>}
              {secondaryField && <label>{selected?.data.action === 'selectOption' ? 'Option value' : selected?.data.action === 'newTab' ? 'Initial URL (optional)' : 'Text to enter'}
                {selected?.data.action === 'newTab'
                  ? <input type="url" placeholder="https://example.com" value={String(selected.data.config[secondaryField] ?? '')} onChange={(event) => updateSelected(secondaryField, event.target.value)} />
                  : <textarea value={String(selected.data.config[secondaryField] ?? '')} onChange={(event) => updateSelected(secondaryField, event.target.value)} />}
              </label>}
              {selected.data.action !== 'start' && (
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
              {(selected.data.action === 'newTab' || selected.data.action === 'switchTab' || selected.data.action === 'closeTab') && <div className="hint">Use a unique tab name. New Tab creates it; Switch Tab and Close Tab target that same name.</div>}
              {selected.data.action === 'screenshot' && <div className="hint">Full-page PNG will be saved in your Windows Pictures/BAS Studio folder.</div>}
              {selected.data.action === 'start' && <div className="hint">Connect Start to the first action in your workflow.</div>}
            </div>
          )}
        </aside>

        <section className="console">
          <div className="panel-title">EXECUTION LOGS <button onClick={() => setLogs([])}>Clear</button>{paused ? <span className="live">Ⅱ PAUSED</span> : running && <span className="live">● RUNNING</span>}</div>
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
