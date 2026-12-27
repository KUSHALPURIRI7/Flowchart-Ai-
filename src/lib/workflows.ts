import { sql, sqlOne } from "./db";
import { id } from "./ids";
import type { WorkflowGraph } from "./workflow/types";
import { explainGraph, validateGraph } from "./workflow/validate";

export async function saveGraph(input: {
  workflowId: string;
  workspaceId: string;
  userId: string;
  version: number;
  graph: WorkflowGraph;
  explanation?: string;
}): Promise<void> {
  const versionId = id();
  await sql(
    `insert into workflow_versions (id, workflow_id, workspace_id, version, graph, explanation, created_by)
     values ($1,$2,$3,$4,$5::jsonb,$6,$7)`,
    [
      versionId,
      input.workflowId,
      input.workspaceId,
      input.version,
      JSON.stringify(input.graph),
      input.explanation ?? explainGraph(input.graph),
      input.userId,
    ],
  );
  for (const node of input.graph.nodes) {
    await sql(
      `insert into workflow_nodes
        (id, workflow_id, workspace_id, version, node_key, type, label, config, position_x, position_y)
       values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10)`,
      [
        id(),
        input.workflowId,
        input.workspaceId,
        input.version,
        node.id,
        node.type,
        node.data.label,
        JSON.stringify(node.data.config ?? {}),
        node.position.x,
        node.position.y,
      ],
    );
  }
  for (const edge of input.graph.edges) {
    await sql(
      `insert into workflow_connections
        (id, workflow_id, workspace_id, version, edge_key, source_key, target_key, source_handle)
       values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        id(),
        input.workflowId,
        input.workspaceId,
        input.version,
        edge.id,
        edge.source,
        edge.target,
        edge.sourceHandle ?? null,
      ],
    );
  }
}

export async function loadWorkflow(workspaceId: string, workflowId: string) {
  const workflow = await sqlOne<Record<string, unknown>>(
    "select * from workflows where id = $1 and workspace_id = $2",
    [workflowId, workspaceId],
  );
  if (!workflow) return null;
  const version = await sqlOne<{ graph: WorkflowGraph; explanation: string; version: number }>(
    "select graph, explanation, version from workflow_versions where workflow_id = $1 and version = $2",
    [workflowId, workflow.current_version],
  );
  const graph = version?.graph ?? { nodes: [], edges: [] };
  return {
    workflow,
    graph,
    explanation: version?.explanation ?? explainGraph(graph),
    readiness: validateGraph(graph),
  };
}
