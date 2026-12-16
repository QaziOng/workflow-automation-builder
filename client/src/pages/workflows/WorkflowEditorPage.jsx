import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  addEdge,
  MarkerType,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
} from "@xyflow/react";

import NodeConfigurationPanel from "../../features/workflows/components/NodeConfigurationPanel.jsx";
import { useConfirmDialog } from "../../components/common/ConfirmDialog.jsx";
import WorkflowCanvas from "../../features/workflows/components/WorkflowCanvas.jsx";
import WorkflowNodeIcon from "../../features/workflows/components/WorkflowNodeIcon.jsx";
import { API_BASE_URL } from "../../services/apiClient.js";
import * as workflowService from "../../services/workflowService.js";
import { commitScheduleDrafts } from "../../utils/schedule-drafts.js";
import {
  moveNodePaletteItem,
  normalizeNodePaletteOrder,
} from "../../utils/node-palette-order.js";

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
const paletteOrderStorageKey = "workflow-node-palette-order";

function WorkflowEditorPage() {
  const { id } = useParams();

  return <WorkflowEditor key={id} workflowId={id} />;
}

function WorkflowEditor({ workflowId }) {
  const navigate = useNavigate();
  const { confirm, dialog: confirmationDialog } = useConfirmDialog();
  const [workflow, setWorkflow] = useState(null);
  const [paletteOrder, setPaletteOrder] = useState(() => {
    try {
      const savedOrder = globalThis.localStorage.getItem(
        paletteOrderStorageKey,
      );
      return normalizeNodePaletteOrder(
        savedOrder ? JSON.parse(savedOrder) : [],
        paletteNodes.map(({ type }) => type),
      );
    } catch (error) {
      console.error("Unable to load node palette order.", error);
      return paletteNodes.map(({ type }) => type);
    }
  });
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
  const [showHistoryDialog, setShowHistoryDialog] = useState(false);
  const [executionHistory, setExecutionHistory] = useState([]);
  const [executionHistoryLoading, setExecutionHistoryLoading] = useState(false);
  const [executionHistoryError, setExecutionHistoryError] = useState("");
  const [executionHistoryPage, setExecutionHistoryPage] = useState(1);
  const [executionHistoryHasNext, setExecutionHistoryHasNext] = useState(false);
  const [selectedExecution, setSelectedExecution] = useState(null);
  const [selectedExecutionLoading, setSelectedExecutionLoading] =
    useState(false);
  const [webhookCredential, setWebhookCredential] = useState("");
  const [isWebhookBusy, setIsWebhookBusy] = useState(false);
  const [webhookError, setWebhookError] = useState("");
  const [schedules, setSchedules] = useState([]);
  const [schedulesPage, setSchedulesPage] = useState(1);
  const [schedulesHasNext, setSchedulesHasNext] = useState(false);
  const [schedulesBusy, setSchedulesBusy] = useState(false);
  const [schedulesLoading, setSchedulesLoading] = useState(false);
  const [schedulesWorkflowId, setSchedulesWorkflowId] = useState(null);
  const [schedulesError, setSchedulesError] = useState("");
  const [schedulesLoadError, setSchedulesLoadError] = useState("");
  const [pendingScheduleChanges, setPendingScheduleChanges] = useState([]);
  const canManage = Boolean(workflow?.permissions?.canManage);
  const canExecute = Boolean(workflow?.permissions?.canExecute);
  const hasUnsavedChanges = isDirty || pendingScheduleChanges.length > 0;
  const orderedPaletteNodes = paletteOrder
    .map((type) => paletteNodes.find((item) => item.type === type))
    .filter(Boolean);

  useEffect(() => {
    try {
      globalThis.localStorage.setItem(
        paletteOrderStorageKey,
        JSON.stringify(paletteOrder),
      );
    } catch (error) {
      console.error("Unable to save node palette order.", error);
    }
  }, [paletteOrder]);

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
    if (!hasUnsavedChanges) {
      return;
    }

    const historyState = window.history.state || {};
    window.history.pushState(
      {
        ...historyState,
        idx: (historyState.idx ?? 0) + 1,
        workflowDirtyGuard: workflowId,
      },
      "",
      window.location.href,
    );

    let isConfirmingLeave = false;

    async function handlePopState() {
      if (isConfirmingLeave) return;
      isConfirmingLeave = true;
      const confirmed = await confirm({
        title: "Leave without saving?",
        message: "Leaving now will discard your unsaved changes.",
        confirmLabel: "Leave editor",
        cancelLabel: "Stay in editor",
      });
      if (!confirmed) {
        const currentState = window.history.state || {};
        window.history.pushState(
          {
            ...currentState,
            idx: (currentState.idx ?? 0) + 1,
            workflowDirtyGuard: workflowId,
          },
          "",
          window.location.href,
        );
        isConfirmingLeave = false;
        return;
      }

      window.removeEventListener("popstate", handlePopState);
      window.history.back();
    }

    function handleBeforeUnload(event) {
      event.preventDefault();
      event.returnValue = "";
    }

    window.addEventListener("popstate", handlePopState);
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      if (window.history.state?.workflowDirtyGuard === workflowId) {
        window.history.back();
      }
    };
  }, [confirm, hasUnsavedChanges, workflowId]);

  useEffect(() => {
    let isMounted = true;
    workflowService
      .listSchedules(workflowId, { page: 1, limit: 3 })
      .then((result) => {
        if (isMounted) {
          setSchedules(
            Array.isArray(result?.schedules) ? result.schedules : [],
          );
          setSchedulesPage(result?.pagination?.page || 1);
          setSchedulesHasNext(Boolean(result?.pagination?.hasNextPage));
          setSchedulesWorkflowId(workflowId);
          setSchedulesLoadError("");
        }
      })
      .catch((error) => {
        if (isMounted) {
          setSchedules([]);
          setSchedulesPage(1);
          setSchedulesHasNext(false);
          setSchedulesWorkflowId(workflowId);
          setSchedulesLoadError(error.message || "Unable to load schedules.");
        }
      });
    return () => {
      isMounted = false;
    };
  }, [workflowId]);

  const selectedNode = nodes.find((node) => node.id === selectedNodeId) || null;
  const schedulesWithDrafts = [
    ...schedules.map((schedule) => {
      const change = pendingScheduleChanges.find(
        (pending) => pending.key === schedule._id,
      );
      if (!change) {
        return schedule;
      }
      return {
        ...schedule,
        ...(change.operation === "update" ? change.details : {}),
        _draftAction: change.operation,
        _draftKey: change.key,
      };
    }),
    ...pendingScheduleChanges
      .filter((change) => change.operation === "create")
      .map((change) => ({
        ...change.details,
        _id: change.key,
        _draftAction: change.operation,
        _draftKey: change.key,
        status: change.details.active ? "active" : "paused",
      })),
  ];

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

  function handlePaletteDrop(event, targetType) {
    const draggedType = event.dataTransfer.getData(
      "application/workflow-palette",
    );
    if (!draggedType) {
      return;
    }

    event.preventDefault();
    setPaletteOrder((currentOrder) =>
      moveNodePaletteItem(currentOrder, draggedType, targetType),
    );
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

  async function deleteNode(nodeId) {
    const node = nodes.find(({ id }) => id === nodeId);
    if (!node) return;

    const confirmed = await confirm({
      title: "Delete node?",
      message: `Delete "${node.data?.label || node.type}"? This change will not be saved until you save the workflow.`,
      confirmLabel: "Delete node",
      destructive: true,
    });
    if (!confirmed) {
      return;
    }

    setNodes((currentNodes) =>
      currentNodes.filter((currentNode) => currentNode.id !== nodeId),
    );
    setEdges((currentEdges) =>
      currentEdges.filter(
        (edge) => edge.source !== nodeId && edge.target !== nodeId,
      ),
    );
    setSelectedNodeId(null);
    setIsDirty(true);
    setSaveError("");
  }

  async function deleteSelectedNode() {
    if (selectedNode) {
      await deleteNode(selectedNode.id);
    }
  }

  async function persistWorkflowGraph() {
    const savedWorkflow = await workflowService.updateWorkflow(workflowId, {
      nodes: stripNodeInternals(nodes),
      edges: stripEdgeInternals(edges),
    });
    setWorkflow(savedWorkflow);
    setNodes(Array.isArray(savedWorkflow.nodes) ? savedWorkflow.nodes : []);
    setEdges(Array.isArray(savedWorkflow.edges) ? savedWorkflow.edges : []);
    setIsDirty(false);
    return savedWorkflow;
  }

  async function saveWorkflow() {
    if (
      !canManage ||
      isSaving ||
      (!isDirty && pendingScheduleChanges.length === 0)
    ) {
      return null;
    }

    setIsSaving(true);
    setSaveError("");
    let hasCommittedChanges = false;
    try {
      const currentGraph = {
        nodes: stripNodeInternals(nodes),
        edges: stripEdgeInternals(edges),
      };
      if (
        pendingScheduleChanges.some(
          (change) => change.operation === "create",
        ) &&
        !validateExecutableGraph(currentGraph, "schedule")
      ) {
        setSaveError(
          "A schedule requires exactly one valid Schedule trigger. Fix the workflow before saving.",
        );
        return null;
      }

      let savedWorkflow = workflow;
      if (isDirty) {
        savedWorkflow = await persistWorkflowGraph();
        hasCommittedChanges = true;
      }

      await commitScheduleDrafts(
        workflowId,
        pendingScheduleChanges,
        (change, savedSchedule) => {
          hasCommittedChanges = true;
          setPendingScheduleChanges((current) =>
            current.filter((pending) => pending.key !== change.key),
          );
          if (change.operation === "create" && savedSchedule?._id) {
            setSchedules((current) => [savedSchedule, ...current]);
          } else if (change.operation === "update") {
            replaceScheduleInList(savedSchedule);
          } else if (change.operation === "delete") {
            setSchedules((current) =>
              current.filter((schedule) => schedule._id !== change.key),
            );
          }
        },
      );
      if (pendingScheduleChanges.length > 0) {
        await refreshSchedules();
      }
      return savedWorkflow;
    } catch (error) {
      if (hasCommittedChanges) {
        await refreshSchedules();
      }
      setSaveError(
        hasCommittedChanges
          ? `Some changes were saved, but remaining changes could not be saved. ${error.message || "Try again."}`
          : error.message || "Unable to save workflow changes.",
      );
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

  async function loadExecutionHistory(page) {
    setExecutionHistoryLoading(true);
    setExecutionHistoryError("");
    try {
      const result = await workflowService.listExecutions(workflowId, {
        page,
        limit: 20,
      });
      const executions = Array.isArray(result.executions)
        ? result.executions
        : [];
      setExecutionHistory((current) =>
        page === 1 ? executions : [...current, ...executions],
      );
      setExecutionHistoryPage(result.pagination?.page || page);
      setExecutionHistoryHasNext(Boolean(result.pagination?.hasNextPage));
      if (page === 1) {
        setSelectedExecution(null);
      }
    } catch (error) {
      setExecutionHistoryError(
        error.message || "Unable to load execution history.",
      );
    } finally {
      setExecutionHistoryLoading(false);
    }
  }

  async function openExecutionDetail(executionId) {
    setSelectedExecutionLoading(true);
    try {
      const execution = await workflowService.getExecution(executionId);
      setSelectedExecution(execution);
    } catch (error) {
      setExecutionHistoryError(
        error.message || "Unable to load execution details.",
      );
    } finally {
      setSelectedExecutionLoading(false);
    }
  }

  async function runWorkflow() {
    if (!canExecute) {
      return;
    }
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
    if (isDirty) {
      setExecutionError("Save the workflow before running it.");
      return;
    }

    setExecutionError("");
    setIsExecuting(true);

    try {
      if (!validateExecutableGraph(workflow, "manual")) {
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
    if (isDirty) {
      setWebhookError("Save the workflow before changing activation.");
      return;
    }

    setIsWebhookBusy(true);
    setWebhookError("");
    try {
      if (active) {
        const validation = validateExecutableGraph(workflow, "webhook");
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
    const confirmed = await confirm({
      title: "Revoke webhook credential?",
      message: "Revocation will deactivate the webhook.",
      confirmLabel: "Revoke credential",
      destructive: true,
    });
    if (!confirmed) {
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
    setSchedulesLoading(true);
    setSchedulesLoadError("");
    try {
      const result = await workflowService.listSchedules(workflowId, {
        page: 1,
        limit: 3,
      });
      setSchedules(Array.isArray(result?.schedules) ? result.schedules : []);
      setSchedulesPage(result?.pagination?.page || 1);
      setSchedulesHasNext(Boolean(result?.pagination?.hasNextPage));
      setSchedulesWorkflowId(workflowId);
    } catch (error) {
      setSchedulesWorkflowId(workflowId);
      setSchedulesLoadError(error.message || "Unable to load schedules.");
    } finally {
      setSchedulesLoading(false);
    }
  }

  async function loadMoreSchedules() {
    if (schedulesLoading || schedulesBusy || !schedulesHasNext) {
      return;
    }
    setSchedulesLoading(true);
    setSchedulesLoadError("");
    try {
      const result = await workflowService.listSchedules(workflowId, {
        page: schedulesPage + 1,
      });
      const nextSchedules = Array.isArray(result?.schedules)
        ? result.schedules
        : [];
      setSchedules((current) => [...current, ...nextSchedules]);
      setSchedulesPage(result?.pagination?.page || schedulesPage + 1);
      setSchedulesHasNext(Boolean(result?.pagination?.hasNextPage));
      setSchedulesWorkflowId(workflowId);
    } catch (error) {
      setSchedulesWorkflowId(workflowId);
      setSchedulesLoadError(error.message || "Unable to load schedules.");
    } finally {
      setSchedulesLoading(false);
    }
  }

  function replaceScheduleInList(schedule) {
    if (!schedule?._id) {
      return;
    }
    setSchedules((current) =>
      current.map((item) => (item._id === schedule._id ? schedule : item)),
    );
  }

  function createSchedule(details) {
    if (schedulesBusy || isSaving) {
      return false;
    }
    const currentGraph = {
      nodes: stripNodeInternals(nodes),
      edges: stripEdgeInternals(edges),
    };
    if (!validateExecutableGraph(currentGraph, "schedule")) {
      setSchedulesError(
        "A schedule requires exactly one valid Schedule trigger.",
      );
      return false;
    }

    setPendingScheduleChanges((current) => [
      ...current,
      {
        key: createId("schedule"),
        operation: "create",
        details,
      },
    ]);
    setSchedulesError("");
    setSaveError("");
    return true;
  }

  function updateSchedule(scheduleId, details) {
    if (schedulesBusy || isSaving) {
      return false;
    }
    setPendingScheduleChanges((current) => {
      const existing = current.find((change) => change.key === scheduleId);
      if (existing?.operation === "create") {
        return current.map((change) =>
          change.key === scheduleId ? { ...change, details } : change,
        );
      }
      return [
        ...current.filter((change) => change.key !== scheduleId),
        { key: scheduleId, operation: "update", details },
      ];
    });
    setSchedulesError("");
    setSaveError("");
    return true;
  }

  function discardScheduleChange(scheduleId) {
    setPendingScheduleChanges((current) =>
      current.flatMap((change) => {
        if (change.key !== scheduleId) {
          return [change];
        }
        return change.operation === "delete" && change.previousChange
          ? [change.previousChange]
          : [];
      }),
    );
    setSaveError("");
  }

  async function setScheduleActive(scheduleId, active) {
    if (schedulesBusy) {
      return;
    }
    setSchedulesBusy(true);
    setSchedulesError("");
    try {
      const updated = await workflowService.setScheduleActivation(
        workflowId,
        scheduleId,
        active,
      );
      replaceScheduleInList(updated);
      await refreshSchedules();
    } catch (error) {
      await refreshSchedules();
      setSchedulesError(error.message || "Unable to update schedule.");
    } finally {
      setSchedulesBusy(false);
    }
  }

  async function cancelSchedule(scheduleId) {
    if (schedulesBusy) {
      return;
    }
    const confirmed = await confirm({
      title: "Cancel schedule?",
      message: "This schedule will no longer run.",
      confirmLabel: "Cancel schedule",
      destructive: true,
    });
    if (!confirmed) {
      return;
    }
    setSchedulesBusy(true);
    setSchedulesError("");
    try {
      await workflowService.cancelSchedule(workflowId, scheduleId);
      setSchedules((current) =>
        current.map((schedule) =>
          schedule._id === scheduleId
            ? { ...schedule, active: false, status: "cancelled" }
            : schedule,
        ),
      );
      await refreshSchedules();
    } catch (error) {
      await refreshSchedules();
      setSchedulesError(error.message || "Unable to cancel schedule.");
    } finally {
      setSchedulesBusy(false);
    }
  }

  async function deleteSchedule(scheduleId) {
    if (schedulesBusy || isSaving) {
      return;
    }
    const confirmed = await confirm({
      title: "Delete schedule?",
      message: "It will be deleted when you save the workflow.",
      confirmLabel: "Delete schedule",
      destructive: true,
    });
    if (!confirmed) {
      return;
    }
    setPendingScheduleChanges((current) => {
      const existing = current.find((change) => change.key === scheduleId);
      if (existing?.operation === "create") {
        return current.filter((change) => change.key !== scheduleId);
      }
      return [
        ...current.filter((change) => change.key !== scheduleId),
        {
          key: scheduleId,
          operation: "delete",
          previousChange: existing?.operation === "update" ? existing : null,
        },
      ];
    });
    setSchedulesError("");
    setSaveError("");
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
          onClick={async (event) => {
            if (
              !hasUnsavedChanges ||
              event.defaultPrevented ||
              event.button !== 0 ||
              event.metaKey ||
              event.altKey ||
              event.ctrlKey ||
              event.shiftKey
            ) {
              return;
            }

            event.preventDefault();
            const confirmed = await confirm({
              title: "Leave without saving?",
              message: "Leaving now will discard your unsaved changes.",
              confirmLabel: "Leave editor",
              cancelLabel: "Stay in editor",
            });
            if (confirmed) navigate("/dashboard");
          }}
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
              hasUnsavedChanges ? "text-[#a46113]" : "text-[#737373]"
            } max-[760px]:hidden`}
          >
            {isSaving
              ? "Saving…"
              : hasUnsavedChanges
                ? "Unsaved changes"
                : "All changes saved"}
          </span>
          {canManage && (
            <button
            className="cursor-pointer min-h-10 rounded-lg border border-transparent bg-[#285dc4] px-4 text-[13px] font-medium text-white hover:bg-[#214eaa] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!hasUnsavedChanges || isSaving}
            onClick={saveWorkflow}
            type="button"
          >
            {isSaving ? "Saving…" : "Save workflow"}
            </button>
          )}
          <button
            className="cursor-pointer inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[#d4d4d8] bg-white px-4 text-[13px] font-medium text-[#404040] hover:border-[#a1a1aa] hover:bg-[#f4f4f5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] disabled:cursor-not-allowed disabled:opacity-50"
            onClick={() => {
              setShowHistoryDialog(true);
              loadExecutionHistory(1);
            }}
            type="button"
          >
            Execution history
            </button>
          {canExecute && <button
            className="cursor-pointer inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[#d4d4d8] bg-white px-4 text-[13px] font-medium text-[#404040] hover:border-[#a1a1aa] hover:bg-[#f4f4f5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={isSaving || isExecuting || isWebhookBusy}
            onClick={() => {
              setExecutionError("");
              setShowExecutionDialog(true);
            }}
            type="button"
          >
            <PlayGlyph />
            Run workflow
          </button>}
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
                Save your workflow before running it. Unsaved changes will not
                be saved by this action.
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
              className="cursor-pointer mt-4 min-h-10 w-full rounded-lg border border-transparent bg-[#285dc4] px-4 text-[13px] font-medium text-white hover:bg-[#214eaa] disabled:cursor-not-allowed disabled:opacity-50"
              disabled={isDirty || isSaving || isExecuting || isWebhookBusy}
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

      {showHistoryDialog && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-black/25 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.currentTarget === event.target)
              setShowHistoryDialog(false);
          }}
        >
          <section
            aria-labelledby="history-dialog-title"
            aria-modal="true"
            className="flex h-[88vh] max-h-[720px] w-full max-w-[900px] flex-col overflow-hidden rounded-xl border border-[#e5e5e7] bg-white shadow-[0_8px_24px_rgba(23,23,23,0.12)]"
            role="dialog"
          >
            <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[#e5e5e7] p-5">
              <div>
                <h2
                  className="m-0 text-lg font-medium text-[#171717]"
                  id="history-dialog-title"
                >
                  Execution history
                </h2>
                <p className="mt-1 text-[13px] text-[#737373]">
                  {workflow.name}
                </p>
              </div>
              <button
                aria-label="Close execution history"
                className="cursor-pointer grid size-9 place-items-center rounded-lg border border-[#d4d4d8] hover:bg-[#f4f4f5] text-[#525252] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                onClick={() => setShowHistoryDialog(false)}
                type="button"
              >
                ×
              </button>
            </div>

            <div className="grid min-h-0 flex-1 grid-cols-[300px_minmax(0,1fr)] overflow-hidden max-[760px]:grid-cols-1 max-[760px]:grid-rows-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
              <aside className="min-h-0 overflow-y-auto overscroll-contain border-r border-[#e5e5e7] p-4 max-[760px]:border-r-0 max-[760px]:border-b">
                {executionHistoryLoading && executionHistory.length === 0 ? (
                  <p className="m-0 text-[13px] text-[#737373]" role="status">
                    Loading executions…
                  </p>
                ) : executionHistoryError ? (
                  <div className="grid gap-3">
                    <p className="m-0 text-[13px] text-[#b42332]" role="alert">
                      {executionHistoryError}
                    </p>
                    <button
                      className="min-h-9 rounded-lg border border-[#d4d4d8] bg-white px-3 text-xs font-medium"
                      onClick={() => loadExecutionHistory(1)}
                      type="button"
                    >
                      Retry
                    </button>
                  </div>
                ) : executionHistory.length === 0 ? (
                  <p className="m-0 text-[13px] text-[#737373]">
                    No executions recorded for this workflow.
                  </p>
                ) : (
                  <div className="grid gap-2">
                    {executionHistory.map((execution) => (
                      <button
                        className={`grid gap-2 rounded-lg border p-3 text-left ${
                          selectedExecution?._id === execution._id
                            ? "border-[#356fe0] bg-[#eef4ff]"
                            : "border-[#e5e5e7] bg-white hover:bg-[#f4f4f5]"
                        } focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]`}
                        key={execution._id}
                        onClick={() => openExecutionDetail(execution._id)}
                        type="button"
                      >
                        <span className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-[#404040]">
                            {executionTriggerLabel(execution.triggerType)}
                          </span>
                          <span
                            className={executionStatusClasses(execution.status)}
                          >
                            {execution.status}
                          </span>
                        </span>
                        <span className="text-xs text-[#737373]">
                          {formatExecutionDate(execution, "startedAt")}
                        </span>
                      </button>
                    ))}
                    {executionHistoryHasNext && (
                      <button
                        className="cursor-pointer min-h-9 rounded-lg border border-[#d4d4d8] bg-white px-3 text-xs font-medium text-[#404040] disabled:opacity-50"
                        disabled={executionHistoryLoading}
                        onClick={() =>
                          loadExecutionHistory(executionHistoryPage + 1)
                        }
                        type="button"
                      >
                        {executionHistoryLoading ? "Loading…" : "Load more"}
                      </button>
                    )}
                  </div>
                )}
              </aside>

              <div className="min-h-0 overflow-y-auto overscroll-contain p-5">
                {selectedExecutionLoading ? (
                  <p className="m-0 text-[13px] text-[#737373]" role="status">
                    Loading execution details…
                  </p>
                ) : selectedExecution ? (
                  <ExecutionDetail execution={selectedExecution} />
                ) : (
                  <p className="m-0 text-[13px] text-[#737373]">
                    Select an execution to inspect it.
                  </p>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      <div
        className={`grid min-h-0 flex-1 overflow-hidden ${
          canManage
            ? "grid-cols-[220px_minmax(300px,1fr)_285px] max-[950px]:grid-cols-[185px_minmax(260px,1fr)_250px] max-[760px]:grid-cols-1 max-[760px]:grid-rows-[minmax(0,0.8fr)_minmax(0,1.4fr)_minmax(0,1fr)]"
            : "grid-cols-[minmax(300px,1fr)_285px] max-[760px]:grid-cols-1 max-[760px]:grid-rows-[minmax(0,1fr)_minmax(0,0.7fr)]"
        }`}
      >
        {canManage && (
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
            {orderedPaletteNodes.map((item) => (
              <div
                className="flex min-h-[68px] min-w-0 items-center gap-1 rounded-lg border border-[#e5e5e7] bg-white px-2 py-2 transition-[background-color,border-color] duration-[140ms] hover:border-[#a1a1aa] hover:bg-[#f4f4f5] max-[760px]:min-h-12 max-[760px]:gap-1 motion-reduce:transition-none"
                key={item.type}
                onDragOver={(event) => {
                  if (
                    Array.from(event.dataTransfer.types).includes(
                      "application/workflow-palette",
                    )
                  ) {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                  }
                }}
                onDrop={(event) => handlePaletteDrop(event, item.type)}
              >
                <button
                  className="flex min-h-[52px] min-w-0 flex-1 cursor-grab items-center gap-3 rounded-md px-1 text-left text-[#404040] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] active:cursor-grabbing max-[760px]:min-h-10 max-[760px]:gap-2 max-[760px]:px-0"
                  onClick={() => addNode(item.type)}
                  draggable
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
                </button>
                <button
                  aria-keyshortcuts="ArrowUp ArrowDown"
                  aria-label={`Reorder ${item.title} node. Use Up and Down arrow keys to change its position.`}
                  className="grid size-8 shrink-0 cursor-grab place-items-center rounded-md text-[#737373] hover:bg-[#e5e5e7] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] active:cursor-grabbing"
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.setData(
                      "application/reactflow",
                      item.type,
                    );
                    event.dataTransfer.setData(
                      "application/workflow-palette",
                      item.type,
                    );
                    event.dataTransfer.effectAllowed = "move";
                  }}
                  onKeyDown={(event) => {
                    const targetType =
                      event.key === "ArrowUp"
                        ? paletteOrder[paletteOrder.indexOf(item.type) - 1]
                        : event.key === "ArrowDown"
                          ? paletteOrder[paletteOrder.indexOf(item.type) + 1]
                          : null;
                    if (targetType) {
                      event.preventDefault();
                      setPaletteOrder((currentOrder) =>
                        moveNodePaletteItem(
                          currentOrder,
                          item.type,
                          targetType,
                        ),
                      );
                    }
                  }}
                  type="button"
                >
                  <DragGlyph />
                </button>
              </div>
            ))}
          </div>
          <p className="mt-5 rounded-lg bg-[#f4f4f5] p-3 text-xs leading-[1.5] text-[#525252] max-[760px]:mt-3">
            Cycles and converging branches are not supported.
          </p>
        </aside>
        )}

        <section
          aria-label="Workflow canvas"
          className="relative min-h-0 min-w-0 overflow-hidden bg-[#fafafa]"
        >
          <ReactFlowProvider>
            <WorkflowCanvas
              canConnect={canConnect}
              editable={canManage}
              isReady={!isLoading}
              onAddNode={addNode}
              onConnect={handleConnect}
              onDeleteNode={deleteNode}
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
              {saveError}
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
          schedules={
            schedulesWorkflowId === workflowId ? schedulesWithDrafts : []
          }
          schedulesBusy={schedulesBusy || isSaving}
          schedulesLoading={
            schedulesLoading || schedulesWorkflowId !== workflowId
          }
          schedulesError={
            schedulesWorkflowId === workflowId ? schedulesError : ""
          }
          schedulesLoadError={
            schedulesWorkflowId === workflowId ? schedulesLoadError : ""
          }
          onRefreshSchedules={refreshSchedules}
          onCreateSchedule={createSchedule}
          onUpdateSchedule={updateSchedule}
          onDiscardScheduleChange={discardScheduleChange}
          onSetScheduleActive={setScheduleActive}
          onCancelSchedule={cancelSchedule}
          onDeleteSchedule={deleteSchedule}
          schedulesHasNext={
            schedulesWorkflowId === workflowId && schedulesHasNext
          }
          readOnly={!canManage}
          onLoadMoreSchedules={loadMoreSchedules}
        />
      </div>
      {confirmationDialog}
    </main>
  );
}

function executionTriggerLabel(triggerType) {
  if (triggerType === "schedule") return "Scheduled";
  if (triggerType === "webhook") return "Webhook";
  return "Manual";
}

function executionStatusClasses(status) {
  if (status === "Success")
    return "rounded-md bg-[#e9f7ef] px-2 py-1 text-xs font-medium text-[#24784e]";
  if (status === "Uncertain")
    return "rounded-md bg-[#fff4df] px-2 py-1 text-xs font-medium text-[#805f1c]";
  if (status === "Running")
    return "rounded-md bg-[#eef4ff] px-2 py-1 text-xs font-medium text-[#285dc4]";
  return "rounded-md bg-[#fdeced] px-2 py-1 text-xs font-medium text-[#b42332]";
}

function formatExecutionDate(execution, field) {
  const value = execution?.[field];
  if (!value) return "Unavailable";
  const options =
    execution.triggerType === "schedule" &&
    field === "scheduledFor" &&
    execution.scheduleTimezone
      ? { timeZone: execution.scheduleTimezone }
      : undefined;
  try {
    return new Date(value).toLocaleString(undefined, options);
  } catch {
    return new Date(value).toLocaleString();
  }
}

function ExecutionDetail({ execution }) {
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h3 className="m-0 text-sm font-medium text-[#171717]">
            {executionTriggerLabel(execution.triggerType)} execution
          </h3>
          <p className="mt-1 truncate text-xs text-[#737373]">
            {execution.snapshot?.name || "Workflow execution"}
          </p>
        </div>
        <span className={executionStatusClasses(execution.status)}>
          {execution.status || "Unknown"}
        </span>
      </div>

      {execution.status === "Uncertain" && (
        <p
          className="m-0 rounded-lg border border-[#eadcae] bg-[#fff9e9] px-3 py-2 text-xs leading-[1.5] text-[#805f1c]"
          role="status"
        >
          Outcome uncertain. This run may have completed external actions. It
          has not been retried or changed by the frontend.
        </p>
      )}

      <dl className="grid grid-cols-2 gap-3 text-xs text-[#525252]">
        <div>
          <dt className="font-semibold">Execution ID</dt>
          <dd className="mt-1 break-all">{execution._id}</dd>
        </div>
        <div>
          <dt className="font-semibold">Trigger</dt>
          <dd className="mt-1">
            {executionTriggerLabel(execution.triggerType)}
          </dd>
        </div>
        <div>
          <dt className="font-semibold">Started</dt>
          <dd className="mt-1">
            {formatExecutionDate(execution, "startedAt")}
          </dd>
        </div>
        <div>
          <dt className="font-semibold">Completed</dt>
          <dd className="mt-1">
            {formatExecutionDate(execution, "completedAt")}
          </dd>
        </div>
        <div>
          <dt className="font-semibold">Duration</dt>
          <dd className="mt-1">
            {execution.durationMs == null
              ? "Unavailable"
              : `${execution.durationMs} ms`}
          </dd>
        </div>
        {execution.triggerType === "schedule" && (
          <>
            <div>
              <dt className="font-semibold">Scheduled occurrence</dt>
              <dd className="mt-1">
                {formatExecutionDate(execution, "scheduledFor")}
              </dd>
            </div>
            <div>
              <dt className="font-semibold">Schedule timezone</dt>
              <dd className="mt-1">
                {execution.scheduleTimezone || "Unavailable"}
              </dd>
            </div>
          </>
        )}
      </dl>

      {execution.error && (
        <div>
          <p className="mb-1 text-xs font-medium text-[#b42332]">Error</p>
          <pre className="max-h-[180px] overflow-auto whitespace-pre-wrap break-all rounded-lg border border-[#fecaca] bg-[#fef2f2] p-3 text-xs text-[#b42332]">
            {JSON.stringify(execution.error, null, 2)}
          </pre>
        </div>
      )}
      {execution.result != null && (
        <div>
          <p className="mb-1 text-xs font-medium text-[#525252]">Result</p>
          <pre className="max-h-[180px] overflow-auto whitespace-pre-wrap break-all rounded-lg border border-[#e5e5e7] bg-[#f4f4f5] p-3 text-xs text-[#404040]">
            {JSON.stringify(execution.result, null, 2)}
          </pre>
        </div>
      )}
      {Array.isArray(execution.nodeLogs) && execution.nodeLogs.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-medium text-[#525252]">Node logs</p>
          <pre className="max-h-[220px] overflow-auto whitespace-pre-wrap break-all rounded-lg border border-[#e5e5e5] bg-[#f4f4f5] p-3 text-xs text-[#404040]">
            {JSON.stringify(execution.nodeLogs, null, 2)}
          </pre>
        </div>
      )}
    </div>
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
