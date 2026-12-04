import { useCallback, useEffect, useMemo, useState } from 'react';
import ReactFlow, {
  addEdge, Background, BackgroundVariant, Controls, MiniMap, MarkerType,
  useEdgesState, useNodesState, type Connection, type Edge, type Node
} from '@xyflow/react';
import { Play, Save, FolderOpen, Workflow, Globe, MousePointer2, Type, Timer, Camera, Terminal, Cloud, CheckCircle2, AlertCircle } from 'lucide-react';
import {
  createDefaultWorkflow, createWorkflowNode,
  type ActionType, type ExecutionTarget, type RuntimeLog,
  type WorkflowDefinition, type WorkflowNodeDefinition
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
  const [logs, setLogs] = useState<RuntimeLog[]>([]);
  const [target, setTarget] = useState<ExecutionTarget>('local');
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('Ready to build');

  const selected = nodes.find((node) => node.id === selectedId);
  const nodeTypes = useMemo(() => ({}), []);

  useEffect(() => window.bas.automation.onLog((entry) => setLogs((current) => [...current, entry])), []);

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
    if (running) return;
    setLogs([]);
    setRunning(true);
    setStatus('Starting ' + target + ' runtime...');
    try {
      const result = await window.bas.automation.run(currentWorkflow(), target);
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
    : selected?.data.action === 'wait' ? 'durationMs'
    : selected?.data.action === 'log' ? 'message' : null;
  const secondaryField = selected?.data.action === 'typeText' ? 'text' : null;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><span className="brand-icon"><Workflow size={19} /></span><b>BAS Studio</b><small> BROWSER AUTOMATION</small></div>
        <div className="workflow-name"><span>Workflows /</span><input value={name} onChange={(event) => setName(event.target.value)} /></div>
        <div className="toolbar-actions">
          <select value={target} onChange={(event) => setTarget(event.target.value as ExecutionTarget)}>
            <option value="local">Local runtime</option>
            <option value="cloud">Cloud runtime (Phase 2)</option>
          </select>
          <button className="secondary" onClick={load}><FolderOpen size={15} /> Open</button>
          <button className="secondary" onClick={save}><Save size={15} /> Save</button>
          <button className="run" onClick={run} disabled={running}><Play size={14} fill="currentColor" /> {running ? 'Running...' : 'Run workflow'}</button>
        </div>
      </header>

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
              {configField && <label>{configField === 'url' ? 'Website URL' : configField === 'selector' ? 'CSS selector' : configField === 'durationMs' ? 'Duration (ms)' : 'Log message'}
                {configField === 'message' ? <textarea value={String(selected.data.config[configField] ?? '')} onChange={(event) => updateSelected(configField, event.target.value)} />
                  : <input type={configField === 'durationMs' ? 'number' : 'text'} value={String(selected.data.config[configField] ?? '')}
                    onChange={(event) => updateSelected(configField, configField === 'durationMs' ? Number(event.target.value) : event.target.value)} />}
              </label>}
              {secondaryField && <label>Text to enter<textarea value={String(selected.data.config[secondaryField] ?? '')} onChange={(event) => updateSelected(secondaryField, event.target.value)} /></label>}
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

      <footer><span>● Engine ready</span><span>{status}</span><span>BAS STUDIO · PHASE 1</span></footer>
    </div>
  );
}
