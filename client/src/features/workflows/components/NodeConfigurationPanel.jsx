import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import ScheduleForm from "./ScheduleForm.jsx";
import {
  formatScheduleTimestamp,
  getScheduleActions,
  getScheduleStatus,
  scheduleNextRunSummary,
  scheduleRecurrenceSummary,
  scheduleStatusLabel,
  scheduleTypeLabel,
} from "../../../utils/schedule-display.js";

const conditionOperators = [
  ["equals", "Equals"],
  ["notEquals", "Does not equal"],
  ["contains", "Contains"],
  ["greaterThan", "Greater than"],
  ["lessThan", "Less than"],
  ["exists", "Exists"],
];
const scheduleStatusClasses = {
  active: "bg-[#e9f7ef] text-[#24784e]",
  paused: "bg-[#f4f4f5] text-[#525252]",
  completed: "bg-[#e8f1ff] text-[#285dc4]",
  cancelled: "bg-[#fff1f2] text-[#b42332]",
  unknown: "bg-[#f4f4f5] text-[#525252]",
};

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
  schedulesLoading = false,
  schedulesError = "",
  schedulesLoadError = "",
  onRefreshSchedules,
  onCreateSchedule,
  onUpdateSchedule,
  onDiscardScheduleChange,
  onSetScheduleActive,
  onCancelSchedule,
  onDeleteSchedule,
  onLoadMoreSchedules,
  schedulesHasNext = false,
  readOnly = false,
}) {
  const config = node?.data?.config || {};
  const [creatingSchedule, setCreatingSchedule] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState(null);
  const scheduleDialogOpen = creatingSchedule || Boolean(editingSchedule);
  const scheduleDialogTrigger = useRef(null);

  function closeScheduleForm() {
    setCreatingSchedule(false);
    setEditingSchedule(null);
    scheduleDialogTrigger.current?.focus();
  }

  useEffect(() => {
    if (!scheduleDialogOpen || schedulesBusy) {
      return undefined;
    }
    function closeOnEscape(event) {
      if (event.key === "Escape") {
        closeScheduleForm();
      }
    }
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [scheduleDialogOpen, schedulesBusy]);

  if (readOnly) {
    return (
      <aside
        aria-label="Workflow details"
        className="min-h-0 min-w-0 overflow-y-auto border-l border-[#e5e5e7] bg-white px-4 py-6"
      >
        <p className="m-0 text-xs text-[#737373]">View only</p>
        <h2 className="mt-1 text-base font-medium text-[#171717]">
          Workflow settings
        </h2>
        <p className="mt-4 text-[13px] leading-5 text-[#525252]">
          You can view this workflow and run it, but only its Company Admin or
          Team Lead can change its settings.
        </p>
      </aside>
    );
  }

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
                <section
                  aria-label="Workflow schedules"
                  className="grid gap-2 max-[760px]:col-span-full"
                >
                  <h3 className="m-0 text-sm font-medium text-[#262626]">
                    Schedules for {workflow?.name || "this workflow"}
                  </h3>
                  {schedules.some((schedule) => schedule._draftAction) && (
                    <p className="m-0 text-xs leading-[1.5] text-[#737373]">
                      Schedule changes are drafts until you save the workflow.
                    </p>
                  )}
                  <button
                    className="cursor-pointer min-h-9 rounded-lg border border-transparent bg-[#285dc4] text-xs font-medium text-white hover:bg-[#214eaa] disabled:cursor-not-allowed disabled:opacity-50"
                    disabled={schedulesBusy}
                    onClick={(event) => {
                      scheduleDialogTrigger.current = event.currentTarget;
                      setEditingSchedule(null);
                      setCreatingSchedule(true);
                    }}
                    type="button"
                  >
                    Create schedule
                  </button>
                  {schedules.map((schedule) => {
                    const status = getScheduleStatus(schedule);
                    const actions = getScheduleActions(schedule);
                    const isDraft = Boolean(schedule._draftAction);
                    const isPendingDelete = schedule._draftAction === "delete";
                    return (
                      <div
                        className="grid gap-2 rounded-lg border border-[#e5e5e7] p-2"
                        key={schedule._id}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <strong className="text-xs text-[#525252]">
                            {schedule.name} · {scheduleTypeLabel(schedule.type)}
                          </strong>
                          <span
                            className={`rounded-md px-2 py-1 text-xs font-medium ${scheduleStatusClasses[isPendingDelete ? "cancelled" : status]}`}
                          >
                            {isPendingDelete
                              ? "Delete pending"
                              : isDraft
                                ? "Unsaved"
                                : scheduleStatusLabel(status)}
                          </span>
                        </div>
                        <span className="text-xs text-[#737373]">
                          {scheduleRecurrenceSummary(schedule)}
                        </span>
                        {!isDraft && (
                          <span className="text-xs text-[#737373]">
                            Next: {scheduleNextRunSummary(schedule)} (
                            {schedule.timezone || "UTC"})
                          </span>
                        )}
                        {!isDraft && schedule.lastRunAt && (
                          <span className="text-xs text-[#737373]">
                            Last run:{" "}
                            {formatScheduleTimestamp(
                              schedule.lastRunAt,
                              schedule.timezone || "UTC",
                            )}
                          </span>
                        )}
                        <div className="flex flex-wrap gap-2">
                          {isDraft ? (
                            isPendingDelete ? (
                              <button
                                className="min-h-9 rounded-lg border border-[#d4d4d8] bg-white px-3 text-xs font-medium text-[#525252]"
                                disabled={schedulesBusy}
                                onClick={() =>
                                  onDiscardScheduleChange(schedule._draftKey)
                                }
                                type="button"
                              >
                                Undo delete
                              </button>
                            ) : (
                              <>
                                <button
                                  className="cursor-pointer min-h-9 rounded-lg border border-[#d4d4d8] bg-white px-3 text-xs font-medium text-[#525252]"
                                  disabled={schedulesBusy}
                                  onClick={(event) => {
                                    scheduleDialogTrigger.current =
                                      event.currentTarget;
                                    setCreatingSchedule(false);
                                    setEditingSchedule(schedule);
                                  }}
                                  type="button"
                                >
                                  Edit
                                </button>
                                <button
                                  className="cursor-pointer min-h-9 rounded-lg border border-[#d4d4d8] bg-white px-3 text-xs font-medium text-[#525252]"
                                  disabled={schedulesBusy}
                                  onClick={() =>
                                    onDiscardScheduleChange(schedule._draftKey)
                                  }
                                  type="button"
                                >
                                  {schedule._draftAction === "create"
                                    ? "Discard schedule"
                                    : "Discard changes"}
                                </button>
                              </>
                            )
                          ) : (
                            <>
                              {actions.canEdit && (
                                <button
                                  className="cursor-pointer min-h-9 rounded-lg border border-[#d4d4d8] bg-white hover:bg-[#f4f4f5] px-3 text-xs font-medium text-[#525252] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                                  disabled={schedulesBusy}
                                  onClick={(event) => {
                                    scheduleDialogTrigger.current =
                                      event.currentTarget;
                                    setCreatingSchedule(false);
                                    setEditingSchedule(schedule);
                                  }}
                                  type="button"
                                >
                                  Edit
                                </button>
                              )}
                              {(actions.canPause || actions.canResume) && (
                                <button
                                  className="cursor-pointer min-h-9 rounded-lg border border-[#d4d4d8] bg-white hover:bg-[#f4f4f5] px-3 text-xs font-medium text-[#525252] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                                  disabled={schedulesBusy}
                                  onClick={() =>
                                    onSetScheduleActive(
                                      schedule._id,
                                      actions.canResume,
                                    )
                                  }
                                  type="button"
                                >
                                  {actions.canPause ? "Pause" : "Resume"}
                                </button>
                              )}
                              {actions.canCancel && (
                                <button
                                  className="cursor-pointer min-h-9 rounded-lg border border-[#f0d2d5] bg-white hover:bg-[#fff5f5] px-3 text-xs font-medium text-[#b42332] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                                  disabled={schedulesBusy}
                                  onClick={() => onCancelSchedule(schedule._id)}
                                  type="button"
                                >
                                  Cancel
                                </button>
                              )}
                              {actions.canDelete && (
                                <button
                                  className="cursor-pointer min-h-9 rounded-lg border border-[#f0d2d5] bg-white px-3 text-xs font-medium text-[#b42332] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0]"
                                  disabled={schedulesBusy}
                                  onClick={() => onDeleteSchedule(schedule._id)}
                                  type="button"
                                >
                                  Delete
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                  {schedulesHasNext && (
                    <button
                      className="min-h-9 rounded-lg border border-[#d4d4d8] bg-white text-xs font-medium text-[#525252] hover:bg-[#f4f4f5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={schedulesLoading || schedulesBusy}
                      onClick={onLoadMoreSchedules}
                      type="button"
                    >
                      Load more
                    </button>
                  )}
                  {schedulesLoading && (
                    <p className="m-0 text-xs text-[#737373]" role="status">
                      Loading schedules…
                    </p>
                  )}
                  {!schedulesLoading &&
                    !schedulesLoadError &&
                    schedules.length === 0 && (
                      <p className="m-0 text-xs text-[#737373]">
                        No schedules for this workflow yet.
                      </p>
                    )}
                  {!creatingSchedule &&
                    !editingSchedule &&
                    schedulesLoadError && (
                      <div className="grid gap-2">
                        <p className="m-0 text-xs text-[#b42332]" role="alert">
                          {schedulesLoadError}
                        </p>
                        <button
                          className="min-h-9 justify-self-start rounded-lg border border-[#d4d4d8] bg-white px-3 text-xs font-medium text-[#525252]"
                          disabled={schedulesLoading}
                          onClick={onRefreshSchedules}
                          type="button"
                        >
                          Retry loading schedules
                        </button>
                      </div>
                    )}
                </section>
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
                      className="cursor-pointer mt-2 min-h-9 w-full rounded-lg border border-[#d4d4d8] bg-white text-xs font-medium text-[#525252] hover:bg-[#f4f4f5] disabled:cursor-not-allowed disabled:opacity-50"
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
                        className="cursor-pointer min-h-9 rounded-lg border border-[#d4bd7f] bg-white text-xs font-medium text-[#805f1c] hover:bg-[#fdf8ef]"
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
                    className="cursor-pointer min-h-9 rounded-lg border border-[#d4d4d8] bg-white text-xs font-medium text-[#525252] hover:bg-[#f4f4f5] disabled:cursor-not-allowed disabled:opacity-50"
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
                      className="cursor-pointer min-h-9 rounded-lg border border-[#f0d2d5] bg-white text-xs font-medium text-[#b42332] hover:bg-[#fff5f5] disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={webhookBusy}
                      onClick={onDeactivate}
                      type="button"
                    >
                      Deactivate webhook
                    </button>
                  ) : (
                    <button
                      className="cursor-pointer min-h-9 rounded-lg border border-transparent bg-[#285dc4] text-xs font-medium text-white hover:bg-[#214eaa] disabled:cursor-not-allowed disabled:opacity-50"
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
                      className="cursor-pointer min-h-9 rounded-lg border border-[#f0d2d5] bg-white text-xs font-medium text-[#b42332] hover:bg-[#fff5f5] disabled:cursor-not-allowed disabled:opacity-50"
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
            className="cursor-pointer mt-2 min-h-9 rounded-lg border border-[#f0d2d5] bg-white text-[13px] font-medium text-[#b42332] hover:bg-[#fff5f5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b42332] max-[760px]:col-span-full"
            onClick={onDelete}
            type="button"
          >
            Delete node
          </button>
        </div>
      )}
      {scheduleDialogOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-50 grid place-items-center bg-black/25 p-4"
            role="presentation"
            onMouseDown={(event) => {
              if (event.currentTarget === event.target && !schedulesBusy) {
                closeScheduleForm();
              }
            }}
          >
            <section
              aria-labelledby="schedule-dialog-title"
              aria-modal="true"
              className="max-h-[min(88vh,720px)] w-full max-w-[520px] overflow-y-auto rounded-xl border border-[#e5e5e7] bg-white p-5 shadow-[0_8px_24px_rgba(23,23,23,0.12)]"
              role="dialog"
            >
              <header className="mb-4 flex items-start justify-between gap-4">
                <div>
                  <p className="m-0 text-xs text-[#737373]">
                    Workflow schedule
                  </p>
                  <h2
                    className="mt-1 text-lg font-medium text-[#171717]"
                    id="schedule-dialog-title"
                  >
                    {editingSchedule ? "Edit schedule" : "Create schedule"}
                  </h2>
                </div>
                <button
                  aria-label="Close dialog"
                  autoFocus
                  className="grid size-8 shrink-0 place-items-center rounded-lg border border-[#e5e5e7] bg-white text-lg leading-none text-[#737373] hover:bg-[#f4f4f5] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] disabled:cursor-not-allowed"
                  disabled={schedulesBusy}
                  onClick={closeScheduleForm}
                  type="button"
                >
                  ×
                </button>
              </header>
              <p className="mb-4 text-xs leading-[1.5] text-[#737373]">
                Schedule changes remain drafts until you save the workflow.
              </p>
              <ScheduleForm
                busy={schedulesBusy}
                error={schedulesError}
                key={editingSchedule?._id || "create"}
                onCancel={closeScheduleForm}
                onSave={(payload) =>
                  editingSchedule
                    ? onUpdateSchedule(editingSchedule._id, payload)
                    : onCreateSchedule(payload)
                }
                schedule={editingSchedule}
              />
            </section>
          </div>,
          document.body,
        )}
    </aside>
  );
}

export default NodeConfigurationPanel;
