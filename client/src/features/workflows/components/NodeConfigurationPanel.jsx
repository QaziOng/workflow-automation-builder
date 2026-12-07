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
  schedules = [],
  schedulesBusy = false,
  schedulesError = "",
  onCreateSchedule,
  onSetScheduleActive,
  onDeleteSchedule,
}) {
  const config = node?.data?.config || {};

  return (
    <aside
      aria-label="Node configuration"
      className="min-h-0 min-w-0 overflow-y-auto overscroll-contain border-l border-[#e5e5e7] bg-white px-4 py-6 max-[950px]:px-4 max-[760px]:border-l-0 max-[760px]:border-t max-[760px]:px-4 max-[760px]:pb-6 max-[760px]:pt-6"
    >
      <div>
        <p className="m-0 text-xs text-[#737373]">Configure</p>
        <h2 className="mt-1 text-base font-medium text-[#171717]">
          Node settings
        </h2>
      </div>

      {!node ? (
        <div className="grid min-h-[170px] content-center justify-items-center gap-3 text-center text-[#737373]">
          <p className="max-w-[180px] text-[13px] leading-[1.5]">
            Select a node on the canvas to edit its details.
          </p>
        </div>
      ) : (
        <div className="mt-6 grid gap-4 max-[760px]:grid-cols-2">
          <p className="m-0 rounded-lg bg-[#f4f4f5] px-3 py-2 text-[13px] font-medium text-[#525252] max-[760px]:col-span-full">
            {node.type === "trigger"
              ? "Trigger node"
              : node.type === "condition"
                ? "Condition node"
                : "Action node"}
          </p>

          <label className="grid gap-2 text-[13px] font-medium text-[#525252]">
            <span>Label</span>
            <input
              className="min-h-10 w-full rounded-lg border border-[#d4d4d8] bg-white px-3 py-2 text-[13px] font-normal text-[#404040] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
              maxLength={100}
              onChange={(event) => onChange("label", event.target.value)}
              value={node.data.label || ""}
            />
          </label>

          {node.type === "trigger" && (
            <>
              <label className="grid gap-2 text-[13px] font-medium text-[#525252]">
                <span>Trigger type</span>
                <select
                  className="min-h-10 w-full rounded-lg border border-[#d4d4d8] bg-white px-3 py-2 text-[13px] font-normal text-[#404040] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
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
                <p className="rounded-lg bg-[#f4f4f5] px-3 py-2 text-xs leading-[1.5] text-[#525252] max-[760px]:col-span-full">
                  Start this workflow with the Run Workflow control.
                </p>
              )}

              {(config.triggerType || "manual") === "schedule" && (
                <div className="grid gap-2 max-[760px]:col-span-full">
                  <button
                    className="min-h-9 rounded-lg border border-transparent bg-[#285dc4] text-xs font-medium text-white hover:bg-[#214eaa] disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={schedulesBusy}
                    onClick={onCreateSchedule}
                    type="button"
                  >
                    {schedulesBusy ? "Working…" : "Create one-hour schedule"}
                  </button>
                  {schedules.map((schedule) => (
                    <div
                      className="grid gap-2 rounded-lg border border-[#e5e5e7] p-2"
                      key={schedule._id}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <strong className="text-xs text-[#525252]">
                          {schedule.name}
                        </strong>
                        <span className="text-xs text-[#737373]">
                          {schedule.status || (schedule.active ? "active" : "paused")}
                        </span>
                      </div>
                      {schedule.nextRunAt && (
                        <span className="text-xs text-[#737373]">
                          Next: {new Date(schedule.nextRunAt).toLocaleString()}
                        </span>
                      )}
                      <button
                        className="min-h-9 rounded-lg border border-[#d4d4d8] bg-white text-xs font-medium text-[#525252]"
                        disabled={schedulesBusy}
                        onClick={() =>
                          onSetScheduleActive(
                            schedule._id,
                            !(schedule.status === "active" || schedule.active),
                          )
                        }
                        type="button"
                      >
                        {schedule.status === "active" || schedule.active
                          ? "Pause"
                          : "Activate"}
                      </button>
                      <button
                        className="min-h-9 rounded-lg border border-[#f0d2d5] bg-white text-xs font-medium text-[#b42332]"
                        disabled={schedulesBusy}
                        onClick={() => onDeleteSchedule(schedule._id)}
                        type="button"
                      >
                        Cancel
                      </button>
                    </div>
                  ))}
                  {schedulesError && (
                    <p className="m-0 text-xs text-[#b42332]" role="alert">
                      {schedulesError}
                    </p>
                  )}
                </div>
              )}

              {(config.triggerType || "manual") === "webhook" && (
                <div className="grid gap-2 max-[760px]:col-span-full">
                  <div className="rounded-lg border border-[#e5e5e7] p-2">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <strong className="text-xs text-[#525252]">
                        Webhook
                      </strong>
                      <span
                        className={`rounded-md px-2 py-1 text-xs font-medium ${workflow?.active ? "bg-[#e9f7ef] text-[#24784e]" : "bg-[#f4f4f5] text-[#525252]"}`}
                      >
                        {workflow?.active ? "Active" : "Inactive"}
                      </span>
                    </div>

                    <label className="grid gap-1 text-xs font-medium text-[#525252]">
                      <span>Endpoint</span>
                      <span className="break-all rounded border border-[#e5e5e7] bg-[#f4f4f5] px-2 py-2 font-mono font-normal text-[#404040]">
                        {webhookUrl}
                      </span>
                    </label>
                    <button
                      className="mt-2 min-h-9 w-full rounded-lg border border-[#d4d4d8] bg-white text-xs font-medium text-[#525252] hover:bg-[#f4f4f5] disabled:cursor-not-allowed disabled:opacity-50"
                      onClick={() => onCopy(webhookUrl, "Webhook URL copied")}
                      type="button"
                    >
                      Copy endpoint
                    </button>

                    <p className="mt-2 text-xs leading-[1.5] text-[#737373]">
                      Send{" "}
                      <strong>Authorization: Bearer &lt;credential&gt;</strong>,{" "}
                      <strong>Content-Type: application/json</strong>, and a
                      JSON object body.
                    </p>
                  </div>

                  {credential && (
                    <div className="grid gap-2 rounded-lg border border-[#f0dfb5] bg-[#fff9e9] p-2">
                      <p className="m-0 text-xs leading-[1.5] text-[#805f1c]">
                        Copy this credential now. It is only returned once;
                        losing it requires generating a replacement.
                      </p>
                      <span className="break-all rounded border border-[#eadcae] bg-white px-2 py-2 font-mono text-xs text-[#404040]">
                        {credential}
                      </span>
                      <button
                        className="min-h-9 rounded-lg border border-[#d4bd7f] bg-white text-xs font-medium text-[#805f1c]"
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
                    className="min-h-9 rounded-lg border border-[#d4d4d8] bg-white text-xs font-medium text-[#525252] hover:bg-[#f4f4f5] disabled:cursor-not-allowed disabled:opacity-50"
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
                      className="min-h-9 rounded-lg border border-[#f0d2d5] bg-white text-xs font-medium text-[#b42332] hover:bg-[#fff5f5] disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={webhookBusy}
                      onClick={onDeactivate}
                      type="button"
                    >
                      Deactivate webhook
                    </button>
                  ) : (
                    <button
                      className="min-h-9 rounded-lg border border-transparent bg-[#285dc4] text-xs font-medium text-white hover:bg-[#214eaa] disabled:cursor-not-allowed disabled:opacity-50"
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
                      className="min-h-9 rounded-lg border border-[#f0d2d5] bg-white text-xs font-medium text-[#b42332] hover:bg-[#fff5f5] disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={webhookBusy}
                      onClick={onRevokeCredential}
                      type="button"
                    >
                      Revoke credential
                    </button>
                  )}

                  {!credential && !workflow?.hasWebhookCredential && (
                    <p className="text-xs leading-[1.5] text-[#737373]">
                      Generate a credential before activation.
                    </p>
                  )}
                  {webhookError && (
                    <p
                      className="m-0 text-xs leading-[1.5] text-[#b42332]"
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
              <label className="grid gap-2 text-[13px] font-medium text-[#525252]">
                <span>Action type</span>
                <select
                  className="min-h-10 w-full rounded-lg border border-[#d4d4d8] bg-white px-3 py-2 text-[13px] font-normal text-[#404040] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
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
              <label className="grid gap-2 text-[13px] font-medium text-[#525252]">
                <span>Notes</span>
                <textarea
                  className="min-h-10 w-full resize-y rounded-lg border border-[#d4d4d8] bg-white px-3 py-2 text-[13px] font-normal leading-[1.45] text-[#404040] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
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
                  <label className="grid gap-2 text-[13px] font-medium text-[#525252]">
                    <span>Recipient</span>
                    <input
                      className="min-h-10 w-full rounded-lg border border-[#d4d4d8] bg-white px-3 py-2 text-[13px] font-normal text-[#404040] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                      onChange={(event) =>
                        onConfigChange("recipient", event.target.value)
                      }
                      placeholder="recipient@example.com"
                      value={config.recipient || ""}
                    />
                  </label>
                  <label className="grid gap-2 text-[13px] font-medium text-[#525252]">
                    <span>Subject</span>
                    <input
                      className="min-h-10 w-full rounded-lg border border-[#d4d4d8] bg-white px-3 py-2 text-[13px] font-normal text-[#404040] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                      onChange={(event) =>
                        onConfigChange("subject", event.target.value)
                      }
                      value={config.subject || ""}
                    />
                  </label>
                  <label className="grid gap-2 text-[13px] font-medium text-[#525252] max-[760px]:col-span-full">
                    <span>Body</span>
                    <textarea
                      className="min-h-[72px] w-full resize-y rounded-lg border border-[#d4d4d8] bg-white px-3 py-2 text-[13px] font-normal leading-[1.45] text-[#404040] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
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
                  <label className="grid gap-2 text-[13px] font-medium text-[#525252] max-[760px]:col-span-full">
                    <span>URL</span>
                    <input
                      className="min-h-10 w-full rounded-lg border border-[#d4d4d8] bg-white px-3 py-2 text-[13px] font-normal text-[#404040] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                      onChange={(event) =>
                        onConfigChange("url", event.target.value)
                      }
                      placeholder="https://example.com/api"
                      value={config.url || ""}
                    />
                  </label>
                  <label className="grid gap-2 text-[13px] font-medium text-[#525252]">
                    <span>Method</span>
                    <select
                      className="min-h-10 w-full rounded-lg border border-[#d4d4d8] bg-white px-3 py-2 text-[13px] font-normal text-[#404040] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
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
                  <label className="grid gap-2 text-[13px] font-medium text-[#525252] max-[760px]:col-span-full">
                    <span>Headers (JSON)</span>
                    <textarea
                      className="min-h-16 w-full resize-y rounded-lg border border-[#d4d4d8] bg-white px-3 py-2 font-mono text-[13px] font-normal leading-[1.45] text-[#404040] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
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
                  <label className="grid gap-2 text-[13px] font-medium text-[#525252] max-[760px]:col-span-full">
                    <span>Body (JSON or text)</span>
                    <textarea
                      className="min-h-[72px] w-full resize-y rounded-lg border border-[#d4d4d8] bg-white px-3 py-2 font-mono text-[13px] font-normal leading-[1.45] text-[#404040] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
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
                  <label className="grid gap-2 text-[13px] font-medium text-[#525252]">
                    <span>Duration</span>
                    <input
                      className="min-h-10 w-full rounded-lg border border-[#d4d4d8] bg-white px-3 py-2 text-[13px] font-normal text-[#404040] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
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
                  <label className="grid gap-2 text-[13px] font-medium text-[#525252]">
                    <span>Unit</span>
                    <select
                      className="min-h-10 w-full rounded-lg border border-[#d4d4d8] bg-white px-3 py-2 text-[13px] font-normal text-[#404040] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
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
              <label className="grid gap-2 text-[13px] font-medium text-[#525252]">
                <span>Field</span>
                <input
                  className="min-h-10 w-full rounded-lg border border-[#d4d4d8] bg-white px-3 py-2 text-[13px] font-normal text-[#404040] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                  maxLength={200}
                  onChange={(event) =>
                    onConfigChange("field", event.target.value)
                  }
                  placeholder="e.g. trigger.payload.customer.email"
                  value={config.field || ""}
                />
              </label>
              <label className="grid gap-2 text-[13px] font-medium text-[#525252]">
                <span>Operator</span>
                <select
                  className="min-h-10 w-full rounded-lg border border-[#d4d4d8] bg-white px-3 py-2 text-[13px] font-normal text-[#404040] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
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
              <label className="grid gap-2 text-[13px] font-medium text-[#525252]">
                <span>Value</span>
                <input
                  className="min-h-10 w-full rounded-lg border border-[#d4d4d8] bg-white px-3 py-2 text-[13px] font-normal text-[#404040] outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                  maxLength={500}
                  onChange={(event) =>
                    onConfigChange("value", event.target.value)
                  }
                  value={config.value || ""}
                />
              </label>
              <p className="mt-0 text-xs leading-[1.5] text-[#737373] max-[760px]:col-span-full">
                True and false outputs can each connect to one node.
              </p>
            </>
          )}

          <button
            className="mt-2 min-h-9 rounded-lg border border-[#f0d2d5] bg-white text-[13px] font-medium text-[#b42332] hover:bg-[#fff5f5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b42332] max-[760px]:col-span-full"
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
