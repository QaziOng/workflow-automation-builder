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
    } catch (error) {
      setSaveError(error.message || "Unable to save workflow.");
    } finally {
      setIsSaving(false);
    }
  }

  if (isLoading) {
    return (
      <main className="grid min-h-screen place-items-center gap-3 p-6 text-center text-[#64758c]" role="status">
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
        <p className="max-w-[480px] text-xs leading-[1.5] text-[#b42332]" role="alert">
          {errorMessage || "This workflow could not be found."}
        </p>
        <Link className="inline-flex items-center gap-2 text-xs font-semibold text-[#62738a] no-underline hover:text-[#285dc4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]" to="/dashboard">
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
        </div>
      </header>

      {saveError && (
        <p className="border-b border-[#f4c9cc] bg-[#fff2f2] px-6 py-[9px] text-[11px] text-[#b42332]" role="alert">
          {saveError}
        </p>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-[220px_minmax(300px,1fr)_285px] max-[950px]:grid-cols-[185px_minmax(260px,1fr)_250px] max-[760px]:grid-cols-1">
        <aside aria-label="Node library" className="min-w-0 border-r border-[#e1e8f0] bg-white px-4 py-[22px] max-[950px]:px-3 max-[760px]:border-r-0 max-[760px]:border-b max-[760px]:p-[15px]">
          <div>
            <p className="m-0 text-[9px] font-bold tracking-[0.13em] text-[#8c9aad]">
              BUILD
            </p>
            <h2 className="mt-1 text-sm font-bold text-[#2b3c53]">
              Add nodes
            </h2>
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
                <span aria-hidden="true" className="text-[15px] text-[#a2adba] max-[760px]:hidden">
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
            <p className="absolute bottom-3 right-3 m-0 max-w-[min(320px,75%)] rounded-md border border-[#f4c9cc] bg-[#fff2f2] px-[10px] py-2 text-[9px] text-[#a9202c]" role="alert">
              Save failed. Your changes remain on the canvas.
            </p>
          )}
        </section>

        <NodeConfigurationPanel
          node={selectedNode}
          onChange={updateSelectedNode}
          onConfigChange={updateSelectedNodeConfig}
          onDelete={deleteSelectedNode}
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

export default WorkflowEditorPage;
