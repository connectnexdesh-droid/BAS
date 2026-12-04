import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ReactFlow,
  addEdge, Background, BackgroundVariant, Controls, MiniMap, MarkerType,
  useEdgesState, useNodesState, type Connection, type Edge, type Node
} from '@xyflow/react';
import { Play, Save, FolderOpen, Workflow, Globe, MousePointer2, Type, Timer, Camera, Terminal, Cloud, CheckCircle2, AlertCircle, Users, X, Trash2, CircleDot, Square, ListChecks, Plus, ArrowLeftRight, PanelTopClose, ShieldCheck, Wifi } from 'lucide-react';
import {
  createDefaultWorkflow, createWorkflowNode, getExecutionOrder,
  type ActionType, type ExecutionTarget, type RuntimeLog,
  type WorkflowDefinition, type WorkflowNodeDefinition, type BrowserProfile, type RecordedAction, type RecorderTab, type ProxyProfileSettings, type ProxySettingsInput, type ProxyTestResult, type ProxyProtocol
} from '@bas/workflow-core';

interface CanvasData extends Record<string, unknown> {
  label: string;
  action: ActionType;
  config: Record<string, string | number | boolean>;
}
type CanvasNode = Node<CanvasData>;

interface ProxyFormState {
  enabled: boolean;
  protocol: ProxyProtocol;
  host: string;
  port: string;
  bypass: string;
  username: string;
  password: string;
  clearCredentials: boolean;
  hasCredentials: boolean;
}

function fromWorkflow(nodes: WorkflowNodeDefinition[]): CanvasNode[] {
  return nodes.map((node) => ({
    id: node.id, type: 'default', position: node.position,
    data: { label: node.data.label, action: node.action, config: { ...node.data.config } }
  }));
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
  const [profiles, setProfiles] = useState<BrowserProfile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState('default');
  const [profileManagerOpen, setProfileManagerOpen] = useState(false);
  const [profileNameDraft, setProfileNameDraft] = useState('');
  const [profileError, setProfileError] = useState('');
  const [profileBusy, setProfileBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordingBusy, setRecordingBusy] = useState(false);
  const [recordedActions, setRecordedActions] = useState<RecordedAction[]>([]);
  const [recordingTabs, setRecordingTabs] = useState<RecorderTab[]>([]);
  const [proxyProfileId, setProxyProfileId] = useState<string | null>(null);
  const [proxyForm, setProxyForm] = useState<ProxyFormState>({
    enabled: false, protocol: 'http', host: '', port: '8080', bypass: '',
    username: '', password: '', clearCredentials: false, hasCredentials: false
  });
  const [proxyError, setProxyError] = useState('');
  const [proxyBusy, setProxyBusy] = useState(false);
  const [proxyTesting, setProxyTesting] = useState(false);
  const [proxyTestResult, setProxyTestResult] = useState<ProxyTestResult | null>(null);

  const selected = nodes.find((node) => node.id === selectedId);
  const nodeTypes = useMemo(() => ({}), []);

  useEffect(() => window.bas.automation.onLog((entry) => setLogs((current) => [...current, entry])), []);

  useEffect(() => {
    let cancelled = false;
    window.bas.profiles.list().then((items) => {
      if (cancelled) return;
      setProfiles(items);
      if (!items.some((item) => item.id === selectedProfileId)) setSelectedProfileId('default');
    }).catch((error) => {
      if (!cancelled) setStatus(error instanceof Error ? error.message : 'Could not load browser profiles.');
    });
    return () => { cancelled = true; };
  }, []);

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
    setNodes((items) => [...items, node]);
    setSelectedId(node.id);
    setStatus(definition.data.label + ' added');
  };

  const updateSelected = (key: string, value: string | number) => {
    if (!selectedId) return;
    setNodes((items) => items.map((node) => {
      if (node.id !== selectedId) return node;
      if (key === 'label') return { ...node, data: { ...node.data, label: String(value) } };
      return { ...node, data: { ...node.data, config: { ...node.data.config, [key]: value } } };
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

    setNodes((items) => [...items, ...addedNodes]);
    setEdges((items) => [...items, ...addedEdges]);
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
      await window.bas.recorder.start(selectedProfileId);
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

  const createProfile = async () => {
    if (profileBusy) return;
    setProfileBusy(true);
    setProfileError('');
    try {
      const created = await window.bas.profiles.create(profileNameDraft);
      setProfiles((items) => [...items, created]);
      setSelectedProfileId(created.id);
      setProfileNameDraft('');
      setStatus('Created browser profile: ' + created.name);
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : 'Could not create browser profile.');
    } finally {
      setProfileBusy(false);
    }
  };

  const deleteProfile = async (profileId: string) => {
    const profile = profiles.find((item) => item.id === profileId);
    if (!profile || profile.id === 'default' || profileBusy) return;
    if (!window.confirm('Delete "' + profile.name + '" and its local browser data? This cannot be undone.')) return;
    setProfileBusy(true);
    setProfileError('');
    try {
      const updated = await window.bas.profiles.delete(profileId);
      setProfiles(updated);
      if (selectedProfileId === profileId) setSelectedProfileId('default');
      setStatus('Deleted browser profile: ' + profile.name);
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : 'Could not delete browser profile.');
    } finally {
      setProfileBusy(false);
    }
  };

  const openProxySettings = async (profileId: string) => {
    setProxyError('');
    setProxyTestResult(null);
    setProxyBusy(true);
    try {
      const settings = await window.bas.profiles.getProxy(profileId);
      setProxyForm({
        enabled: settings.enabled,
        protocol: settings.protocol,
        host: settings.host,
        port: String(settings.port),
        bypass: settings.bypass,
        username: '',
        password: '',
        clearCredentials: false,
        hasCredentials: settings.hasCredentials
      });
      setProxyProfileId(profileId);
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : 'Could not load proxy settings.');
    } finally {
      setProxyBusy(false);
    }
  };

  const proxyPayload = (): ProxySettingsInput => ({
    enabled: proxyForm.enabled,
    protocol: proxyForm.protocol,
    host: proxyForm.host.trim(),
    port: Number(proxyForm.port),
    bypass: proxyForm.bypass.trim(),
    username: proxyForm.username,
    password: proxyForm.password,
    clearCredentials: proxyForm.clearCredentials
  });

  const saveProxy = async () => {
    if (!proxyProfileId || proxyBusy) return;
    setProxyBusy(true);
    setProxyError('');
    setProxyTestResult(null);
    try {
      const saved = await window.bas.profiles.saveProxy(proxyProfileId, proxyPayload());
      setProxyForm((current) => ({
        ...current, enabled: saved.enabled, protocol: saved.protocol, host: saved.host,
        port: String(saved.port), bypass: saved.bypass, username: '', password: '',
        clearCredentials: false, hasCredentials: saved.hasCredentials
      }));
      setStatus('Proxy settings saved for ' + (profiles.find((item) => item.id === proxyProfileId)?.name ?? 'profile') + '.');
    } catch (error) {
      setProxyError(error instanceof Error ? error.message : 'Could not save proxy settings.');
    } finally {
      setProxyBusy(false);
    }
  };

  const testProxy = async () => {
    if (!proxyProfileId || proxyTesting) return;
    setProxyTesting(true);
    setProxyError('');
    setProxyTestResult(null);
    try {
      const result = await window.bas.profiles.testProxy(proxyProfileId, proxyPayload());
      setProxyTestResult(result);
    } catch (error) {
      setProxyError(error instanceof Error ? error.message : 'Could not test the proxy connection.');
    } finally {
      setProxyTesting(false);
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

  const run = async () => {
    if (running || recording || recordingBusy) return;
    setLogs([]);
    setRunning(true);
    setStatus('Starting ' + target + ' runtime...');
    try {
      const result = await window.bas.automation.run(currentWorkflow(), target, selectedProfileId);
      setStatus(result.status === 'completed'
        ? 'Completed: ' + result.executedNodes + ' node(s)'
        : 'Execution failed: ' + (result.error ?? 'Unknown error'));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Execution failed.');
    } finally {
      setRunning(false);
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

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><span className="brand-icon"><Workflow size={19} /></span><b>BAS Studio</b><small> BROWSER AUTOMATION</small></div>
        <div className="workflow-name"><span>Workflows /</span><input value={name} onChange={(event) => setName(event.target.value)} /></div>
        <div className="toolbar-actions">
          {recording
            ? <button className="record-stop" onClick={() => void stopRecording()} disabled={recordingBusy}><Square size={13} fill="currentColor" /> Stop · {recordedActions.length}</button>
            : <button className="record-start" onClick={() => void startRecording()} disabled={recordingBusy || running}><CircleDot size={14} /> {recordingBusy ? 'Starting...' : 'Record'}</button>}
          <div className="profile-picker">
            <span>PROFILE</span>
            <select value={selectedProfileId} onChange={(event) => setSelectedProfileId(event.target.value)} disabled={profiles.length === 0 || recording || running} aria-label="Browser profile">
              {profiles.map((profile) => <option value={profile.id} key={profile.id}>{profile.name}</option>)}
            </select>
            <button className="secondary profile-manage-button" disabled={recording || running} onClick={() => { setProfileError(''); setProfileManagerOpen(true); }}><Users size={14} /> Profiles</button>
          </div>
          <select value={target} onChange={(event) => setTarget(event.target.value as ExecutionTarget)}>
            <option value="local">Local runtime</option>
            <option value="cloud">Cloud runtime (Phase 2)</option>
          </select>
          <button className="secondary" onClick={load}><FolderOpen size={15} /> Open</button>
          <button className="secondary" onClick={save}><Save size={15} /> Save</button>
          <button className="run" onClick={run} disabled={running || recording || recordingBusy}><Play size={14} fill="currentColor" /> {running ? 'Running...' : 'Run workflow'}</button>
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
          <p>DRAG & BUILD</p>
          {actionButtons.map((item) => {
            const Icon = item.icon;
            return <button className="action-button" key={item.action} onClick={() => addAction(item.action)}>
              <span><Icon size={16} /></span>{item.label}<b>+</b>
            </button>;
          })}
          <div className="coming"><Cloud size={15} /><span>Cloud workers and advanced flow control are planned for Phase 2.</span></div>
        </aside>

        <section className="canvas">
          <div className="panel-title"><span>WORKFLOW CANVAS</span><small>{nodes.length} NODES · {edges.length} CONNECTIONS</small></div>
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
        </section>

        <aside className="inspector">
          <div className="panel-title">PROPERTIES</div>
          {!selected ? <div className="empty">Select a node to edit its settings.</div> : (
            <div className="properties">
              <label>Node name<input value={selected.data.label} onChange={(event) => updateSelected('label', event.target.value)} /></label>
              <label>Action type<div className="readonly">{selected.data.action}</div></label>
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
              {(selected.data.action === 'newTab' || selected.data.action === 'switchTab' || selected.data.action === 'closeTab') && <div className="hint">Use a unique tab name. New Tab creates it; Switch Tab and Close Tab target that same name.</div>}
              {selected.data.action === 'screenshot' && <div className="hint">Full-page PNG will be saved in your Windows Pictures/BAS Studio folder.</div>}
              {selected.data.action === 'start' && <div className="hint">Connect Start to the first action in your workflow.</div>}
            </div>
          )}
        </aside>

        <section className="console">
          <div className="panel-title">EXECUTION LOGS <button onClick={() => setLogs([])}>Clear</button>{running && <span className="live">● RUNNING</span>}</div>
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

      {profileManagerOpen && (
        <div className="profile-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setProfileManagerOpen(false); }}>
          <section className="profile-modal" role="dialog" aria-modal="true" aria-labelledby="profile-modal-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className="profile-modal-header">
              <div><h2 id="profile-modal-title">Browser profiles</h2><p>Separate cookies, sessions and browser storage for each profile.</p></div>
              <button className="profile-close-button" onClick={() => setProfileManagerOpen(false)} aria-label="Close profile manager"><X size={17} /></button>
            </div>
            <form className="profile-create-form" onSubmit={(event) => { event.preventDefault(); void createProfile(); }}>
              <label htmlFor="new-profile-name">Create a profile</label>
              <div className="profile-create-row">
                <input id="new-profile-name" value={profileNameDraft} maxLength={40} placeholder="e.g. Work account" onChange={(event) => setProfileNameDraft(event.target.value)} />
                <button className="run" type="submit" disabled={profileBusy || !profileNameDraft.trim()}>Create</button>
              </div>
            </form>
            {profileError && <div className="profile-error">{profileError}</div>}
            <div className="profile-list-heading">SAVED PROFILES <span>{profiles.length}</span></div>
            <div className="profile-list">
              {profiles.map((profile) => (
                <div className={'profile-row' + (selectedProfileId === profile.id ? ' active' : '')} key={profile.id}>
                  <div className="profile-row-copy"><strong>{profile.name}</strong><small>{profile.id === 'default' ? 'Default profile · cannot be deleted' : 'Created ' + new Date(profile.createdAt).toLocaleDateString()}</small></div>
                  <button className="profile-proxy-button" disabled={profileBusy || proxyBusy} onClick={() => void openProxySettings(profile.id)}><ShieldCheck size={12} /> Proxy</button>
                  {selectedProfileId === profile.id
                    ? <span className="profile-active-label">ACTIVE</span>
                    : <button className="profile-use-button" onClick={() => setSelectedProfileId(profile.id)}>Use</button>}
                  {profile.id !== 'default' && <button className="profile-delete-button" disabled={profileBusy} onClick={() => void deleteProfile(profile.id)} aria-label={'Delete ' + profile.name}><Trash2 size={14} /></button>}
                </div>
              ))}
            </div>
            <div className="profile-modal-footer">Profile folders are stored locally in BAS Studio application data. A profile can run one workflow at a time.</div>
          </section>
        </div>
      )}

      {proxyProfileId && (
        <div className="proxy-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !proxyBusy && !proxyTesting) setProxyProfileId(null); }}>
          <section className="proxy-modal" role="dialog" aria-modal="true" aria-labelledby="proxy-modal-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className="proxy-modal-header">
              <div><h2 id="proxy-modal-title">Proxy settings</h2><p>{profiles.find((item) => item.id === proxyProfileId)?.name ?? 'Browser profile'} · Applied to recording and local automation</p></div>
              <button className="profile-close-button" onClick={() => setProxyProfileId(null)} aria-label="Close proxy settings" disabled={proxyBusy || proxyTesting}><X size={17} /></button>
            </div>
            <form className="proxy-form" onSubmit={(event) => { event.preventDefault(); void saveProxy(); }}>
              <label className="proxy-enabled-row">
                <input type="checkbox" checked={proxyForm.enabled} onChange={(event) => setProxyForm((current) => ({ ...current, enabled: event.target.checked }))} />
                <span><strong>Enable proxy for this profile</strong><small>When disabled, the browser connects directly.</small></span>
              </label>
              <div className="proxy-fields">
                <label>Protocol
                  <select value={proxyForm.protocol} onChange={(event) => setProxyForm((current) => ({ ...current, protocol: event.target.value as ProxyProtocol }))}>
                    <option value="http">HTTP</option>
                    <option value="https">HTTPS</option>
                    <option value="socks5">SOCKS5</option>
                  </select>
                </label>
                <label>Host / IP
                  <input value={proxyForm.host} maxLength={255} placeholder="proxy.example.com" onChange={(event) => setProxyForm((current) => ({ ...current, host: event.target.value }))} />
                </label>
                <label>Port
                  <input type="number" min="1" max="65535" value={proxyForm.port} onChange={(event) => setProxyForm((current) => ({ ...current, port: event.target.value }))} />
                </label>
                <label>Bypass list
                  <input value={proxyForm.bypass} maxLength={1000} placeholder="localhost, 127.0.0.1" onChange={(event) => setProxyForm((current) => ({ ...current, bypass: event.target.value }))} />
                </label>
                <label>Username
                  <input value={proxyForm.username} autoComplete="off" maxLength={512} placeholder={proxyForm.hasCredentials ? 'Saved securely · leave blank to keep' : 'Optional'} onChange={(event) => setProxyForm((current) => ({ ...current, username: event.target.value, clearCredentials: false }))} />
                </label>
                <label>Password
                  <input type="password" value={proxyForm.password} autoComplete="new-password" maxLength={512} placeholder={proxyForm.hasCredentials ? 'Saved securely · leave blank to keep' : 'Optional'} onChange={(event) => setProxyForm((current) => ({ ...current, password: event.target.value, clearCredentials: false }))} />
                </label>
              </div>
              {proxyForm.hasCredentials && <p className="proxy-secure-note"><ShieldCheck size={13} /> Saved credentials are encrypted with Windows secure storage. Leave both fields blank to keep them.</p>}
              {proxyForm.hasCredentials && <label className="proxy-clear-row"><input type="checkbox" checked={proxyForm.clearCredentials} onChange={(event) => setProxyForm((current) => ({ ...current, clearCredentials: event.target.checked, username: '', password: '' }))} /> Remove saved credentials</label>}
              {proxyError && <div className="profile-error">{proxyError}</div>}
              {proxyTestResult && <div className={'proxy-test-result ' + (proxyTestResult.success ? 'success' : 'failure')}><Wifi size={14} /> {proxyTestResult.message}</div>}
              <div className="proxy-modal-actions">
                <button type="button" className="profile-use-button" onClick={() => void testProxy()} disabled={proxyTesting || proxyBusy}>{proxyTesting ? 'Testing...' : 'Test connection'}</button>
                <button type="submit" className="run" disabled={proxyBusy || proxyTesting}>{proxyBusy ? 'Saving...' : 'Save proxy'}</button>
              </div>
            </form>
            <div className="profile-modal-footer">Credentials are stored in an encrypted application file using the operating system secure-storage service. The renderer never receives saved passwords.</div>
          </section>
        </div>
      )}
      <footer><span>● Engine ready</span><span>{status}</span><span>BAS STUDIO · PHASE 2D</span></footer>
    </div>
  );
}
