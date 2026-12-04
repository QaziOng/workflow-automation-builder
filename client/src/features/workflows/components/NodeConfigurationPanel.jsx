const conditionOperators = [
  ["equals", "Equals"],
  ["notEquals", "Does not equal"],
  ["contains", "Contains"],
  ["greaterThan", "Greater than"],
  ["lessThan", "Less than"],
  ["exists", "Exists"],
];

function NodeConfigurationPanel({
  node,
  onChange,
  onConfigChange,
  onDelete,
  workflow,
  credential,
  webhookBusy,
  webhookError,
  onGenerateCredential,
  onActivate,
  onDeactivate,
  onRevokeCredential,
  onCopy,
  webhookUrl,
}) {
  const config = node?.data?.config || {};

  return (
    <aside
      aria-label="Node configuration"
      className="min-w-0 border-l border-[#e1e8f0] bg-white px-4 py-[22px] max-[950px]:px-3 max-[760px]:border-l-0 max-[760px]:border-t max-[760px]:px-4 max-[760px]:pb-6 max-[760px]:pt-[18px]"
    >
      <div>
        <p className="m-0 text-[9px] font-bold tracking-[0.13em] text-[#8c9aad]">
          CONFIGURE
        </p>
        <h2 className="mt-1 text-sm font-bold text-[#2b3c53]">Node settings</h2>
      </div>

      {!node ? (
        <div className="grid min-h-[170px] content-center justify-items-center gap-[10px] text-center text-[#9aa7b7]">
          <span aria-hidden="true" className="text-[27px] text-[#8da1bd]">
            ◎
          </span>
          <p className="max-w-[180px] text-[10px] leading-[1.5]">
            Select a node on the canvas to edit its details.
          </p>
        </div>
      ) : (
        <div className="mt-[18px] grid gap-[15px] max-[760px]:grid-cols-2">
          <p className="m-0 rounded-md bg-[#f4f7fb] px-[9px] py-[7px] text-[10px] font-semibold text-[#61728a] max-[760px]:col-span-full">
            {node.type === "trigger"
              ? "Trigger node"
              : node.type === "condition"
                ? "Condition node"
                : "Action node"}
          </p>

          <label className="grid gap-[6px] text-[10px] font-semibold text-[#53647b]">
            <span>Label</span>
            <input
              className="min-h-[35px] w-full rounded-md border border-[#dce4ed] bg-white px-[9px] py-2 text-[10px] font-normal text-[#34445a] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
              maxLength={100}
              onChange={(event) => onChange("label", event.target.value)}
              value={node.data.label || ""}
            />
          </label>

          {node.type === "trigger" && (
            <>
              <label className="grid gap-[6px] text-[10px] font-semibold text-[#53647b]">
                <span>Trigger type</span>
                <select
                  className="min-h-[35px] w-full rounded-md border border-[#dce4ed] bg-white px-[9px] py-2 text-[10px] font-normal text-[#34445a] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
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

              {(config.triggerType || "manual") === "manual" && (
                <p className="rounded-md bg-[#f4f7fb] px-[9px] py-2 text-[9px] leading-[1.5] text-[#61728a] max-[760px]:col-span-full">
                  Start this workflow with the Run Workflow control.
                </p>
              )}

              {(config.triggerType || "manual") === "schedule" && (
                <p className="rounded-md border border-[#f0dfb5] bg-[#fff9e9] px-[9px] py-2 text-[9px] leading-[1.5] text-[#8a651c] max-[760px]:col-span-full">
                  Schedule triggers are not supported yet. This workflow will
                  not execute on a schedule.
                </p>
              )}

              {(config.triggerType || "manual") === "webhook" && (
                <div className="grid gap-2 max-[760px]:col-span-full">
                  <div className="rounded-md border border-[#dfe6ef] p-2">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <strong className="text-[9px] text-[#53647b]">
                        Webhook
                      </strong>
                      <span
                        className={`rounded-full px-2 py-1 text-[8px] font-bold ${workflow?.active ? "bg-[#e9f7ef] text-[#24784e]" : "bg-[#edf1f6] text-[#6b7b90]"}`}
                      >
                        {workflow?.active ? "Active" : "Inactive"}
                      </span>
                    </div>

                    <label className="grid gap-1 text-[9px] font-semibold text-[#53647b]">
                      <span>Endpoint</span>
                      <span className="break-all rounded border border-[#e1e8f0] bg-[#f8fafc] px-2 py-[7px] font-mono font-normal text-[#34445a]">
                        {webhookUrl}
                      </span>
                    </label>
                    <button
                      className="mt-2 min-h-7 w-full rounded-md border border-[#dce4ed] bg-white text-[9px] font-semibold text-[#53647b] hover:bg-[#f7f9fc] disabled:cursor-not-allowed disabled:opacity-50"
                      onClick={() => onCopy(webhookUrl, "Webhook URL copied")}
                      type="button"
                    >
                      Copy endpoint
                    </button>

                    <p className="mt-2 text-[8px] leading-[1.5] text-[#8290a2]">
                      Send{" "}
                      <strong>Authorization: Bearer &lt;credential&gt;</strong>,{" "}
                      <strong>Content-Type: application/json</strong>, and a
                      JSON object body.
                    </p>
                  </div>

                  {credential && (
                    <div className="grid gap-2 rounded-md border border-[#f0dfb5] bg-[#fff9e9] p-2">
                      <p className="m-0 text-[8px] leading-[1.5] text-[#805f1c]">
                        Copy this credential now. It is only returned once;
                        losing it requires generating a replacement.
                      </p>
                      <span className="break-all rounded border border-[#eadcae] bg-white px-2 py-[7px] font-mono text-[8px] text-[#34445a]">
                        {credential}
                      </span>
                      <button
                        className="min-h-7 rounded-md border border-[#d4bd7f] bg-white text-[9px] font-semibold text-[#805f1c]"
                        onClick={() =>
                          onCopy(credential, "Webhook credential copied")
                        }
                        type="button"
                      >
                        Copy credential
                      </button>
                    </div>
                  )}

                  <button
                    className="min-h-8 rounded-md border border-[#dce4ed] bg-white text-[9px] font-semibold text-[#53647b] hover:bg-[#f7f9fc] disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={webhookBusy}
                    onClick={onGenerateCredential}
                    type="button"
                  >
                    {webhookBusy
                      ? "Working…"
                      : credential || workflow?.hasWebhookCredential
                        ? "Rotate credential"
                        : "Generate credential"}
                  </button>

                  {workflow?.active ? (
                    <button
                      className="min-h-8 rounded-md border border-[#f0d2d5] bg-white text-[9px] font-semibold text-[#b42332] hover:bg-[#fff5f5] disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={webhookBusy}
                      onClick={onDeactivate}
                      type="button"
                    >
                      Deactivate webhook
                    </button>
                  ) : (
                    <button
                      className="min-h-8 rounded-md border-0 bg-[#356fe0] text-[9px] font-semibold text-white hover:bg-[#285dc4] disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={
                        webhookBusy ||
                        (!credential && !workflow?.hasWebhookCredential)
                      }
                      onClick={onActivate}
                      type="button"
                    >
                      Activate webhook
                    </button>
                  )}

                  {workflow?.hasWebhookCredential && (
                    <button
                      className="min-h-8 rounded-md border border-[#f0d2d5] bg-white text-[9px] font-semibold text-[#b42332] hover:bg-[#fff5f5] disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={webhookBusy}
                      onClick={onRevokeCredential}
                      type="button"
                    >
                      Revoke credential
                    </button>
                  )}

                  {!credential && !workflow?.hasWebhookCredential && (
                    <p className="text-[8px] leading-[1.5] text-[#8290a2]">
                      Generate a credential before activation.
                    </p>
                  )}
                  {webhookError && (
                    <p
                      className="m-0 text-[8px] leading-[1.5] text-[#b42332]"
                      role="alert"
                    >
                      {webhookError}
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          {node.type === "action" && (
            <>
              <label className="grid gap-[6px] text-[10px] font-semibold text-[#53647b]">
                <span>Action type</span>
                <select
                  className="min-h-[35px] w-full rounded-md border border-[#dce4ed] bg-white px-[9px] py-2 text-[10px] font-normal text-[#34445a] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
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
              <label className="grid gap-[6px] text-[10px] font-semibold text-[#53647b]">
                <span>Notes</span>
                <textarea
                  className="min-h-[35px] w-full resize-y rounded-md border border-[#dce4ed] bg-white px-[9px] py-2 text-[10px] font-normal leading-[1.45] text-[#34445a] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                  maxLength={1000}
                  onChange={(event) =>
                    onConfigChange("notes", event.target.value)
                  }
                  placeholder="Describe what this action should do"
                  rows={3}
                  value={config.notes || ""}
                />
              </label>

              {(config.actionType || "email") === "email" && (
                <>
                  <label className="grid gap-[6px] text-[10px] font-semibold text-[#53647b]">
                    <span>Recipient</span>
                    <input
                      className="min-h-[35px] w-full rounded-md border border-[#dce4ed] bg-white px-[9px] py-2 text-[10px] font-normal text-[#34445a] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                      onChange={(event) =>
                        onConfigChange("recipient", event.target.value)
                      }
                      placeholder="recipient@example.com"
                      value={config.recipient || ""}
                    />
                  </label>
                  <label className="grid gap-[6px] text-[10px] font-semibold text-[#53647b]">
                    <span>Subject</span>
                    <input
                      className="min-h-[35px] w-full rounded-md border border-[#dce4ed] bg-white px-[9px] py-2 text-[10px] font-normal text-[#34445a] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                      onChange={(event) =>
                        onConfigChange("subject", event.target.value)
                      }
                      value={config.subject || ""}
                    />
                  </label>
                  <label className="grid gap-[6px] text-[10px] font-semibold text-[#53647b] max-[760px]:col-span-full">
                    <span>Body</span>
                    <textarea
                      className="min-h-[70px] w-full resize-y rounded-md border border-[#dce4ed] bg-white px-[9px] py-2 text-[10px] font-normal leading-[1.45] text-[#34445a] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                      onChange={(event) =>
                        onConfigChange("body", event.target.value)
                      }
                      rows={4}
                      value={config.body || ""}
                    />
                  </label>
                </>
              )}

              {config.actionType === "apiRequest" && (
                <>
                  <label className="grid gap-[6px] text-[10px] font-semibold text-[#53647b] max-[760px]:col-span-full">
                    <span>URL</span>
                    <input
                      className="min-h-[35px] w-full rounded-md border border-[#dce4ed] bg-white px-[9px] py-2 text-[10px] font-normal text-[#34445a] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                      onChange={(event) =>
                        onConfigChange("url", event.target.value)
                      }
                      placeholder="https://example.com/api"
                      value={config.url || ""}
                    />
                  </label>
                  <label className="grid gap-[6px] text-[10px] font-semibold text-[#53647b]">
                    <span>Method</span>
                    <select
                      className="min-h-[35px] w-full rounded-md border border-[#dce4ed] bg-white px-[9px] py-2 text-[10px] font-normal text-[#34445a] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                      onChange={(event) =>
                        onConfigChange("method", event.target.value)
                      }
                      value={(config.method || "GET").toUpperCase()}
                    >
                      {["GET", "POST", "PUT", "PATCH", "DELETE"].map(
                        (method) => (
                          <option key={method} value={method}>
                            {method}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  <label className="grid gap-[6px] text-[10px] font-semibold text-[#53647b] max-[760px]:col-span-full">
                    <span>Headers (JSON)</span>
                    <textarea
                      className="min-h-[60px] w-full resize-y rounded-md border border-[#dce4ed] bg-white px-[9px] py-2 font-mono text-[10px] font-normal leading-[1.45] text-[#34445a] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                      onChange={(event) => {
                        try {
                          onConfigChange(
                            "headers",
                            JSON.parse(event.target.value || "{}"),
                          );
                        } catch {
                          onConfigChange("headers", event.target.value);
                        }
                      }}
                      placeholder={'{"Content-Type":"application/json"}'}
                      rows={3}
                      value={
                        typeof config.headers === "object"
                          ? JSON.stringify(config.headers, null, 2)
                          : config.headers || ""
                      }
                    />
                  </label>
                  <label className="grid gap-[6px] text-[10px] font-semibold text-[#53647b] max-[760px]:col-span-full">
                    <span>Body (JSON or text)</span>
                    <textarea
                      className="min-h-[70px] w-full resize-y rounded-md border border-[#dce4ed] bg-white px-[9px] py-2 font-mono text-[10px] font-normal leading-[1.45] text-[#34445a] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                      onChange={(event) => {
                        const value = event.target.value;
                        try {
                          onConfigChange("body", JSON.parse(value));
                        } catch {
                          onConfigChange("body", value);
                        }
                      }}
                      placeholder={'{"name":"Riley"}'}
                      rows={4}
                      value={
                        typeof config.body === "object"
                          ? JSON.stringify(config.body, null, 2)
                          : config.body || ""
                      }
                    />
                  </label>
                </>
              )}

              {config.actionType === "delay" && (
                <>
                  <label className="grid gap-[6px] text-[10px] font-semibold text-[#53647b]">
                    <span>Duration</span>
                    <input
                      className="min-h-[35px] w-full rounded-md border border-[#dce4ed] bg-white px-[9px] py-2 text-[10px] font-normal text-[#34445a] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                      min="0"
                      onChange={(event) =>
                        onConfigChange(
                          "duration",
                          event.target.value === ""
                            ? ""
                            : Number(event.target.value),
                        )
                      }
                      type="number"
                      value={config.duration ?? ""}
                    />
                  </label>
                  <label className="grid gap-[6px] text-[10px] font-semibold text-[#53647b]">
                    <span>Unit</span>
                    <select
                      className="min-h-[35px] w-full rounded-md border border-[#dce4ed] bg-white px-[9px] py-2 text-[10px] font-normal text-[#34445a] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                      onChange={(event) =>
                        onConfigChange("unit", event.target.value)
                      }
                      value={config.unit || "seconds"}
                    >
                      <option value="milliseconds">Milliseconds</option>
                      <option value="seconds">Seconds</option>
                      <option value="minutes">Minutes</option>
                    </select>
                  </label>
                </>
              )}
            </>
          )}

          {node.type === "condition" && (
            <>
              <label className="grid gap-[6px] text-[10px] font-semibold text-[#53647b]">
                <span>Field</span>
                <input
                  className="min-h-[35px] w-full rounded-md border border-[#dce4ed] bg-white px-[9px] py-2 text-[10px] font-normal text-[#34445a] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                  maxLength={200}
                  onChange={(event) =>
                    onConfigChange("field", event.target.value)
                  }
                  placeholder="e.g. trigger.payload.customer.email"
                  value={config.field || ""}
                />
              </label>
              <label className="grid gap-[6px] text-[10px] font-semibold text-[#53647b]">
                <span>Operator</span>
                <select
                  className="min-h-[35px] w-full rounded-md border border-[#dce4ed] bg-white px-[9px] py-2 text-[10px] font-normal text-[#34445a] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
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
              <label className="grid gap-[6px] text-[10px] font-semibold text-[#53647b]">
                <span>Value</span>
                <input
                  className="min-h-[35px] w-full rounded-md border border-[#dce4ed] bg-white px-[9px] py-2 text-[10px] font-normal text-[#34445a] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                  maxLength={500}
                  onChange={(event) =>
                    onConfigChange("value", event.target.value)
                  }
                  value={config.value || ""}
                />
              </label>
              <p className="-mt-[5px] text-[9px] leading-[1.45] text-[#8290a2] max-[760px]:col-span-full">
                True and false outputs can each connect to one node.
              </p>
            </>
          )}

          <button
            className="mt-[6px] min-h-[34px] rounded-md border border-[#f0d2d5] bg-white text-[10px] font-semibold text-[#b42332] hover:bg-[#fff5f5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b42332] max-[760px]:col-span-full"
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
