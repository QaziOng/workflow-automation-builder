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
import WorkflowNodeIcon from "../../features/workflows/components/WorkflowNodeIcon.jsx";
import { API_BASE_URL } from "../../services/apiClient.js";
import * as workflowService from "../../services/workflowService.js";

const paletteNodes = [
  {
    type: "trigger",
    title: "Trigger",
    description: "Starts a workflow",
  },
  {
    type: "action",
    title: "Action",
    description: "Performs a step",
  },
  {
    type: "condition",
    title: "Condition",
    description: "Branches true or false",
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
  const [schedules, setSchedules] = useState([]);
  const [schedulesBusy, setSchedulesBusy] = useState(false);
  const [schedulesError, setSchedulesError] = useState("");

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

  useEffect(() => {
    let isMounted = true;
    workflowService
      .listSchedules(workflowId)
      .then((result) => {
        if (isMounted) {
          setSchedules(Array.isArray(result) ? result : []);
        }
      })
      .catch((error) => {
        if (isMounted) {
          setSchedulesError(error.message || "Unable to load schedules.");
        }
      });
    return () => {
      isMounted = false;
    };
  }, [workflowId]);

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
    const nodeId = createId("node");
    setNodes((currentNodes) => [
      ...currentNodes,
      {
        id: nodeId,
        type,
        position: nodePosition,
        data: createNodeData(type),
      },
    ]);
    setSelectedNodeId(nodeId);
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

  async function refreshSchedules() {
    const result = await workflowService.listSchedules(workflowId);
    setSchedules(Array.isArray(result) ? result : []);
  }

  async function createSchedule() {
    if (schedulesBusy || isSaving) {
      return;
    }
    setSchedulesBusy(true);
    setSchedulesError("");
    try {
      let savedWorkflow = workflow;
      if (isDirty) {
        savedWorkflow = await saveWorkflow();
      }
      if (!savedWorkflow || !validateExecutableGraph(savedWorkflow, "schedule")) {
        setSchedulesError(
          "Save a workflow with exactly one Schedule trigger before creating a schedule.",
        );
        return;
      }
      await workflowService.createSchedule(workflowId, {
        name: "Hourly schedule",
        active: true,
        type: "interval",
        timezone: "UTC",
        intervalMinutes: 60,
      });
      await refreshSchedules();
    } catch (error) {
      setSchedulesError(error.message || "Unable to create schedule.");
    } finally {
      setSchedulesBusy(false);
    }
  }

  async function setScheduleActive(scheduleId, active) {
    setSchedulesBusy(true);
    setSchedulesError("");
    try {
      await workflowService.setScheduleActivation(workflowId, scheduleId, active);
      await refreshSchedules();
    } catch (error) {
      setSchedulesError(error.message || "Unable to update schedule.");
    } finally {
      setSchedulesBusy(false);
    }
  }

  async function cancelSchedule(scheduleId) {
    if (!globalThis.confirm("Cancel this schedule?")) {
      return;
    }
    setSchedulesBusy(true);
    setSchedulesError("");
    try {
      await workflowService.deleteSchedule(workflowId, scheduleId);
      await refreshSchedules();
    } catch (error) {
      setSchedulesError(error.message || "Unable to cancel schedule.");
    } finally {
      setSchedulesBusy(false);
    }
  }

  if (isLoading) {
    return (
      <main
        className="grid min-h-screen place-items-center gap-3 p-6 text-center text-[#525252]"
        role="status"
      >
        Loading workflow…
      </main>
    );
  }

  if (errorMessage || !workflow) {
    return (
      <main className="grid min-h-screen place-items-center content-center gap-3 p-6 text-center text-[#525252]">
        <p className="m-0 text-xs text-[#737373]">Workflow editor</p>
        <h1 className="m-0 text-2xl font-medium text-[#171717]">
          Workflow unavailable
        </h1>
        <p
          className="max-w-[480px] text-[13px] leading-[1.5] text-[#b42332]"
          role="alert"
        >
          {errorMessage || "This workflow could not be found."}
        </p>
        <Link
          className="inline-flex items-center gap-2 text-[13px] font-medium text-[#525252] no-underline hover:text-[#285dc4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
          to="/dashboard"
        >
          Back to dashboard
        </Link>
      </main>
    );
  }

  return (
    <main className="flex h-screen min-h-0 flex-col overflow-hidden bg-[#fafafa] text-[#171717]">
      <header className="flex min-h-16 shrink-0 items-center gap-4 border-b border-[#e5e5e7] bg-white px-6 py-3 max-[760px]:flex-wrap max-[760px]:gap-3 max-[760px]:px-4 max-[760px]:py-3">
        <Link
          aria-label="Back to dashboard"
          className="inline-flex shrink-0 items-center gap-2 text-[13px] font-medium text-[#525252] no-underline hover:text-[#285dc4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
          to="/dashboard"
        >
          <ArrowLeftGlyph />
          <span>Dashboard</span>
        </Link>

        <div className="min-w-0 flex-1 max-[760px]:order-2 max-[760px]:basis-[calc(100%-130px)]">
          <h1 className="mb-1 truncate text-base font-medium text-[#171717]">
            {workflow.name}
          </h1>
          <p className="truncate text-[13px] text-[#737373]">
            {workflow.description || "No description"}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-3 max-[760px]:ml-auto">
          <span
            className={`text-xs ${
              isDirty ? "text-[#a46113]" : "text-[#737373]"
            } max-[760px]:hidden`}
          >
            {isSaving
              ? "Saving…"
              : isDirty
                ? "Unsaved changes"
                : "All changes saved"}
          </span>
          <button
            className="min-h-10 rounded-lg border border-transparent bg-[#285dc4] px-4 text-[13px] font-medium text-white hover:bg-[#214eaa] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!isDirty || isSaving}
            onClick={saveWorkflow}
            type="button"
          >
            {isSaving ? "Saving…" : "Save workflow"}
          </button>
          <button
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[#d4d4d8] bg-white px-4 text-[13px] font-medium text-[#404040] hover:border-[#a1a1aa] hover:bg-[#f4f4f5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={isSaving || isExecuting || isWebhookBusy}
            onClick={() => {
              setExecutionError("");
              setShowExecutionDialog(true);
            }}
            type="button"
          >
            <PlayGlyph />
            Run workflow
          </button>
        </div>
      </header>

      {saveError && (
        <p
          className="border-b border-[#fecaca] bg-[#fef2f2] px-6 py-3 text-[13px] text-[#b42332]"
          role="alert"
        >
          {saveError}
        </p>
      )}

      {showExecutionDialog && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/25 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.currentTarget === event.target)
              setShowExecutionDialog(false);
          }}
        >
          <section
            aria-labelledby="execution-dialog-title"
            aria-modal="true"
            className="max-h-[88vh] w-full max-w-[620px] overflow-auto rounded-xl border border-[#e5e5e7] bg-white p-6 shadow-[0_8px_24px_rgba(23,23,23,0.12)]"
            role="dialog"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="m-0 text-xs text-[#737373]">Manual execution</p>
                <h2
                  className="mt-1 text-lg font-medium text-[#171717]"
                  id="execution-dialog-title"
                >
                  Run workflow
                </h2>
              </div>
              <button
                aria-label="Close execution dialog"
                className="grid size-9 place-items-center rounded-lg border border-[#d4d4d8] text-[#525252]"
                onClick={() => setShowExecutionDialog(false)}
                type="button"
              >
                ×
              </button>
            </div>

            {isDirty && (
              <p className="mt-4 rounded-lg border border-[#eadcae] bg-[#fff9e9] px-4 py-3 text-[13px] leading-[1.5] text-[#805f1c]">
                Unsaved changes are present. The workflow will be saved before
                execution; it will not run if saving fails.
              </p>
            )}

            <label className="mt-4 grid gap-2 text-[13px] font-medium text-[#525252]">
              <span>Optional JSON input</span>
              <textarea
                className="min-h-32 w-full resize-y rounded-lg border border-[#d4d4d8] px-3 py-2 font-mono text-[13px] font-normal leading-[1.5] text-[#404040] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                onChange={(event) => setExecutionInput(event.target.value)}
                value={executionInput}
              />
            </label>

            {executionError && (
              <p className="mt-3 text-[13px] text-[#b42332]" role="alert">
                {executionError}
              </p>
            )}

            <button
              className="mt-4 min-h-10 w-full rounded-lg border border-transparent bg-[#285dc4] px-4 text-[13px] font-medium text-white hover:bg-[#214eaa] disabled:cursor-not-allowed disabled:opacity-50"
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
              <div className="mt-6 rounded-xl border border-[#e5e5e7] bg-[#f4f4f5] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="m-0 text-sm font-medium text-[#171717]">
                    Latest execution
                  </h3>
                  <span
                    className={`rounded-md px-2 py-1 text-xs font-medium ${
                      latestExecution.status === "Success"
                        ? "bg-[#e9f7ef] text-[#24784e]"
                        : "bg-[#fdeced] text-[#b42332]"
                    }`}
                  >
                    {latestExecution.status || "Unknown"}
                  </span>
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-xs text-[#525252]">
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
                    <p className="mb-1 text-xs font-medium text-[#525252]">
                      Result
                    </p>
                    <pre className="max-h-[160px] overflow-auto whitespace-pre-wrap break-all rounded-lg border border-[#e5e5e7] bg-white p-3 text-xs text-[#404040]">
                      {latestExecution.result == null
                        ? "No result"
                        : JSON.stringify(latestExecution.result, null, 2)}
                    </pre>
                  </div>
                  {latestExecution.error && (
                    <div>
                      <p className="mb-1 text-xs font-medium text-[#b42332]">
                        Error
                      </p>
                      <pre className="max-h-[160px] overflow-auto whitespace-pre-wrap break-all rounded-lg border border-[#fecaca] bg-[#fef2f2] p-3 text-xs text-[#b42332]">
                        {JSON.stringify(latestExecution.error, null, 2)}
                      </pre>
                    </div>
                  )}
                  {Array.isArray(latestExecution.nodeLogs) &&
                    latestExecution.nodeLogs.length > 0 && (
                      <div>
                        <p className="mb-1 text-xs font-medium text-[#525252]">
                          Node logs
                        </p>
                        <pre className="max-h-[220px] overflow-auto whitespace-pre-wrap break-all rounded-lg border border-[#e5e5e7] bg-white p-3 text-xs text-[#404040]">
                          {JSON.stringify(latestExecution.nodeLogs, null, 2)}
                        </pre>
                      </div>
                    )}
                  {Array.isArray(latestExecution.warnings) &&
                    latestExecution.warnings.length > 0 && (
                      <div>
                        <p className="mb-1 text-xs font-medium text-[#805f1c]">
                          Warnings
                        </p>
                        <pre className="max-h-[160px] overflow-auto whitespace-pre-wrap break-all rounded-lg border border-[#eadcae] bg-[#fff9e9] p-3 text-xs text-[#805f1c]">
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

      <div className="grid min-h-0 flex-1 grid-cols-[220px_minmax(300px,1fr)_285px] overflow-hidden max-[950px]:grid-cols-[185px_minmax(260px,1fr)_250px] max-[760px]:grid-cols-1 max-[760px]:grid-rows-[minmax(0,0.8fr)_minmax(0,1.4fr)_minmax(0,1fr)]">
        <aside
          aria-label="Node library"
          className="min-h-0 min-w-0 overflow-y-auto overscroll-contain border-r border-[#e5e5e7] bg-white px-4 py-6 max-[950px]:px-4 max-[760px]:border-r-0 max-[760px]:border-b max-[760px]:p-4"
        >
          <div>
            <p className="m-0 text-xs text-[#737373]">Build</p>
            <h2 className="mt-1 text-base font-medium text-[#171717]">
              Add nodes
            </h2>
          </div>
          <p className="my-3 text-[13px] leading-[1.5] text-[#525252]">
            Drag a node onto the canvas or select it to add.
          </p>
          <div className="grid gap-2 max-[760px]:grid-cols-3">
            {paletteNodes.map((item) => (
              <button
                className="flex min-h-[68px] min-w-0 cursor-grab items-center gap-3 rounded-lg border border-[#e5e5e7] bg-white px-3 py-3 text-left text-[#404040] transition-[background-color,border-color] duration-[140ms] hover:border-[#a1a1aa] hover:bg-[#f4f4f5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] active:cursor-grabbing max-[760px]:min-h-12 max-[760px]:gap-2 max-[760px]:px-2 max-[760px]:py-2 motion-reduce:transition-none"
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
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#f4f4f5] text-[#525252]">
                  <WorkflowNodeIcon type={item.type} />
                </span>
                <span className="grid min-w-0 flex-1 gap-1">
                  <strong className="text-[13px] font-medium">
                    {item.title}
                  </strong>
                  <small className="truncate text-xs text-[#737373] max-[760px]:hidden">
                    {item.description}
                  </small>
                </span>
                <span className="text-[#737373] max-[760px]:hidden">
                  <DragGlyph />
                </span>
              </button>
            ))}
          </div>
          <p className="mt-5 rounded-lg bg-[#f4f4f5] p-3 text-xs leading-[1.5] text-[#525252] max-[760px]:mt-3">
            Cycles and converging branches are not supported.
          </p>
        </aside>

        <section
          aria-label="Workflow canvas"
          className="relative min-h-0 min-w-0 overflow-hidden bg-[#fafafa]"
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
              selectedNodeId={selectedNodeId}
              edges={edges}
              nodes={nodes}
            />
          </ReactFlowProvider>
          {saveError && (
            <p
              className="absolute bottom-3 right-3 m-0 max-w-[min(320px,75%)] rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-xs text-[#b42332]"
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
          schedules={schedules}
          schedulesBusy={schedulesBusy}
          schedulesError={schedulesError}
          onCreateSchedule={createSchedule}
          onSetScheduleActive={setScheduleActive}
          onDeleteSchedule={cancelSchedule}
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

function ArrowLeftGlyph() {
  return (
    <svg
      aria-hidden="true"
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.5"
      viewBox="0 0 24 24"
    >
      <path d="m15 18-6-6 6-6M9 12h11" />
    </svg>
  );
}

function PlayGlyph() {
  return (
    <svg
      aria-hidden="true"
      className="size-4"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.5"
      viewBox="0 0 24 24"
    >
      <path d="m8 5 11 7-11 7V5Z" />
    </svg>
  );
}

function DragGlyph() {
  return (
    <svg
      aria-hidden="true"
      className="size-4"
      fill="currentColor"
      viewBox="0 0 16 16"
    >
      <circle cx="5" cy="3" r="1" />
      <circle cx="11" cy="3" r="1" />
      <circle cx="5" cy="8" r="1" />
      <circle cx="11" cy="8" r="1" />
      <circle cx="5" cy="13" r="1" />
      <circle cx="11" cy="13" r="1" />
    </svg>
  );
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
    ["unknown"].includes(triggerType) ||
    !["manual", "webhook", "schedule"].includes(triggerType)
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
