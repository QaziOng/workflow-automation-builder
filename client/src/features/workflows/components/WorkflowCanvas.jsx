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
import "@xyflow/react/dist/style.css";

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
      className="h-full min-h-[520px] w-full max-[760px]:min-h-[55vh]"
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      }}
      onDrop={handleDrop}
    >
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
        <Controls
          className="overflow-hidden rounded-[7px] border border-[#dfe6ef] shadow-[0_3px_10px_rgba(27,49,77,0.08)]"
          position="bottom-left"
        />
        <MiniMap
          className="overflow-hidden rounded-lg border border-[#dfe6ef] shadow-[0_3px_10px_rgba(27,49,77,0.08)] max-[760px]:hidden"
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
  const kindClasses =
    kind === "trigger"
      ? "border-t-[#5d8de3]"
      : kind === "action"
        ? "border-t-[#50a47a]"
        : "border-t-[#8b70cf]";
  const iconClasses =
    kind === "trigger"
      ? "bg-[#eaf1ff] text-[#356fe0]"
      : kind === "action"
        ? "bg-[#e9f7ef] text-[#24784e]"
        : "bg-[#f1ecff] text-[#7653be]";
  const handleStyle = {
    width: 9,
    height: 9,
    borderWidth: 2,
    borderColor:
      kind === "trigger"
        ? "#5d8de3"
        : kind === "condition"
          ? "#8b70cf"
          : "#8095b3",
    backgroundColor: "#fff",
  };

  return (
    <div
      className={`relative min-w-[188px] rounded-[10px] border border-[#dfe6ef] border-t-[3px] bg-white p-3 shadow-[0_5px_16px_rgba(37,58,86,0.09)] transition-[border-color,box-shadow] duration-[120ms] ${kindClasses} motion-reduce:transition-none ${
        selected
          ? "border-[#5584dc] shadow-[0_0_0_3px_rgba(53,111,224,0.14),0_7px_18px_rgba(37,58,86,0.1)]"
          : ""
      }`}
    >
      {kind !== "trigger" && (
        <Handle
          position={Position.Top}
          style={handleStyle}
          type="target"
        />
      )}
      <div className="flex items-center gap-[10px]">
        <span
          className={`grid size-[31px] shrink-0 place-items-center rounded-lg text-[15px] ${iconClasses}`}
        >
          {kind === "trigger" ? "⚡" : kind === "condition" ? "◇" : "↗"}
        </span>
        <span className="grid min-w-0 gap-[3px]">
          <small className="text-[8px] font-bold tracking-[0.1em] text-[#8997a9]">
            {title}
          </small>
          <strong className="truncate text-[11px] font-bold text-[#2b3c53]">
            {data.label || title}
          </strong>
          <span className="truncate text-[9px] text-[#8290a2]">
            {nodeSummary(kind, config)}
          </span>
        </span>
      </div>
      {kind === "condition" ? (
        <div className="relative -mx-[2px] -mb-[5px] mt-[6px] h-[22px]">
          <span className="absolute left-[18%] top-[5px] text-[8px] text-[#77869a]">
            True
          </span>
          <Handle
            id="true"
            position={Position.Bottom}
            style={{ ...handleStyle, left: "30%" }}
            type="source"
          />
          <span className="absolute right-[16%] top-[5px] text-[8px] text-[#77869a]">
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
        <Handle
          id="output"
          position={Position.Bottom}
          style={handleStyle}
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
