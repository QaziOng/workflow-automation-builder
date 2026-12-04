import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  addEdge,
  MarkerType,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
} from "@xyflow/react";

import NodeConfigurationPanel from "../../features/workflows/components/NodeConfigurationPanel.jsx";
import WorkflowCanvas from "../../features/workflows/components/WorkflowCanvas.jsx";
import { API_BASE_URL } from "../../services/apiClient.js";
import * as workflowService from "../../services/workflowService.js";

const paletteNodes = [
  {
    type: "trigger",
    title: "Trigger",
    description: "Starts a workflow",
    symbol: "⚡",
  },
  {
    type: "action",
    title: "Action",
    description: "Performs a step",
    symbol: "↗",
  },
  {
    type: "condition",
    title: "Condition",
    description: "Branches true or false",
    symbol: "◇",
  },
];

const nodeTypes = new Set(paletteNodes.map(({ type }) => type));

function WorkflowEditorPage() {
  const { id } = useParams();

  return <WorkflowEditor key={id} workflowId={id} />;
}

function WorkflowEditor({ workflowId }) {
  const [workflow, setWorkflow] = useState(null);
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [selectedNodeId, setSelectedNodeId] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isDirty, setIsDirty] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [saveError, setSaveError] = useState("");
  const [isExecuting, setIsExecuting] = useState(false);
  const [showExecutionDialog, setShowExecutionDialog] = useState(false);
  const [executionInput, setExecutionInput] = useState("{}");
  const [executionError, setExecutionError] = useState("");
  const [latestExecution, setLatestExecution] = useState(null);
  const [webhookCredential, setWebhookCredential] = useState("");
  const [isWebhookBusy, setIsWebhookBusy] = useState(false);
  const [webhookError, setWebhookError] = useState("");

  useEffect(() => {
    let isMounted = true;

    async function fetchWorkflow() {
      try {
        const result = await workflowService.getWorkflow(workflowId);
        if (isMounted) {
          setWorkflow(result);
          setNodes(Array.isArray(result.nodes) ? result.nodes : []);
          setEdges(Array.isArray(result.edges) ? result.edges : []);
        }
      } catch (error) {
        if (isMounted) {
          setErrorMessage(error.message || "Unable to load this workflow.");
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    fetchWorkflow();

    return () => {
      isMounted = false;
    };
  }, [setEdges, setNodes, workflowId]);

  const selectedNode = nodes.find((node) => node.id === selectedNodeId) || null;

  const handleNodesChange = useCallback(
    (changes) => {
      onNodesChange(changes);
      if (
        changes
          .toArray()
          .some(({ type }) =>
            ["position", "add", "remove", "replace"].includes(type),
          )
      ) {
        setIsDirty(true);
        setSaveError("");
      }
    },
    [onNodesChange],
  );

  const handleEdgesChange = useCallback(
    (changes) => {
      onEdgesChange(changes);
      if (changes.toArray().some(({ type }) => type !== "select")) {
        setIsDirty(true);
        setSaveError("");
      }
    },
    [onEdgesChange],
  );

  const canConnect = useCallback(
    (connection) => canCreateConnection(connection, nodes, edges),
    [edges, nodes],
  );

  const handleConnect = useCallback(
    (connection) => {
      if (!canCreateConnection(connection, nodes, edges)) {
        return;
      }

      setEdges((currentEdges) =>
        addEdge(
          {
            ...connection,
            id: createId("edge"),
            type: "smoothstep",
            markerEnd: { type: MarkerType.ArrowClosed },
          },
          currentEdges,
        ),
      );
      setIsDirty(true);
      setSaveError("");
    },
    [edges, nodes, setEdges],
  );

  function addNode(type, position) {
    if (!nodeTypes.has(type)) {
      return;
    }

    const columnCount = globalThis.innerWidth < 760 ? 1 : 2;
    const nodePosition = position || {
      x: 80 + (nodes.length % columnCount) * 260,
      y: 80 + Math.floor(nodes.length / columnCount) * 150,
    };
    setNodes((currentNodes) => [
      ...currentNodes,
      {
        id: createId("node"),
        type,
        position: nodePosition,
        data: createNodeData(type),
      },
    ]);
    setIsDirty(true);
    setSaveError("");
  }

  function updateSelectedNode(field, value) {
    setNodes((currentNodes) =>
      currentNodes.map((node) =>
        node.id === selectedNodeId
          ? { ...node, data: { ...node.data, [field]: value } }
          : node,
      ),
    );
    setIsDirty(true);
    setSaveError("");
  }

  function updateSelectedNodeConfig(field, value) {
    setNodes((currentNodes) =>
      currentNodes.map((node) =>
        node.id === selectedNodeId
          ? {
              ...node,
              data: {
                ...node.data,
                config: { ...node.data.config, [field]: value },
              },
            }
          : node,
      ),
    );
    setIsDirty(true);
    setSaveError("");
  }

  function deleteSelectedNode() {
    if (!selectedNode) {
      return;
    }

    const { id: selectedId } = selectedNode;
    setNodes((currentNodes) =>
      currentNodes.filter((node) => node.id !== selectedId),
    );
    setEdges((currentEdges) =>
      currentEdges.filter(
        (edge) => edge.source !== selectedId && edge.target !== selectedId,
      ),
    );
    setSelectedNodeId(null);
    setIsDirty(true);
    setSaveError("");
  }

  async function saveWorkflow() {
    if (isSaving) {
      return null;
    }

    setIsSaving(true);
    setSaveError("");

    try {
      const savedWorkflow = await workflowService.updateWorkflow(workflowId, {
        nodes: stripNodeInternals(nodes),
        edges: stripEdgeInternals(edges),
      });
      setWorkflow(savedWorkflow);
      setNodes(Array.isArray(savedWorkflow.nodes) ? savedWorkflow.nodes : []);
      setEdges(Array.isArray(savedWorkflow.edges) ? savedWorkflow.edges : []);
      setIsDirty(false);
      return savedWorkflow;
    } catch (error) {
      setSaveError(error.message || "Unable to save workflow.");
      return null;
    } finally {
      setIsSaving(false);
    }
  }

  async function copyText(value, successMessage) {
    try {
      await navigator.clipboard.writeText(value);
      setWebhookError(successMessage);
    } catch {
      setWebhookError("Copy failed. Select and copy the value manually.");
    }
  }

  async function runWorkflow() {
    if (isSaving || isExecuting || isWebhookBusy) {
      return;
    }

    let input;
    try {
      const text = executionInput.trim();
      input = text ? JSON.parse(text) : {};
    } catch {
      setExecutionError('Enter valid JSON. Example: {"name":"Riley"}');
      return;
    }

    if (input === null || typeof input !== "object" || Array.isArray(input)) {
      setExecutionError("Execution input must be a JSON object.");
      return;
    }

    setExecutionError("");
    setIsExecuting(true);

    try {
      let savedWorkflow = workflow;
      if (isDirty) {
        savedWorkflow = await saveWorkflow();
        if (!savedWorkflow) {
          setExecutionError(
            "Workflow was not saved. Execution was not started.",
          );
          return;
        }
      }

      if (!validateExecutableGraph(savedWorkflow, "manual")) {
        setExecutionError(
          "Save failed validation: the workflow must contain exactly one supported trigger and a valid graph.",
        );
        return;
      }

      const result = await workflowService.executeWorkflow(workflowId, input);
      setLatestExecution(result);
    } catch (error) {
      setExecutionError(error.message || "Unable to execute this workflow.");
    } finally {
      setIsExecuting(false);
    }
  }

  async function generateCredential() {
    if (isWebhookBusy || isSaving || isExecuting) {
      return;
    }
    setIsWebhookBusy(true);
    setWebhookError("");
    try {
      const result =
        await workflowService.createOrRotateWebhookCredential(workflowId);
      setWebhookCredential(result.credential);
      setWorkflow((current) => ({
        ...current,
        hasWebhookCredential: true,
      }));
    } catch (error) {
      setWebhookError(
        error.message || "Unable to generate the webhook credential.",
      );
    } finally {
      setIsWebhookBusy(false);
    }
  }

  async function setActivation(active) {
    if (isWebhookBusy || isSaving || isExecuting) {
      return;
    }

    setIsWebhookBusy(true);
    setWebhookError("");
    try {
      let savedWorkflow = workflow;
      if (isDirty) {
        savedWorkflow = await saveWorkflow();
        if (!savedWorkflow) {
          setWebhookError(
            "Workflow was not saved. Activation was not changed.",
          );
          return;
        }
      }

      if (active) {
        const validation = validateExecutableGraph(savedWorkflow, "webhook");
        if (!validation) {
          setWebhookError(
            "Activation requires exactly one Webhook trigger and a valid workflow graph.",
          );
          return;
        }
      }

      const updated = await workflowService.setWorkflowActivation(
        workflowId,
        active,
      );
      setWorkflow(updated);
    } catch (error) {
      setWebhookError(error.message || "Unable to update webhook activation.");
    } finally {
      setIsWebhookBusy(false);
    }
  }

  async function revokeCredential() {
    if (
      !globalThis.confirm(
        "Revoke this webhook credential? Revocation will deactivate the webhook.",
      )
    ) {
      return;
    }
    if (isWebhookBusy || isSaving || isExecuting) {
      return;
    }

    setIsWebhookBusy(true);
    setWebhookError("");
    try {
      await workflowService.revokeWebhookCredential(workflowId);
      setWebhookCredential("");
      setWorkflow((current) => ({
        ...current,
        active: false,
        hasWebhookCredential: false,
      }));
    } catch (error) {
      setWebhookError(
        error.message || "Unable to revoke the webhook credential.",
      );
    } finally {
      setIsWebhookBusy(false);
    }
  }

  if (isLoading) {
    return (
      <main
        className="grid min-h-screen place-items-center gap-3 p-6 text-center text-[#64758c]"
        role="status"
      >
        Loading workflow…
      </main>
    );
  }

  if (errorMessage || !workflow) {
    return (
      <main className="grid min-h-screen place-items-center content-center gap-3 p-6 text-center text-[#64758c]">
        <p className="m-0 text-[9px] font-bold tracking-[0.13em] text-[#8c9aad]">
          WORKFLOW EDITOR
        </p>
        <h1 className="m-0 text-2xl font-medium text-[#25364d]">
          Workflow unavailable
        </h1>
        <p
          className="max-w-[480px] text-xs leading-[1.5] text-[#b42332]"
          role="alert"
        >
          {errorMessage || "This workflow could not be found."}
        </p>
        <Link
          className="inline-flex items-center gap-2 text-xs font-semibold text-[#62738a] no-underline hover:text-[#285dc4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
          to="/dashboard"
        >
          Back to dashboard
        </Link>
      </main>
    );
  }

  return (
    <main className="flex min-h-screen flex-col bg-[#f3f6fa] text-[#17283f]">
      <header className="flex min-h-[74px] items-center gap-[22px] border-b border-[#e1e8f0] bg-white px-6 py-3 max-[760px]:flex-wrap max-[760px]:gap-3 max-[760px]:px-4 max-[760px]:py-3">
        <Link
          aria-label="Back to dashboard"
          className="inline-flex shrink-0 items-center gap-2 text-xs font-semibold text-[#62738a] no-underline hover:text-[#285dc4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
          to="/dashboard"
        >
          <span aria-hidden="true">←</span>
          <span>Dashboard</span>
        </Link>

        <div className="min-w-0 flex-1 max-[760px]:order-2 max-[760px]:basis-[calc(100%-130px)]">
          <h1 className="mb-1 truncate text-sm font-bold text-[#25364d]">
            {workflow.name}
          </h1>
          <p className="truncate text-[10px] text-[#8997a9]">
            {workflow.description || "No description"}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-[13px] max-[760px]:ml-auto">
          <span
            className={`text-[10px] ${
              isDirty ? "text-[#a46113]" : "text-[#6b7b90]"
            } max-[760px]:hidden`}
          >
            {isSaving
              ? "Saving…"
              : isDirty
                ? "Unsaved changes"
                : "All changes saved"}
          </span>
          <button
            className="min-h-9 rounded-[7px] border-0 bg-[#356fe0] px-[13px] text-[11px] font-semibold text-white hover:bg-[#285dc4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!isDirty || isSaving}
            onClick={saveWorkflow}
            type="button"
          >
            {isSaving ? "Saving…" : "Save workflow"}
          </button>
          <button
            className="min-h-9 rounded-[7px] border border-[#cbd7e6] bg-white px-[13px] text-[11px] font-semibold text-[#356fe0] hover:bg-[#f7faff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={isSaving || isExecuting || isWebhookBusy}
            onClick={() => {
              setExecutionError("");
              setShowExecutionDialog(true);
            }}
            type="button"
          >
            ▶ Run Workflow
          </button>
        </div>
      </header>

      {saveError && (
        <p
          className="border-b border-[#f4c9cc] bg-[#fff2f2] px-6 py-[9px] text-[11px] text-[#b42332]"
          role="alert"
        >
          {saveError}
        </p>
      )}

      {showExecutionDialog && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-[#17283f]/30 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.currentTarget === event.target)
              setShowExecutionDialog(false);
          }}
        >
          <section
            aria-labelledby="execution-dialog-title"
            aria-modal="true"
            className="max-h-[88vh] w-full max-w-[620px] overflow-auto rounded-xl border border-[#dce4ed] bg-white p-5 shadow-[0_18px_50px_rgba(27,49,77,0.22)]"
            role="dialog"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="m-0 text-[9px] font-bold tracking-[0.13em] text-[#8c9aad]">
                  MANUAL EXECUTION
                </p>
                <h2
                  className="mt-1 text-base font-bold text-[#25364d]"
                  id="execution-dialog-title"
                >
                  Run Workflow
                </h2>
              </div>
              <button
                aria-label="Close execution dialog"
                className="grid size-8 place-items-center rounded-md border border-[#dce4ed] text-[#61728a]"
                onClick={() => setShowExecutionDialog(false)}
                type="button"
              >
                ×
              </button>
            </div>

            {isDirty && (
              <p className="mt-3 rounded-md border border-[#eadcae] bg-[#fff9e9] px-3 py-2 text-[10px] leading-[1.5] text-[#805f1c]">
                Unsaved changes are present. The workflow will be saved before
                execution; it will not run if saving fails.
              </p>
            )}

            <label className="mt-4 grid gap-2 text-[10px] font-semibold text-[#53647b]">
              <span>Optional JSON input</span>
              <textarea
                className="min-h-[130px] w-full resize-y rounded-md border border-[#dce4ed] px-3 py-2 font-mono text-[11px] font-normal leading-[1.5] text-[#34445a] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                onChange={(event) => setExecutionInput(event.target.value)}
                value={executionInput}
              />
            </label>

            {executionError && (
              <p className="mt-3 text-[10px] text-[#b42332]" role="alert">
                {executionError}
              </p>
            )}

            <button
              className="mt-4 min-h-9 w-full rounded-md border-0 bg-[#356fe0] px-3 text-[11px] font-semibold text-white hover:bg-[#285dc4] disabled:cursor-not-allowed disabled:opacity-50"
              disabled={isSaving || isExecuting || isWebhookBusy}
              onClick={runWorkflow}
              type="button"
            >
              {isSaving
                ? "Saving workflow…"
                : isExecuting
                  ? "Executing workflow…"
                  : "Run workflow"}
            </button>

            {latestExecution && (
              <div className="mt-5 rounded-lg border border-[#dfe6ef] bg-[#f8fafc] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="m-0 text-[11px] font-bold text-[#25364d]">
                    Latest execution
                  </h3>
                  <span
                    className={`rounded-full px-2 py-1 text-[9px] font-bold ${
                      latestExecution.status === "Success"
                        ? "bg-[#e9f7ef] text-[#24784e]"
                        : "bg-[#fdeced] text-[#b42332]"
                    }`}
                  >
                    {latestExecution.status || "Unknown"}
                  </span>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-2 text-[9px] text-[#61728a]">
                  <div>
                    <dt className="font-semibold">Trigger</dt>
                    <dd className="mt-1 break-all">
                      {latestExecution.triggerType || "manual"}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold">Duration</dt>
                    <dd className="mt-1">
                      {latestExecution.durationMs == null
                        ? "Unavailable"
                        : `${latestExecution.durationMs} ms`}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold">Started</dt>
                    <dd className="mt-1 break-all">
                      {latestExecution.startedAt
                        ? new Date(latestExecution.startedAt).toLocaleString()
                        : "Unavailable"}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-semibold">Completed</dt>
                    <dd className="mt-1 break-all">
                      {latestExecution.completedAt
                        ? new Date(latestExecution.completedAt).toLocaleString()
                        : "Unavailable"}
                    </dd>
                  </div>
                </dl>

                <div className="mt-3 grid gap-2">
                  <div>
                    <p className="mb-1 text-[9px] font-semibold text-[#53647b]">
                      Result
                    </p>
                    <pre className="max-h-[160px] overflow-auto whitespace-pre-wrap break-all rounded-md border border-[#e1e8f0] bg-white p-2 text-[9px] text-[#34445a]">
                      {latestExecution.result == null
                        ? "No result"
                        : JSON.stringify(latestExecution.result, null, 2)}
                    </pre>
                  </div>
                  {latestExecution.error && (
                    <div>
                      <p className="mb-1 text-[9px] font-semibold text-[#b42332]">
                        Error
                      </p>
                      <pre className="max-h-[160px] overflow-auto whitespace-pre-wrap break-all rounded-md border border-[#f0d2d5] bg-[#fff5f5] p-2 text-[9px] text-[#8e2933]">
                        {JSON.stringify(latestExecution.error, null, 2)}
                      </pre>
                    </div>
                  )}
                  {Array.isArray(latestExecution.nodeLogs) &&
                    latestExecution.nodeLogs.length > 0 && (
                      <div>
                        <p className="mb-1 text-[9px] font-semibold text-[#53647b]">
                          Node logs
                        </p>
                        <pre className="max-h-[220px] overflow-auto whitespace-pre-wrap break-all rounded-md border border-[#e1e8f0] bg-white p-2 text-[9px] text-[#34445a]">
                          {JSON.stringify(latestExecution.nodeLogs, null, 2)}
                        </pre>
                      </div>
                    )}
                  {Array.isArray(latestExecution.warnings) &&
                    latestExecution.warnings.length > 0 && (
                      <div>
                        <p className="mb-1 text-[9px] font-semibold text-[#805f1c]">
                          Warnings
                        </p>
                        <pre className="max-h-[160px] overflow-auto whitespace-pre-wrap break-all rounded-md border border-[#eadcae] bg-[#fff9e9] p-2 text-[9px] text-[#805f1c]">
                          {JSON.stringify(latestExecution.warnings, null, 2)}
                        </pre>
                      </div>
                    )}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-[220px_minmax(300px,1fr)_285px] max-[950px]:grid-cols-[185px_minmax(260px,1fr)_250px] max-[760px]:grid-cols-1">
        <aside
          aria-label="Node library"
          className="min-w-0 border-r border-[#e1e8f0] bg-white px-4 py-[22px] max-[950px]:px-3 max-[760px]:border-r-0 max-[760px]:border-b max-[760px]:p-[15px]"
        >
          <div>
            <p className="m-0 text-[9px] font-bold tracking-[0.13em] text-[#8c9aad]">
              BUILD
            </p>
            <h2 className="mt-1 text-sm font-bold text-[#2b3c53]">Add nodes</h2>
          </div>
          <p className="my-3 mb-4 text-[10px] leading-[1.5] text-[#8290a2] max-[760px]:my-2 max-[760px]:mb-[10px]">
            Drag a node onto the canvas or select it to add.
          </p>
          <div className="grid gap-2 max-[760px]:grid-cols-3">
            {paletteNodes.map((item) => (
              <button
                className="flex min-w-0 cursor-grab items-center gap-[9px] rounded-lg border border-[#e2e8f0] bg-white px-2 py-[10px] text-left text-[#34445a] transition-[background-color,border-color] duration-[120ms] hover:border-[#bfcfe7] hover:bg-[#f8faff] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] active:cursor-grabbing max-[760px]:gap-[6px] max-[760px]:px-[6px] max-[760px]:py-2 motion-reduce:transition-none"
                draggable
                key={item.type}
                onClick={() => addNode(item.type)}
                onDragStart={(event) => {
                  event.dataTransfer.setData(
                    "application/reactflow",
                    item.type,
                  );
                  event.dataTransfer.effectAllowed = "move";
                }}
                type="button"
              >
                <span
                  aria-hidden="true"
                  className={`grid size-[31px] shrink-0 place-items-center rounded-lg text-[15px] max-[760px]:size-[31px] ${
                    item.type === "trigger"
                      ? "bg-[#eaf1ff] text-[#356fe0]"
                      : item.type === "action"
                        ? "bg-[#e9f7ef] text-[#24784e]"
                        : "bg-[#f1ecff] text-[#7653be]"
                  }`}
                >
                  {item.symbol}
                </span>
                <span className="grid min-w-0 flex-1 gap-[3px]">
                  <strong className="text-[11px] font-semibold">
                    {item.title}
                  </strong>
                  <small className="truncate text-[9px] text-[#8997a9] max-[760px]:hidden">
                    {item.description}
                  </small>
                </span>
                <span
                  aria-hidden="true"
                  className="text-[15px] text-[#a2adba] max-[760px]:hidden"
                >
                  ⠿
                </span>
              </button>
            ))}
          </div>
          <p className="mt-5 rounded-[7px] bg-[#f7f9fc] p-[10px] text-[10px] leading-[1.5] text-[#8290a2] max-[760px]:mt-[10px]">
            Cycles and converging branches are not supported.
          </p>
        </aside>

        <section
          aria-label="Workflow canvas"
          className="relative min-h-[520px] min-w-0 bg-[#f8fafc] max-[760px]:min-h-[55vh]"
        >
          <ReactFlowProvider>
            <WorkflowCanvas
              canConnect={canConnect}
              isReady={!isLoading}
              onAddNode={addNode}
              onConnect={handleConnect}
              onEdgesChange={handleEdgesChange}
              onNodesChange={handleNodesChange}
              onSelectNode={setSelectedNodeId}
              edges={edges}
              nodes={nodes}
            />
          </ReactFlowProvider>
          {saveError && (
            <p
              className="absolute bottom-3 right-3 m-0 max-w-[min(320px,75%)] rounded-md border border-[#f4c9cc] bg-[#fff2f2] px-[10px] py-2 text-[9px] text-[#a9202c]"
              role="alert"
            >
              Save failed. Your changes remain on the canvas.
            </p>
          )}
        </section>

        <NodeConfigurationPanel
          node={selectedNode}
          onChange={updateSelectedNode}
          onConfigChange={updateSelectedNodeConfig}
          onDelete={deleteSelectedNode}
          workflow={workflow}
          credential={webhookCredential}
          webhookBusy={isWebhookBusy}
          webhookError={webhookError}
          onGenerateCredential={generateCredential}
          onActivate={() => setActivation(true)}
          onDeactivate={() => setActivation(false)}
          onRevokeCredential={revokeCredential}
          onCopy={copyText}
          webhookUrl={`${API_BASE_URL}/webhooks/${encodeURIComponent(workflowId)}`}
        />
      </div>
    </main>
  );
}

function createNodeData(type) {
  if (type === "trigger") {
    return { label: "Trigger", config: { triggerType: "manual" } };
  }
  if (type === "condition") {
    return {
      label: "Condition",
      config: { field: "", operator: "equals", value: "" },
    };
  }
  return {
    label: "Action",
    config: { actionType: "email", notes: "" },
  };
}

function canCreateConnection(connection, nodes, edges) {
  const { source, target, sourceHandle } = connection;
  if (!source || !target || source === target) {
    return false;
  }

  const sourceNode = nodes.find((node) => node.id === source);
  const targetNode = nodes.find((node) => node.id === target);
  if (!sourceNode || !targetNode || targetNode.type === "trigger") {
    return false;
  }

  if (edges.some((edge) => edge.target === target)) {
    return false;
  }

  if (sourceNode.type === "condition") {
    if (!["true", "false"].includes(sourceHandle)) {
      return false;
    }
    if (
      edges.some(
        (edge) => edge.source === source && edge.sourceHandle === sourceHandle,
      )
    ) {
      return false;
    }
  } else if (edges.some((edge) => edge.source === source)) {
    return false;
  }

  return !createsCycle(source, target, edges);
}

function createsCycle(source, target, edges) {
  const pending = [target];
  const visited = new Set();

  while (pending.length > 0) {
    const current = pending.pop();
    if (current === source) {
      return true;
    }
    if (visited.has(current)) {
      continue;
    }
    visited.add(current);
    edges
      .filter((edge) => edge.source === current)
      .forEach((edge) => pending.push(edge.target));
  }

  return false;
}

function createId(prefix) {
  const id = globalThis.crypto?.randomUUID?.();
  return id
    ? `${prefix}-${id}`
    : `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function stripNodeInternals(nodes) {
  return nodes.map((node) => {
    const savedNode = { ...node };
    [
      "selected",
      "dragging",
      "measured",
      "width",
      "height",
      "resizing",
      "positionAbsolute",
    ].forEach((key) => delete savedNode[key]);
    return savedNode;
  });
}

function stripEdgeInternals(edges) {
  return edges.map((edge) => {
    const savedEdge = { ...edge };
    delete savedEdge.selected;
    return savedEdge;
  });
}

function validateExecutableGraph(workflow, requiredTriggerType) {
  if (
    !workflow ||
    !Array.isArray(workflow.nodes) ||
    !Array.isArray(workflow.edges)
  ) {
    return false;
  }

  const nodesById = new Map();
  const triggers = [];
  for (const node of workflow.nodes) {
    if (
      !node ||
      typeof node.id !== "string" ||
      !node.id ||
      nodesById.has(node.id)
    ) {
      return false;
    }
    if (!["trigger", "action", "condition"].includes(node.type)) {
      return false;
    }
    nodesById.set(node.id, node);
    if (node.type === "trigger") {
      triggers.push(node);
    }
  }

  if (triggers.length !== 1) {
    return false;
  }
  const triggerType = triggers[0]?.data?.config?.triggerType;
  if (requiredTriggerType && triggerType !== requiredTriggerType) {
    return false;
  }
  if (
    ["schedule", "unknown"].includes(triggerType) ||
    !["manual", "webhook"].includes(triggerType)
  ) {
    return false;
  }

  const edgeIds = new Set();
  const incoming = new Map();
  const outgoing = new Map();
  const outgoingEdges = new Map();
  for (const edge of workflow.edges) {
    if (!edge || typeof edge.id !== "string" || edgeIds.has(edge.id)) {
      return false;
    }
    edgeIds.add(edge.id);

    const source = nodesById.get(edge.source);
    const target = nodesById.get(edge.target);
    if (
      !source ||
      !target ||
      edge.source === edge.target ||
      target.type === "trigger"
    ) {
      return false;
    }
    if (edge.targetHandle != null) {
      return false;
    }
    if (incoming.has(edge.target)) {
      return false;
    }
    incoming.set(edge.target, true);

    if (source.type === "condition") {
      if (!["true", "false"].includes(edge.sourceHandle)) {
        return false;
      }
      const branchKey = `${edge.source}:${edge.sourceHandle}`;
      if (outgoing.has(branchKey)) {
        return false;
      }
      outgoing.set(branchKey, true);
    } else {
      if (edge.sourceHandle != null || outgoing.has(edge.source)) {
        return false;
      }
      outgoing.set(edge.source, true);
    }
    outgoingEdges.set(edge.source, [
      ...(outgoingEdges.get(edge.source) || []),
      edge,
    ]);
  }

  const indegrees = new Map(
    [...nodesById.keys()].map((nodeId) => [
      nodeId,
      [...workflow.edges].filter((edge) => edge.target === nodeId).length,
    ]),
  );
  const pending = [...indegrees]
    .filter(([, count]) => count === 0)
    .map(([nodeId]) => nodeId);
  let visited = 0;
  while (pending.length) {
    const nodeId = pending.pop();
    visited += 1;
    for (const edge of outgoingEdges.get(nodeId) || []) {
      const next = indegrees.get(edge.target) - 1;
      indegrees.set(edge.target, next);
      if (next === 0) {
        pending.push(edge.target);
      }
    }
  }
  return visited === nodesById.size;
}

export default WorkflowEditorPage;
