"use client";

import { useCallback, useMemo, useState } from "react";
import {
  Background,
  Controls,
  ReactFlow,
  addEdge,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
} from "@xyflow/react";

export type GraphNode = Node<{ label: string; config: Record<string, unknown>; workflowType: string }>;

const TYPES = ["trigger", "action", "condition", "delay", "filter", "transform", "ai", "notification", "approval", "end"];

export function WorkflowEditor({
  initialNodes,
  initialEdges,
  onChange,
}: {
  initialNodes: GraphNode[];
  initialEdges: Edge[];
  onChange: (nodes: GraphNode[], edges: Edge[]) => void;
}) {
  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);
  const [selected, setSelected] = useState<string | null>(null);
  const [mobileCanvas, setMobileCanvas] = useState(false);

  const selectedNode = nodes.find((node) => node.id === selected) ?? null;

  const emit = useCallback(
    (nextNodes: GraphNode[], nextEdges: Edge[]) => {
      onChange(nextNodes, nextEdges);
    },
    [onChange],
  );

  const onConnect = useCallback(
    (connection: Connection) => {
      setEdges((current) => {
        const next = addEdge({ ...connection, id: `${connection.source}-${connection.target}-${current.length}` }, current);
        emit(nodes, next);
        return next;
      });
    },
    [emit, nodes, setEdges],
  );

  function updateSelected(patch: { label?: string; config?: Record<string, unknown> }) {
    if (!selectedNode) return;
    setNodes((current) => {
      const next = current.map((node) =>
        node.id === selectedNode.id
          ? {
              ...node,
              data: {
                label: patch.label ?? node.data.label,
                config: patch.config ?? node.data.config,
                workflowType: node.data.workflowType,
              },
            }
          : node,
      );
      emit(next, edges);
      return next;
    });
  }

  function addNode(type: string) {
    const id = `${type}-${Date.now()}`;
    const nextNode: GraphNode = {
      id,
      type: "default",
      position: { x: 80, y: 40 + nodes.length * 110 },
      data: { label: type, config: defaultConfig(type), workflowType: type },
    };
    const next = [...nodes, nextNode];
    setNodes(next);
    emit(next, edges);
    setSelected(id);
  }

  function duplicate() {
    if (!selectedNode) return;
    const id = `${selectedNode.id}-copy-${Date.now()}`;
    const copy = {
      ...selectedNode,
      id,
      position: { x: selectedNode.position.x + 30, y: selectedNode.position.y + 30 },
    };
    const next = [...nodes, copy];
    setNodes(next);
    emit(next, edges);
  }

  function remove() {
    if (!selectedNode) return;
    const nextNodes = nodes.filter((node) => node.id !== selectedNode.id);
    const nextEdges = edges.filter((edge) => edge.source !== selectedNode.id && edge.target !== selectedNode.id);
    setNodes(nextNodes);
    setEdges(nextEdges);
    setSelected(null);
    emit(nextNodes, nextEdges);
  }

  const flowNodes = useMemo(
    () =>
      nodes.map((node) => ({
        ...node,
        data: { ...node.data, label: `${node.data.label}` },
        style: {
          border: "1px solid #93c5fd",
          borderRadius: 12,
          padding: 8,
          background: "var(--surface)",
          color: "var(--text)",
          minWidth: 140,
        },
      })),
    [nodes],
  );

  return (
    <div className="grid gap-3 lg:grid-cols-[1fr_280px]">
      <div className="card overflow-hidden">
        <div className="flex flex-wrap gap-2 border-b p-3" style={{ borderColor: "var(--line)" }}>
          <button className="btn secondary lg:hidden" type="button" onClick={() => setMobileCanvas((value) => !value)}>
            {mobileCanvas ? "Step list" : "Canvas"}
          </button>
          {TYPES.map((type) => (
            <button key={type} className="btn secondary" type="button" onClick={() => addNode(type)}>
              Add {type}
            </button>
          ))}
        </div>
        <div className={`${mobileCanvas ? "block" : "hidden"} h-[420px] lg:block`}>
          <ReactFlow
            nodes={flowNodes}
            edges={edges}
            onNodesChange={(changes) => {
              onNodesChange(changes);
            }}
            onEdgesChange={onEdgesChange}
            onConnect={onConnect}
            key={mobileCanvas ? "canvas-open" : "canvas"}
            onNodeClick={(_, node) => setSelected(node.id)}
            onNodeDragStop={() => emit(nodes, edges)}
            fitView
            fitViewOptions={{ padding: 0.15, maxZoom: 1 }}
            minZoom={0.2}
          >
            <Background />
            <Controls />
          </ReactFlow>
        </div>
        <div className={`${mobileCanvas ? "hidden" : "block"} lg:hidden`}>
          <ul className="divide-y" style={{ borderColor: "var(--line)" }}>
            {nodes.map((node) => (
              <li key={node.id}>
                <button className="flex w-full items-center justify-between px-4 py-3 text-left" type="button" onClick={() => setSelected(node.id)}>
                  <span>{node.data.label}</span>
                  <span className="muted text-xs">{node.data.workflowType}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <aside className="card p-4">
        <h2 className="font-semibold">Step</h2>
        {!selectedNode ? <p className="muted mt-2 text-sm">Select a step to edit it.</p> : (
          <div className="mt-3 flex flex-col gap-3">
            <label className="text-sm">Label
              <input className="field mt-1" value={selectedNode.data.label} onChange={(e) => updateSelected({ label: e.target.value })} />
            </label>
            <ConfigFields node={selectedNode} onChange={(config) => updateSelected({ config })} />
            <div className="flex gap-2">
              <button className="btn secondary" type="button" onClick={duplicate}>Duplicate</button>
              <button className="btn danger" type="button" onClick={remove}>Delete</button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}

function defaultConfig(type: string): Record<string, unknown> {
  if (type === "trigger") return { triggerType: "manual" };
  if (type === "action") return { action: "log", message: "Step ran" };
  if (type === "delay") return { amount: 1, unit: "minutes" };
  if (type === "condition" || type === "filter") return { field: "email", operator: "exists" };
  if (type === "notification") return { message: "Workflow notification", channel: "in_app" };
  if (type === "ai") return { instruction: "Summarize the payload" };
  return {};
}

function ConfigFields({
  node,
  onChange,
}: {
  node: GraphNode;
  onChange: (config: Record<string, unknown>) => void;
}) {
  const config = node.data.config ?? {};
  const set = (key: string, value: string) => onChange({ ...config, [key]: value });
  const kind = guessType(node);
  return (
    <div className="flex flex-col gap-2">
      {kind === "trigger" ? (
        <>
          <label className="text-sm">Trigger
            <select className="field mt-1" value={String(config.triggerType ?? "manual")} onChange={(e) => set("triggerType", e.target.value)}>
              <option value="manual">Manual</option>
              <option value="webhook">Webhook</option>
              <option value="schedule">Schedule</option>
              <option value="form">Form webhook</option>
            </select>
          </label>
          <label className="text-sm">Schedule (minute hour * * weekday)
            <input className="field mt-1" value={String(config.cron ?? "")} onChange={(e) => set("cron", e.target.value)} placeholder="0 9 * * 1" />
          </label>
        </>
      ) : null}
      {kind === "action" ? (
        <>
          <label className="text-sm">Action
            <select className="field mt-1" value={String(config.action ?? "log")} onChange={(e) => set("action", e.target.value)}>
              <option value="save_record">Save record</option>
              <option value="http_request">HTTP request</option>
              <option value="draft_email">Draft email</option>
              <option value="log">Log</option>
              <option value="integration">Integration</option>
            </select>
          </label>
          <label className="text-sm">Collection or URL or provider
            <input className="field mt-1" value={String(config.collection ?? config.url ?? config.provider ?? "")} onChange={(e) => {
              const action = String(config.action ?? "");
              if (action === "http_request") onChange({ ...config, url: e.target.value });
              else if (action === "integration") onChange({ ...config, provider: e.target.value });
              else onChange({ ...config, collection: e.target.value });
            }} />
          </label>
        </>
      ) : null}
      {kind === "condition" || kind === "filter" ? (
        <>
          <input className="field" placeholder="Field" value={String(config.field ?? "")} onChange={(e) => set("field", e.target.value)} />
          <select className="field" value={String(config.operator ?? "equals")} onChange={(e) => set("operator", e.target.value)}>
            <option value="equals">Equals</option>
            <option value="contains">Contains</option>
            <option value="exists">Exists</option>
            <option value="lte">At most</option>
            <option value="gte">At least</option>
          </select>
          <input className="field" placeholder="Value" value={String(config.value ?? "")} onChange={(e) => set("value", e.target.value)} />
        </>
      ) : null}
      {kind === "notification" || kind === "action" ? (
        <textarea className="field" placeholder="Message" value={String(config.message ?? config.body ?? "")} onChange={(e) => set(kind === "notification" ? "message" : "message", e.target.value)} />
      ) : null}
      {kind === "delay" ? (
        <input className="field" type="number" min={1} value={String(config.amount ?? 1)} onChange={(e) => set("amount", e.target.value)} />
      ) : null}
      {kind === "ai" ? (
        <textarea className="field" value={String(config.instruction ?? "")} onChange={(e) => set("instruction", e.target.value)} />
      ) : null}
    </div>
  );
}

function guessType(node: GraphNode): string {
  const label = node.id;
  if (node.data.workflowType) return node.data.workflowType;
  if (node.data.config.triggerType) return "trigger";
  if (node.data.config.action) return "action";
  if (node.data.config.operator) return "condition";
  if (node.data.config.amount) return "delay";
  if (node.data.config.channel) return "notification";
  if (node.data.config.instruction) return "ai";
  return label.split("-")[0] ?? "action";
}
