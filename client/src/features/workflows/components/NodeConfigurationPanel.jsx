const conditionOperators = [
  ["equals", "Equals"],
  ["notEquals", "Does not equal"],
  ["contains", "Contains"],
  ["greaterThan", "Greater than"],
  ["lessThan", "Less than"],
  ["exists", "Exists"],
];

function NodeConfigurationPanel({ node, onChange, onConfigChange, onDelete }) {
  const config = node?.data?.config || {};

  return (
    <aside
      aria-label="Node configuration"
      className="workflow-editor__inspector"
    >
      <div className="workflow-editor__panel-heading">
        <p className="workflow-editor__eyebrow">CONFIGURE</p>
        <h2>Node settings</h2>
      </div>

      {!node ? (
        <div className="workflow-editor__inspector-empty">
          <span aria-hidden="true">◎</span>
          <p>Select a node on the canvas to edit its details.</p>
        </div>
      ) : (
        <div className="workflow-editor__config-form">
          <p className="workflow-editor__node-type">
            {node.type === "trigger"
              ? "Trigger node"
              : node.type === "condition"
                ? "Condition node"
                : "Action node"}
          </p>

          <label className="workflow-editor__field">
            <span>Label</span>
            <input
              maxLength={100}
              onChange={(event) => onChange("label", event.target.value)}
              value={node.data.label || ""}
            />
          </label>

          {node.type === "trigger" && (
            <label className="workflow-editor__field">
              <span>Trigger type</span>
              <select
                onChange={(event) =>
                  onConfigChange("triggerType", event.target.value)
                }
                value={config.triggerType || "manual"}
              >
                <option value="manual">Manual</option>
                <option value="webhook">Webhook</option>
                <option value="schedule">Schedule</option>
              </select>
            </label>
          )}

          {node.type === "action" && (
            <>
              <label className="workflow-editor__field">
                <span>Action type</span>
                <select
                  onChange={(event) =>
                    onConfigChange("actionType", event.target.value)
                  }
                  value={config.actionType || "email"}
                >
                  <option value="email">Email</option>
                  <option value="apiRequest">API request</option>
                  <option value="delay">Delay</option>
                </select>
              </label>
              <label className="workflow-editor__field">
                <span>Notes</span>
                <textarea
                  maxLength={1000}
                  onChange={(event) =>
                    onConfigChange("notes", event.target.value)
                  }
                  placeholder="Describe what this action should do"
                  rows={3}
                  value={config.notes || ""}
                />
              </label>
            </>
          )}

          {node.type === "condition" && (
            <>
              <label className="workflow-editor__field">
                <span>Field</span>
                <input
                  maxLength={200}
                  onChange={(event) =>
                    onConfigChange("field", event.target.value)
                  }
                  placeholder="e.g. trigger.customer.email"
                  value={config.field || ""}
                />
              </label>
              <label className="workflow-editor__field">
                <span>Operator</span>
                <select
                  onChange={(event) =>
                    onConfigChange("operator", event.target.value)
                  }
                  value={config.operator || "equals"}
                >
                  {conditionOperators.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="workflow-editor__field">
                <span>Value</span>
                <input
                  maxLength={500}
                  onChange={(event) =>
                    onConfigChange("value", event.target.value)
                  }
                  value={config.value || ""}
                />
              </label>
              <p className="workflow-editor__field-hint">
                True and false outputs can each connect to one node.
              </p>
            </>
          )}

          <button
            className="workflow-editor__delete-node"
            onClick={onDelete}
            type="button"
          >
            Delete node
          </button>
        </div>
      )}
    </aside>
  );
}

export default NodeConfigurationPanel;
