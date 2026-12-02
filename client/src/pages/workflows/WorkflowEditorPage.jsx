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
import "../../features/workflows/workflow-editor.css";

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
      <main className="workflow-editor__message" role="status">
        Loading workflow…
      </main>
    );
  }

  if (errorMessage || !workflow) {
    return (
      <main className="workflow-editor__message">
        <p className="workflow-editor__eyebrow">WORKFLOW EDITOR</p>
        <h1>Workflow unavailable</h1>
        <p className="workflow-editor__error" role="alert">
          {errorMessage || "This workflow could not be found."}
        </p>
        <Link className="workflow-editor__back" to="/dashboard">
          Back to dashboard
        </Link>
      </main>
    );
  }

  return (
    <main className="workflow-editor">
      <header className="workflow-editor__header">
        <Link
          aria-label="Back to dashboard"
          className="workflow-editor__back"
          to="/dashboard"
        >
          <span aria-hidden="true">←</span>
          <span>Dashboard</span>
        </Link>

        <div className="workflow-editor__metadata">
          <h1>{workflow.name}</h1>
          <p>{workflow.description || "No description"}</p>
        </div>

        <div className="workflow-editor__save">
          <span
            className={
              isDirty
                ? "workflow-editor__save-status is-dirty"
                : "workflow-editor__save-status"
            }
          >
            {isSaving
              ? "Saving…"
              : isDirty
                ? "Unsaved changes"
                : "All changes saved"}
          </span>
          <button
            className="workflow-editor__save-button"
            disabled={!isDirty || isSaving}
            onClick={saveWorkflow}
            type="button"
          >
            {isSaving ? "Saving…" : "Save workflow"}
          </button>
        </div>
      </header>

      {saveError && (
        <p className="workflow-editor__save-error" role="alert">
          {saveError}
        </p>
      )}

      <div className="workflow-editor__layout">
        <aside aria-label="Node library" className="workflow-editor__palette">
          <div className="workflow-editor__panel-heading">
            <p className="workflow-editor__eyebrow">BUILD</p>
            <h2>Add nodes</h2>
          </div>
          <p className="workflow-editor__hint">
            Drag a node onto the canvas or select it to add.
          </p>
          <div className="workflow-editor__node-options">
            {paletteNodes.map((item) => (
              <button
                className="workflow-editor__palette-item"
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
                  className={`workflow-editor__palette-icon is-${item.type}`}
                >
                  {item.symbol}
                </span>
                <span className="workflow-editor__palette-text">
                  <strong>{item.title}</strong>
                  <small>{item.description}</small>
                </span>
                <span aria-hidden="true" className="workflow-editor__drag-mark">
                  ⠿
                </span>
              </button>
            ))}
          </div>
          <p className="workflow-editor__graph-note">
            Cycles and converging branches are not supported.
          </p>
        </aside>

        <section
          aria-label="Workflow canvas"
          className="workflow-editor__canvas"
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
            <p className="workflow-editor__canvas-error" role="alert">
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
