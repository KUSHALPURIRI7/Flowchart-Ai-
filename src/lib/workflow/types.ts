export const NODE_TYPES = [
  "trigger",
  "action",
  "condition",
  "delay",
  "filter",
  "transform",
  "ai",
  "notification",
  "approval",
  "end",
] as const;

export type NodeType = (typeof NODE_TYPES)[number];

export type WorkflowNode = {
  id: string;
  type: NodeType;
  position: { x: number; y: number };
  data: {
    label: string;
    config: Record<string, unknown>;
  };
};

export type WorkflowEdge = {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
};

export type WorkflowGraph = {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
};

export type ValidationIssue = {
  level: "error" | "warning";
  message: string;
  nodeId?: string;
};

export type Readiness = {
  executable: boolean;
  issues: ValidationIssue[];
  missing: string[];
};
