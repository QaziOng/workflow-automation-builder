import { useEffect, useRef } from "react";
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  useReactFlow,
} from "@xyflow/react";

const nodeTypes = {
  trigger: TriggerNode,
  action: ActionNode,
  condition: ConditionNode,
};

function WorkflowCanvas({
  nodes,
  edges,
  onNodesChange,
  onEdgesChange,
  onConnect,
  onAddNode,
  onSelectNode,
  canConnect,
  isReady,
}) {
  const { fitView, screenToFlowPosition } = useReactFlow();
  const hasFitted = useRef(false);

  useEffect(() => {
    if (isReady && !hasFitted.current) {
      hasFitted.current = true;
      fitView({ padding: 0.2 });
    }
  }, [fitView, isReady]);

  function handleDrop(event) {
    event.preventDefault();
    const type = event.dataTransfer.getData("application/reactflow");
    if (!nodeTypes[type]) {
      return;
    }

    onAddNode(
      type,
      screenToFlowPosition({ x: event.clientX, y: event.clientY }),
    );
  }

  return (
    <div
      className="workflow-canvas"
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      }}
      onDrop={handleDrop}
    >
      <ReactFlow
        defaultEdgeOptions={{
          type: "smoothstep",
          markerEnd: { type: MarkerType.ArrowClosed },
        }}
        edges={edges}
        isValidConnection={canConnect}
        nodeTypes={nodeTypes}
        nodes={nodes}
        onConnect={onConnect}
        onEdgesChange={onEdgesChange}
        onNodeClick={(_event, node) => onSelectNode(node.id)}
        onNodesChange={onNodesChange}
        onPaneClick={() => onSelectNode(null)}
        onSelectionChange={({ nodes: selectedNodes }) =>
          onSelectNode(selectedNodes[0]?.id || null)
        }
        proOptions={{ hideAttribution: false }}
        snapToGrid
        snapGrid={[16, 16]}
      >
        <Background color="#dce4ef" gap={20} size={1} />
        <Controls position="bottom-left" />
        <MiniMap
          maskColor="rgba(238, 243, 249, 0.72)"
          nodeColor={(node) => {
            if (node.type === "trigger") return "#78a5f1";
            if (node.type === "condition") return "#a68be8";
            return "#65b995";
          }}
          position="bottom-right"
        />
      </ReactFlow>
    </div>
  );
}

function TriggerNode(props) {
  return <NodeCard {...props} kind="trigger" title="TRIGGER" />;
}

function ActionNode(props) {
  return <NodeCard {...props} kind="action" title="ACTION" />;
}

function ConditionNode(props) {
  return <NodeCard {...props} kind="condition" title="CONDITION" />;
}

function NodeCard({ data, selected, kind, title }) {
  const config = data.config || {};

  return (
    <div
      className={`workflow-node is-${kind}${selected ? " is-selected" : ""}`}
    >
      {kind !== "trigger" && (
        <Handle
          className="workflow-node__handle"
          position={Position.Top}
          type="target"
        />
      )}
      <div className="workflow-node__content">
        <span className={`workflow-node__icon is-${kind}`}>
          {kind === "trigger" ? "⚡" : kind === "condition" ? "◇" : "↗"}
        </span>
        <span className="workflow-node__text">
          <small>{title}</small>
          <strong>{data.label || title}</strong>
          <span>{nodeSummary(kind, config)}</span>
        </span>
      </div>
      {kind === "condition" ? (
        <div className="workflow-node__branches">
          <span className="workflow-node__branch-label is-true">True</span>
          <Handle
            className="workflow-node__handle workflow-node__handle--true"
            id="true"
            position={Position.Bottom}
            type="source"
          />
          <span className="workflow-node__branch-label is-false">False</span>
          <Handle
            className="workflow-node__handle workflow-node__handle--false"
            id="false"
            position={Position.Bottom}
            type="source"
          />
        </div>
      ) : (
        <Handle
          className="workflow-node__handle"
          id="output"
          position={Position.Bottom}
          type="source"
        />
      )}
    </div>
  );
}

function nodeSummary(kind, config) {
  if (kind === "trigger") {
    return `${config.triggerType || "manual"} trigger`;
  }
  if (kind === "condition") {
    return config.field
      ? `${config.field} ${config.operator || "equals"}`
      : "Set a condition";
  }
  return config.actionType || "action";
}

export default WorkflowCanvas;
