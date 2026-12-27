"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { Edge } from "@xyflow/react";
import { api, workspaceQuery, ApiError } from "./api";
import { WorkflowEditor, type GraphNode } from "./WorkflowEditor";
import { SiteFooter } from "./SiteFooter";

const NAV = [
  ["Dashboard", "/app"],
  ["AI Builder", "/app/builder"],
  ["My Workflows", "/app/workflows"],
  ["Templates", "/app/templates"],
  ["Integrations", "/app/integrations"],
  ["Execution History", "/app/history"],
  ["Analytics", "/app/analytics"],
  ["Team", "/app/team"],
  ["Settings", "/app/settings"],
  ["Billing", "/app/billing"],
];

type Me = {
  user: { name: string; email: string; is_platform_admin: boolean; theme: string };
  workspaces: Array<{ id: string; name: string; role: string; plan_id: string; sample_data: boolean; timezone: string; currency: string }>;
  ai: { live: boolean };
};

export function AppShell() {
  const pathname = usePathname();
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoadError("");
    api<Me>("/api/me")
      .then((data) => {
        if (cancelled) return;
        setMe(data);
        const saved = localStorage.getItem("fp_workspace");
        const next = data.workspaces.find((item) => item.id === saved)?.id ?? data.workspaces[0]?.id ?? null;
        setWorkspaceId(next);
        applyTheme(data.user.theme);
      })
      .catch((err) => {
        if (cancelled) return;
        // Only a real "not signed in" answer goes to the login page.
        // A waking or unreachable server shows a message instead, so the page is not lost.
        if (err instanceof ApiError && err.status === 401) {
          router.push("/login");
          return;
        }
        setLoadError(err instanceof Error ? err.message : "Could not load your workspace.");
      });
    return () => {
      cancelled = true;
    };
  }, [router, loadAttempt]);

  const workspace = me?.workspaces.find((item) => item.id === workspaceId) ?? null;
  const q = workspaceQuery(workspaceId);

  if (loadError && (!me || !workspaceId)) {
    return (
      <main className="mx-auto max-w-md p-6">
        <h1 className="text-xl font-semibold">FlowPilot is not responding right now</h1>
        <p className="muted mt-2 text-sm">{loadError}</p>
        <button className="btn mt-4" type="button" onClick={() => setLoadAttempt((n) => n + 1)}>Try again</button>
      </main>
    );
  }

  if (!me || !workspaceId) {
    return <main className="p-6 muted">Loading workspace…</main>;
  }

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[240px_1fr]">
      <aside className={`card m-3 p-3 lg:sticky lg:top-3 lg:h-[calc(100vh-24px)] ${open ? "block" : "hidden"} lg:block`}>
        <div className="flex items-center justify-between">
          <strong>FlowPilot</strong>
          <button className="btn secondary mobile-only" type="button" onClick={() => setOpen(false)}>Close</button>
        </div>
        <label className="mt-3 block text-sm">Workspace
          <select
            className="field mt-1"
            value={workspaceId}
            onChange={(event) => {
              setWorkspaceId(event.target.value);
              localStorage.setItem("fp_workspace", event.target.value);
            }}
          >
            {me.workspaces.map((item) => (
              <option key={item.id} value={item.id}>{item.name}</option>
            ))}
          </select>
        </label>
        <nav className="mt-4 flex flex-col gap-1">
          {NAV.map(([label, href]) => (
            <Link
              key={href}
              href={href}
              onClick={() => setOpen(false)}
              className="rounded-xl px-3 py-3 text-sm"
              style={{ background: pathname === href ? "var(--blue-soft)" : "transparent" }}
            >
              {label}
            </Link>
          ))}
          {me.user.is_platform_admin ? <Link href="/app/admin" className="rounded-xl px-3 py-3 text-sm">Admin</Link> : null}
        </nav>
      </aside>
      <div className="px-3 pb-24 lg:pb-6">
        <header className="flex items-center justify-between gap-3 py-3">
          <button className="btn secondary mobile-only" type="button" onClick={() => setOpen(true)}>Menu</button>
          <div>
            <div className="font-medium">{workspace?.name}</div>
            <div className="muted text-xs">{me.user.email} · {workspace?.role} · {workspace?.plan_id}</div>
          </div>
          <button
            className="btn secondary"
            type="button"
            onClick={async () => {
              await api("/api/auth/logout", { method: "POST" });
              router.push("/");
            }}
          >
            Sign out
          </button>
        </header>
        {!me.ai.live ? <p className="banner mb-3 text-sm">AI demo mode is on. No free provider key is configured, so generated workflows use fixed rules and are labeled demo.</p> : null}
        {workspace?.sample_data ? <p className="banner mb-3 text-sm">This workspace contains sample data. Sample rows are labeled and excluded from live success counts.</p> : null}
        {error ? <p className="mb-3 text-sm" style={{ color: "var(--danger)" }}>{error}</p> : null}
        <View pathname={pathname} query={q} onError={setError} />
        <SiteFooter />
      </div>
      <nav className="fixed inset-x-0 bottom-0 grid grid-cols-4 gap-1 border-t bg-[var(--surface)] p-2 lg:hidden" style={{ borderColor: "var(--line)" }}>
        {NAV.slice(0, 4).map(([label, href]) => (
          <Link key={href} href={href} className="rounded-lg px-2 py-2 text-center text-xs">{label}</Link>
        ))}
      </nav>
    </div>
  );
}

function applyTheme(theme: string) {
  const dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

function View({
  pathname,
  query,
  onError,
}: {
  pathname: string;
  query: string;
  onError: (value: string) => void;
}) {
  if (pathname === "/app" || pathname === "/app/") return <Dashboard query={query} onError={onError} />;
  if (pathname.startsWith("/app/builder")) return <Builder query={query} onError={onError} />;
  if (pathname === "/app/workflows") return <WorkflowList query={query} onError={onError} />;
  if (pathname.startsWith("/app/workflows/")) return <WorkflowDetail id={pathname.split("/")[3]} query={query} onError={onError} />;
  if (pathname.startsWith("/app/templates")) return <Templates query={query} onError={onError} />;
  if (pathname.startsWith("/app/integrations")) return <Integrations query={query} onError={onError} />;
  if (pathname === "/app/history") return <History query={query} onError={onError} />;
  if (pathname.startsWith("/app/history/")) return <HistoryDetail id={pathname.split("/")[3]} query={query} onError={onError} />;
  if (pathname.startsWith("/app/analytics")) return <Analytics query={query} onError={onError} />;
  if (pathname.startsWith("/app/team")) return <Team query={query} onError={onError} />;
  if (pathname.startsWith("/app/settings")) return <Settings query={query} onError={onError} />;
  if (pathname.startsWith("/app/billing")) return <Billing query={query} onError={onError} />;
  if (pathname.startsWith("/app/admin")) return <Admin onError={onError} />;
  return <p>Page not found.</p>;
}

function Dashboard({ query, onError }: { query: string; onError: (value: string) => void }) {
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    api(`/api/dashboard?${query}`).then(setData).catch((err) => onError(err.message));
  }, [query, onError]);
  if (!data) return <p className="muted">Loading dashboard…</p>;
  const metrics = data.metrics;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Dashboard</h1>
        <Link className="btn" href="/app/builder">Quick create</Link>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        {[
          ["Workflows", metrics.totalWorkflows],
          ["Active", metrics.activeWorkflows],
          ["Successful runs", metrics.successfulExecutions],
          ["Failed runs", metrics.failedExecutions],
          ["Estimated minutes saved", metrics.estimatedMinutesSaved],
        ].map(([label, value]) => (
          <article key={String(label)} className="card p-4">
            <div className="muted text-sm">{label}</div>
            <div className="mt-2 text-2xl font-semibold">{value}</div>
          </article>
        ))}
      </div>
      <p className="muted text-sm">{metrics.estimateNote}</p>
      <section className="card p-4">
        <h2 className="font-semibold">Recent activity</h2>
        {data.recent.length === 0 ? <p className="muted mt-2 text-sm">No runs yet. Create a workflow and test it.</p> : (
          <ul className="mt-3 flex flex-col gap-2">
            {data.recent.map((row: any) => (
              <li key={row.id} className="flex justify-between gap-3 text-sm">
                <Link href={`/app/history/${row.id}`}>{row.name}</Link>
                <span>{row.status}{row.is_sample ? " · sample" : ""}{row.is_test ? " · test" : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="card p-4">
        <h2 className="font-semibold">Recommended templates</h2>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {data.templates.map((template: any) => (
            <Link key={template.slug} href="/app/templates" className="rounded-xl border p-3 text-sm" style={{ borderColor: "var(--line)" }}>
              <strong>{template.name}</strong>
              <div className="muted">{template.summary}</div>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}

function Builder({ query, onError }: { query: string; onError: (value: string) => void }) {
  const router = useRouter();
  const [prompt, setPrompt] = useState("When a customer submits my contact form, save their information, notify my sales team and prepare a follow-up email.");
  const [result, setResult] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [chat, setChat] = useState("");
  const [answer, setAnswer] = useState("");

  async function generate() {
    setLoading(true);
    onError("");
    try {
      setResult(await api(`/api/ai/generate?${query}`, { method: "POST", body: JSON.stringify({ prompt }) }));
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not generate");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-semibold">AI Builder</h1>
      <section className="card p-4">
        <label className="text-sm">Describe the work
          <textarea className="field mt-1 min-h-28" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        </label>
        <button className="btn mt-3" type="button" disabled={loading} onClick={generate}>{loading ? "Building…" : "Generate workflow"}</button>
      </section>
      {result ? (
        <section className="card p-4">
          {result.demo ? <p className="banner text-sm">Demo generation. This draft was not produced by a live model.</p> : <p className="muted text-sm">Generated with {result.provider} · {result.model}</p>}
          <h2 className="mt-3 font-semibold">{result.name}</h2>
          <p className="mt-2 text-sm">{result.explanation}</p>
          <p className="muted mt-2 text-sm">{result.executableClaim}</p>
          <ul className="mt-2 list-disc pl-5 text-sm">
            {(result.missing ?? []).map((item: string) => <li key={item}>{item}</li>)}
          </ul>
          <button
            className="btn mt-4"
            type="button"
            onClick={async () => {
              const saved = await api<{ id: string }>(`/api/workflows?${query}`, {
                method: "POST",
                body: JSON.stringify({ name: result.name, description: result.explanation, graph: result.graph, explanation: result.explanation }),
              });
              router.push(`/app/workflows/${saved.id}`);
            }}
          >
            Save draft and edit
          </button>
        </section>
      ) : null}
      <section className="card p-4">
        <h2 className="font-semibold">Assistant</h2>
        <textarea className="field mt-2 min-h-20" value={chat} onChange={(e) => setChat(e.target.value)} placeholder="Ask about a workflow, an error, or an email draft." />
        <button className="btn secondary mt-2" type="button" onClick={async () => {
          const reply = await api<{ text: string; demo: boolean }>(`/api/ai/chat?${query}`, { method: "POST", body: JSON.stringify({ prompt: chat }) });
          setAnswer(`${reply.demo ? "Demo: " : ""}${reply.text}`);
        }}>Ask</button>
        {answer ? <p className="mt-3 text-sm whitespace-pre-wrap">{answer}</p> : null}
      </section>
    </div>
  );
}

function WorkflowList({ query, onError }: { query: string; onError: (value: string) => void }) {
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => {
    api<{ workflows: any[] }>(`/api/workflows?${query}`).then((data) => setRows(data.workflows)).catch((err) => onError(err.message));
  }, [query, onError]);
  if (!rows) return <p className="muted">Loading workflows…</p>;
  return (
    <div>
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">My Workflows</h1>
        <Link className="btn" href="/app/builder">New</Link>
      </div>
      {rows.length === 0 ? <p className="muted mt-4">No workflows yet.</p> : (
        <ul className="mt-4 flex flex-col gap-2">
          {rows.map((row) => (
            <li key={row.id} className="card p-4">
              <Link href={`/app/workflows/${row.id}`} className="font-medium">{row.name}</Link>
              <div className="muted text-sm">{row.status} · {row.trigger_type || "no trigger"}{row.is_sample ? " · sample" : ""}</div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function WorkflowDetail({ id, query, onError }: { id: string; query: string; onError: (value: string) => void }) {
  const [data, setData] = useState<any>(null);
  const [nodes, setNodes] = useState<GraphNode[]>([]);
  const [edges, setEdges] = useState<Edge[]>([]);
  const [message, setMessage] = useState("");
  const [secret, setSecret] = useState("");
  const [dirty, setDirty] = useState(false);
  const [draftAt, setDraftAt] = useState<string | null>(null);
  const [serverGraph, setServerGraph] = useState<string>("");
  const draftKey = `fp_draft_${id}`;

  // Older AI-generated steps kept their instruction under another key.
  function withInstruction(config: Record<string, unknown>): Record<string, unknown> {
    if (typeof config.instruction === "string" && config.instruction.trim()) return config;
    for (const key of ["instructions", "prompt", "task", "system_prompt", "query"]) {
      const value = config[key];
      if (typeof value === "string" && value.trim()) return { ...config, instruction: value };
    }
    return config;
  }

  function toEditorNodes(graphNodes: any[]): GraphNode[] {
    return graphNodes.map((node: any) => ({
      ...node,
      type: "default",
      data: {
        ...node.data,
        config: node.type === "ai" ? withInstruction(node.data?.config ?? {}) : node.data?.config ?? {},
        workflowType: node.type,
      },
    }));
  }

  useEffect(() => {
    api<any>(`/api/workflows/${id}?${query}`).then((loaded) => {
      setData(loaded);
      const server = JSON.stringify({
        nodes: loaded.graph.nodes.map((n: any) => ({ id: n.id, type: n.type, position: n.position, data: n.data })),
        edges: loaded.graph.edges,
      });
      setServerGraph(server);
      let draft: any = null;
      try {
        draft = JSON.parse(localStorage.getItem(draftKey) ?? "null");
      } catch {
        draft = null;
      }
      if (draft && Array.isArray(draft.nodes) && Array.isArray(draft.edges) && draft.serverGraph === server) {
        setNodes(toEditorNodes(draft.nodes));
        setEdges(draft.edges);
        setDirty(true);
        setDraftAt(draft.savedAt ?? "");
        return;
      }
      if (draft) localStorage.removeItem(draftKey);
      setNodes(toEditorNodes(loaded.graph.nodes));
      setEdges(loaded.graph.edges);
    }).catch((err) => onError(err.message));
  }, [id, query, onError, draftKey]);

  const graph = useMemo(() => ({
    nodes: nodes.map((node) => ({
      id: node.id,
      type: node.data.workflowType || inferType(node),
      position: node.position,
      data: node.data,
    })),
    edges,
  }), [nodes, edges]);

  // Keep a local draft of unsaved edits so a reload, crash, or sleeping server does not lose them.
  useEffect(() => {
    if (!dirty || !data) return;
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(draftKey, JSON.stringify({ nodes: graph.nodes, edges: graph.edges, serverGraph, savedAt: new Date().toISOString() }));
      } catch {
        // Storage may be unavailable (private mode); editing still works.
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [dirty, data, graph, draftKey, serverGraph]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!data) return <p className="muted">Loading workflow…</p>;

  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold">{data.workflow.name}</h1>
      <p className="text-sm">{data.explanation}</p>
      <p className="muted text-sm">
        {data.readiness.executable ? "Required steps are configured. Activation still needs your confirmation." : "Not executable yet."}
      </p>
      <ul className="text-sm">
        {data.readiness.issues.map((issue: any) => <li key={issue.message}>{issue.level}: {issue.message}</li>)}
      </ul>
      <WorkflowEditor
        initialNodes={nodes}
        initialEdges={edges}
        onChange={(nextNodes, nextEdges) => {
          setNodes(nextNodes);
          setEdges(nextEdges);
          setDirty(true);
        }}
      />
      <div className="flex flex-wrap gap-2">
        <button className="btn secondary" type="button" onClick={async () => {
          try {
            await api(`/api/workflows/${id}?${query}`, { method: "PATCH", body: JSON.stringify({ graph, name: data.workflow.name }) });
            localStorage.removeItem(draftKey);
            setDirty(false);
            setDraftAt(null);
            setServerGraph(JSON.stringify(graph));
            setMessage("Saved. The workflow is a draft until you activate it again.");
          } catch (err) {
            setMessage(`Not saved: ${err instanceof Error ? err.message : "request failed"} Your changes are kept as a local draft in this browser.`);
          }
        }}>Save</button>
        <button className="btn secondary" type="button" onClick={async () => {
          const tested = await api<{ executionId: string }>(`/api/workflows/${id}/test?${query}`, { method: "POST", body: JSON.stringify({ payload: { email: "alex@example.com", name: "Alex", priority: "high", score: "2" } }) });
          const detail = await api<{ execution: { status: string; error?: string } }>(`/api/executions/${tested.executionId}?${query}`);
          setMessage(detail.execution.status === "succeeded" ? `Test succeeded. Run ${tested.executionId}` : `Test ${detail.execution.status}. ${detail.execution.error ?? ""}`);
        }}>Test with sample data</button>
        <button className="btn" type="button" onClick={async () => {
          const ok = window.confirm("Activate this workflow? It will not run until you confirm.");
          if (!ok) return;
          const activated = await api<any>(`/api/workflows/${id}/activate?${query}`, { method: "POST", body: JSON.stringify({ confirm: true }) });
          setSecret(activated.webhookSecret ? `${activated.webhookUrl} secret ${activated.webhookSecret}` : activated.note);
          setMessage(activated.note);
        }}>Activate</button>
        <button className="btn secondary" type="button" onClick={async () => {
          await api(`/api/workflows/${id}/pause?${query}`, { method: "POST", body: "{}" });
          setMessage("Paused");
        }}>Pause</button>
      </div>
      {dirty ? (
        <p className="banner text-sm">
          Unsaved changes. They are kept as a local draft in this browser until you press Save.
          {draftAt ? " A local draft from an earlier visit was restored." : ""}
          {" "}
          <button className="underline" type="button" onClick={() => {
            localStorage.removeItem(draftKey);
            window.location.reload();
          }}>Discard local draft</button>
        </p>
      ) : null}
      {message ? <p className="text-sm">{message}</p> : null}
      {secret ? <p className="banner text-sm break-all">{secret}</p> : null}
    </div>
  );
}

function inferType(node: GraphNode): GraphNode extends never ? never : any {
  if (node.data.config.triggerType) return "trigger";
  if (node.data.config.action) return "action";
  if (node.data.config.operator) return node.id.startsWith("filter") ? "filter" : "condition";
  if (node.data.config.amount) return "delay";
  if (node.data.config.instruction) return "ai";
  if (node.data.config.channel || node.data.config.message) return "notification";
  if (node.data.label.toLowerCase() === "done" || node.id === "end" || node.id === "e") return "end";
  return "action";
}

function Templates({ query, onError }: { query: string; onError: (value: string) => void }) {
  const router = useRouter();
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => {
    api<{ templates: any[] }>("/api/templates").then((data) => setRows(data.templates)).catch((err) => onError(err.message));
  }, [onError]);
  if (!rows) return <p className="muted">Loading templates…</p>;
  return (
    <div>
      <h1 className="text-2xl font-semibold">Templates</h1>
      <div className="mt-4 grid gap-3">
        {rows.map((row) => (
          <article key={row.slug} className="card p-4">
            <h2 className="font-semibold">{row.name}</h2>
            <p className="mt-1 text-sm">{row.summary}</p>
            <p className="muted mt-2 text-sm">Trigger: {row.trigger_summary}</p>
            <p className="muted text-sm">Actions: {row.actions_summary}</p>
            <p className="muted text-sm">Integrations: {(row.required_integrations ?? []).join(", ") || "None required"}</p>
            <p className="mt-2 text-sm">{row.limitations}</p>
            <button className="btn mt-3" type="button" onClick={async () => {
              const created = await api<{ id: string }>(`/api/templates/${row.slug}/use?${query}`, { method: "POST", body: "{}" });
              router.push(`/app/workflows/${created.id}`);
            }}>Use template</button>
          </article>
        ))}
      </div>
    </div>
  );
}

function Integrations({ query, onError }: { query: string; onError: (value: string) => void }) {
  const [rows, setRows] = useState<any[] | null>(null);
  const reload = () => api<{ connectors: any[] }>(`/api/integrations?${query}`).then((data) => setRows(data.connectors)).catch((err) => onError(err.message));
  useEffect(() => { reload(); }, [query]);
  if (!rows) return <p className="muted">Loading integrations…</p>;
  return (
    <div>
      <h1 className="text-2xl font-semibold">Integrations</h1>
      <p className="muted mt-2 text-sm">A connector is shown as connected only when it can actually run. Demo mode is labeled and does not change external systems.</p>
      <div className="mt-4 grid gap-3">
        {rows.map((row) => (
          <article key={row.id} className="card p-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-semibold">{row.name}</h2>
              <span className="text-sm">{row.connected ? "Available" : row.mode === "demo" ? "Demo mode" : "Not configured"}</span>
            </div>
            <p className="muted mt-2 text-sm">{row.summary}</p>
            {!row.worksNow ? (
              <button className="btn secondary mt-3" type="button" onClick={async () => {
                await api(`/api/integrations/${row.id}?${query}`, { method: "POST", body: JSON.stringify({ mode: "demo" }) });
                reload();
              }}>Use labeled demo mode</button>
            ) : null}
          </article>
        ))}
      </div>
    </div>
  );
}

function History({ query, onError }: { query: string; onError: (value: string) => void }) {
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => {
    api<{ executions: any[] }>(`/api/executions?${query}`).then((data) => setRows(data.executions)).catch((err) => onError(err.message));
  }, [query, onError]);
  if (!rows) return <p className="muted">Loading history…</p>;
  return (
    <div>
      <h1 className="text-2xl font-semibold">Execution History</h1>
      {rows.length === 0 ? <p className="muted mt-3">No executions yet.</p> : (
        <ul className="mt-4 flex flex-col gap-2">
          {rows.map((row) => (
            <li key={row.id} className="card p-4 text-sm">
              <Link href={`/app/history/${row.id}`} className="font-medium">{row.workflow_name}</Link>
              <div className="muted">{row.id}</div>
              <div>{row.status} · {row.trigger_type} · retries {row.retry_count}</div>
              <div className="muted">{row.started_at} → {row.completed_at || "running"}</div>
              {row.error ? <div style={{ color: "var(--danger)" }}>{row.error}</div> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function HistoryDetail({ id, query, onError }: { id: string; query: string; onError: (value: string) => void }) {
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    api(`/api/executions/${id}?${query}`).then(setData).catch((err) => onError(err.message));
  }, [id, query, onError]);
  if (!data) return <p className="muted">Loading run…</p>;
  return (
    <div>
      <h1 className="text-2xl font-semibold">{data.execution.workflow_name}</h1>
      <p className="muted text-sm">{data.execution.id}</p>
      <p className="mt-2 text-sm">Status: {data.execution.status}</p>
      <p className="text-sm">Trigger: {data.execution.trigger_type}</p>
      {data.execution.error ? <p className="text-sm" style={{ color: "var(--danger)" }}>{data.execution.error}</p> : null}
      <ol className="mt-4 flex flex-col gap-2">
        {data.steps.map((step: any) => (
          <li key={step.id} className="card p-3 text-sm">
            <strong>{step.label}</strong> · {step.status}{step.simulated ? " · simulated" : ""}
            {step.error ? <div style={{ color: "var(--danger)" }}>{step.error}</div> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}

function Analytics({ query, onError }: { query: string; onError: (value: string) => void }) {
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    api(`/api/analytics?${query}`).then(setData).catch((err) => onError(err.message));
  }, [query, onError]);
  if (!data) return <p className="muted">Loading analytics…</p>;
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold">Analytics</h1>
      <p className="muted text-sm">{data.calculations.timeSaved}</p>
      <p className="text-sm">Estimated minutes saved: {data.estimatedMinutesSaved}</p>
      <p className="text-sm">Average duration: {data.averageDurationMs ?? "No finished runs"} {data.averageDurationMs ? "ms" : ""}</p>
      <section className="card p-4">
        <h2 className="font-semibold">Runs by day</h2>
        {data.byDay.length === 0 ? <p className="muted text-sm">No live runs yet.</p> : data.byDay.map((row: any) => (
          <div key={row.day} className="mt-2 text-sm">{row.day}: {row.total} runs, {row.succeeded} succeeded, {row.failed} failed</div>
        ))}
      </section>
      <section className="card p-4">
        <h2 className="font-semibold">Most used workflows</h2>
        {data.top.map((row: any) => <div key={row.name} className="text-sm">{row.name}: {row.runs}</div>)}
      </section>
    </div>
  );
}

function Team({ query, onError }: { query: string; onError: (value: string) => void }) {
  const [data, setData] = useState<any>(null);
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [accept, setAccept] = useState("");
  const reload = () => api(`/api/team?${query}`).then(setData).catch((err) => onError(err.message));
  useEffect(() => { reload(); }, [query]);
  if (!data) return <p className="muted">Loading team…</p>;
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold">Team</h1>
      <ul className="card p-4">
        {data.members.map((member: any) => <li key={member.id} className="text-sm">{member.name} · {member.email} · {member.role}</li>)}
      </ul>
      <form className="card flex flex-col gap-2 p-4" onSubmit={async (event) => {
        event.preventDefault();
        const result = await api<{ inviteToken: string; message: string }>(`/api/team/invite?${query}`, { method: "POST", body: JSON.stringify({ email, role: "member" }) });
        setToken(`${result.message} Token: ${result.inviteToken}`);
        reload();
      }}>
        <input className="field" type="email" placeholder="Invite email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <button className="btn">Create invite</button>
        {token ? <p className="text-sm break-all">{token}</p> : null}
      </form>
      <form className="card flex flex-col gap-2 p-4" onSubmit={async (event) => {
        event.preventDefault();
        await api("/api/team/accept", { method: "POST", body: JSON.stringify({ token: accept }) });
        setToken("Invite accepted. Reload to see the workspace.");
      }}>
        <input className="field" placeholder="Invite token" value={accept} onChange={(e) => setAccept(e.target.value)} />
        <button className="btn secondary">Accept invite</button>
      </form>
    </div>
  );
}

function Settings({ query, onError }: { query: string; onError: (value: string) => void }) {
  const [name, setName] = useState("");
  const [timezone, setTimezone] = useState("UTC");
  const [currency, setCurrency] = useState("USD");
  const [theme, setTheme] = useState("system");
  const [message, setMessage] = useState("");
  useEffect(() => {
    let cancelled = false;
    api<Me>("/api/me").then((data) => {
      if (cancelled) return;
      const workspaceId = new URLSearchParams(query).get("workspaceId");
      const workspace = data.workspaces.find((item) => item.id === workspaceId) ?? data.workspaces[0];
      setName(workspace?.name ?? "");
      setTimezone(workspace?.timezone ?? "UTC");
      setCurrency(workspace?.currency ?? "USD");
      setTheme(data.user.theme || "system");
    }).catch((err) => onError(err.message));
    return () => {
      cancelled = true;
    };
  }, [query, onError]);
  return (
    <form className="card flex max-w-lg flex-col gap-3 p-4" onSubmit={async (event) => {
      event.preventDefault();
      try {
        await api(`/api/settings?${query}`, { method: "PATCH", body: JSON.stringify({ workspaceName: name, timezone, currency, theme }) });
        applyTheme(theme);
        setMessage("Settings saved.");
      } catch (err) {
        onError(err instanceof Error ? err.message : "Could not save");
      }
    }}>
      <h1 className="text-2xl font-semibold">Settings</h1>
      <input className="field" placeholder="Workspace name" value={name} onChange={(e) => setName(e.target.value)} />
      <select className="field" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
        {["UTC", "Asia/Kolkata", "America/New_York", "Europe/London", "Asia/Dubai", "Australia/Sydney"].map((zone) => <option key={zone}>{zone}</option>)}
      </select>
      <select className="field" value={currency} onChange={(e) => setCurrency(e.target.value)}>
        {["USD", "INR", "EUR", "GBP", "AED", "AUD"].map((item) => <option key={item}>{item}</option>)}
      </select>
      <select className="field" value={theme} onChange={(e) => setTheme(e.target.value)}>
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
      <button className="btn">Save settings</button>
      <button className="btn secondary" type="button" onClick={async () => {
        const result = await api<{ message: string }>(`/api/sample-data?${query}`, { method: "POST", body: "{}" });
        setMessage(result.message);
      }}>Add labeled sample data</button>
      {message ? <p className="text-sm">{message}</p> : null}
    </form>
  );
}

function Billing({ query, onError }: { query: string; onError: (value: string) => void }) {
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    api(`/api/billing?${query}`).then(setData).catch((err) => onError(err.message));
  }, [query, onError]);
  if (!data) return <p className="muted">Loading billing…</p>;
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold">Billing</h1>
      <p className="banner text-sm">{data.billing.message}</p>
      <p className="muted text-sm">{data.pricesNote}</p>
      <p className="text-sm">Current plan: {data.planId}. Executions this month: {data.usage.executionsThisMonth}. AI requests today: {data.usage.aiToday}.</p>
      {data.subscription?.provider === "upi" && data.subscription?.status === "active" && data.subscription?.current_period_end ? (
        <p className="text-sm">UPI plan active until {new Date(data.subscription.current_period_end).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })}. UPI plans do not renew automatically.</p>
      ) : null}
      {(data.upiPayments ?? []).some((p: any) => p.status === "pending") ? (
        <p className="banner text-sm">Payment under review, usually activated within 24 hours.</p>
      ) : null}
      <p className="text-sm"><a className="underline" href="/pay/upi?plan=founding&period=once">Founding Member: ₹2,699 one-time with UPI for 1 year of Pro</a> · <a className="underline" href="/pricing">See all prices</a></p>
      {(data.upiPayments ?? []).length > 0 ? (
        <section className="card p-4">
          <h2 className="font-semibold">Your UPI payments</h2>
          {data.upiPayments.map((p: any) => (
            <p key={p.id} className="mt-1 text-sm">
              {p.plan_id} · {p.billing_period} · ₹{Number(p.amount_inr).toLocaleString("en-IN")} · UTR {p.utr} · <strong>{p.status === "pending" ? "under review" : p.status}</strong>
            </p>
          ))}
        </section>
      ) : null}
      <div className="grid gap-3 md:grid-cols-2">
        {data.plans.map((plan: any) => (
          <article key={plan.id} className="card p-4">
            <h2 className="font-semibold">{plan.name}</h2>
            <p className="muted text-sm">{plan.description}</p>
            <p className="mt-2 text-sm">
              Price: {plan.proposed_price_monthly_cents == null ? "—" : `$${(plan.proposed_price_monthly_cents / 100).toFixed(0)} USD`} / month.</p>
            <p className="muted text-sm">{plan.max_workflows} workflows · {plan.max_executions_per_month} runs / month · {plan.max_members} members</p>
            {plan.id !== "free" ? (
              data.billing.configured ? (
                <button className="btn mt-3" type="button" onClick={async () => {
                  const checkout = await api<{ url: string }>(`/api/billing/checkout?${query}`, { method: "POST", body: JSON.stringify({ planId: plan.id }) });
                  window.location.href = checkout.url;
                }}>Continue to checkout</button>
              ) : (
                <div className="mt-3 flex flex-wrap gap-2">
                  <a className="btn" href={`/pay/upi?plan=${plan.id}&period=monthly`}>Pay with UPI</a>
                  <button className="btn secondary" type="button" disabled>Card payments coming soon</button>
                </div>
              )
            ) : null}
          </article>
        ))}
      </div>
      <p className="muted text-sm">Card and bank details are entered only on the payment provider’s site. FlowPilot does not collect them.</p>
    </div>
  );
}

function Admin({ onError }: { onError: (value: string) => void }) {
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    api("/api/admin").then(setData).catch((err) => onError(err.message));
  }, [onError]);
  if (!data) return <p className="muted">Loading admin…</p>;
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold">Admin</h1>
      <pre className="card overflow-auto p-4 text-xs">{JSON.stringify(data.stats, null, 2)}</pre>
      <p className="text-sm">AI live: {String(data.ai.live)}. Billing: {data.billing.message}</p>
      <p className="text-sm"><a className="btn" href="/admin/payments">Review UPI payment requests</a></p>
      <section className="card p-4">
        <h2 className="font-semibold">Recent errors</h2>
        {data.recentErrors.map((row: any) => <div key={row.id} className="text-sm">{row.started_at}: {row.error}</div>)}
      </section>
    </div>
  );
}
