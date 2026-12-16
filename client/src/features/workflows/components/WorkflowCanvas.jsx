import { createContext, useContext, useEffect, useRef } from "react";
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
import "@xyflow/react/dist/style.css";
import WorkflowNodeIcon from "./WorkflowNodeIcon.jsx";

const SelectedNodeContext = createContext(null);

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
  onDeleteNode,
  onSelectNode,
  selectedNodeId,
  canConnect,
  isReady,
  editable = true,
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
    if (!editable) {
      return;
    }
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
      className="h-full min-h-[520px] w-full max-[760px]:min-h-[55vh]"
      onDragOver={(event) => {
        if (editable) {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
        }
      }}
      onDrop={handleDrop}
    >
      <SelectedNodeContext.Provider value={{ selectedNodeId, onDeleteNode }}>
        <ReactFlow
          className="h-full w-full"
          defaultEdgeOptions={{
            type: "smoothstep",
            markerEnd: { type: MarkerType.ArrowClosed },
          }}
          edges={edges}
          isValidConnection={canConnect}
          nodeTypes={nodeTypes}
          nodes={nodes}
          nodesDraggable={editable}
          nodesConnectable={editable}
          deleteKeyCode={editable ? ["Backspace", "Delete"] : null}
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
          <Background color="#e5e5e7" gap={24} size={1} />
          <Controls
            className="overflow-hidden rounded-lg border border-[#e5e5e7] shadow-sm"
            position="bottom-left"
          />
          <MiniMap
            className="overflow-hidden rounded-lg border border-[#e5e5e7] shadow-sm max-[760px]:hidden"
            // maskColor="rgba(244, 244, 245, 0.72)"
            // nodeColor="#285dc4"
            nodeColor={(node) => (node.selected ? "#38BDF8" : "#2563EB")}
            maskColor="rgba(0, 0, 0, 0.6)"
            position="bottom-right"
          />
        </ReactFlow>
      </SelectedNodeContext.Provider>
    </div>
  );
}

function TriggerNode(props) {
  return <NodeCard {...props} kind="trigger" title="Trigger" />;
}

function ActionNode(props) {
  return <NodeCard {...props} kind="action" title="Action" />;
}

function ConditionNode(props) {
  return <NodeCard {...props} kind="condition" title="Condition" />;
}

function NodeCard({ data, id, selected, kind, title }) {
  const { selectedNodeId, onDeleteNode } = useContext(SelectedNodeContext);
  const isSelected = selected || id === selectedNodeId;
  const config = data.config || {};
  const handleStyle = {
    width: 10,
    height: 10,
    borderWidth: 2,
    borderColor: "#285dc4",
    backgroundColor: "#fff",
  };

  return (
    <div
      className={`group relative min-w-[200px] rounded-xl border-2 border-[#e5e5e7] bg-white p-4 shadow-[0_1px_3px_rgba(23,23,23,0.08)] transition-[background-color,border-color,box-shadow] duration-[120ms] motion-reduce:transition-none ${
        isSelected
          ? // ? "border-[#285dc4] bg-[#eff6ff] ring-4 ring-[#285dc4]/35 shadow-[0_0_0_1px_rgba(40,93,196,0.2),0_4px_12px_rgba(23,23,23,0.12)]"
            "border-2 border-blue-600 bg-blue-300 ring-4 ring-[#285dc4]/35 shadow-[0_0_0_1px_rgba(40,93,196,0.2),0_4px_12px_rgba(23,23,23,0.12)]"
          : ""
      }`}
    >
      <button
        aria-label={`Delete ${data.label || title.toLowerCase()} node`}
        className="cursor-pointer nodrag nopan pointer-events-none absolute -right-2 -top-2 z-10 grid size-6 place-items-center rounded-full border border-[#e5e5e7] bg-white text-[15px] leading-none text-[#b42332] opacity-0 shadow-sm transition-opacity hover:bg-[#fef2f2] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b42332] group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100"
        onClick={(event) => {
          event.stopPropagation();
          onDeleteNode(id);
        }}
        type="button"
      >
        ×
      </button>
      {kind !== "trigger" && (
        <Handle position={Position.Top} style={handleStyle} type="target" />
      )}
      <div className="flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#f4f4f5] text-[#525252]">
          <WorkflowNodeIcon type={kind} />
        </span>
        <span className="grid min-w-0 gap-1">
          <small className="text-xs font-medium text-[#737373]">{title}</small>
          <strong className="truncate text-sm font-medium text-[#171717]">
            {data.label || title}
          </strong>
          <span className="truncate text-xs text-[#525252]">
            {nodeSummary(kind, config)}
          </span>
        </span>
      </div>
      {kind === "condition" ? (
        <div className="relative -mx-1 -mb-1 mt-2 h-6">
          <span className="absolute left-[18%] top-1 text-xs text-[#737373]">
            True
          </span>
          <Handle
            id="true"
            position={Position.Bottom}
            style={{ ...handleStyle, left: "30%" }}
            type="source"
          />
          <span className="absolute right-[16%] top-1 text-xs text-[#737373]">
            False
          </span>
          <Handle
            id="false"
            position={Position.Bottom}
            style={{ ...handleStyle, left: "70%" }}
            type="source"
          />
        </div>
      ) : (
        <Handle position={Position.Bottom} style={handleStyle} type="source" />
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
