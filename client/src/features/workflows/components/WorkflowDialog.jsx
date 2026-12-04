import { useState } from "react";

const buttonBase =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border px-4 text-[13px] font-medium transition-colors duration-[140ms] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] disabled:cursor-wait disabled:opacity-60";

function WorkflowDialog({
  workflow,
  errorMessage,
  isSaving,
  onChange,
  onClose,
  onSubmit,
}) {
  const [name, setName] = useState(workflow?.name || "Untitled workflow");
  const [description, setDescription] = useState(workflow?.description || "");
  const isEditing = Boolean(workflow);

  function handleSubmit(event) {
    event.preventDefault();
    onSubmit({ name: name.trim(), description: description.trim() });
  }

  return (
    <div className="fixed inset-0 z-20 grid place-items-center bg-[rgba(23,23,23,0.4)] p-5">
      <section
        aria-labelledby="workflow-dialog-title"
        aria-modal="true"
        className="w-full max-w-[480px] rounded-xl border border-[#e5e5e7] bg-white p-6 shadow-[0_12px_32px_rgba(0,0,0,0.12)]"
        role="dialog"
      >
        <div className="mb-6 flex items-start justify-between gap-4">
          <div>
            <p className="m-0 text-xs font-normal text-[#737373]">
              {isEditing ? "Workflow details" : "New workflow"}
            </p>
            <h2
              className="mt-2 text-xl font-medium text-[#171717]"
              id="workflow-dialog-title"
            >
              {isEditing ? "Edit workflow" : "Create a workflow"}
            </h2>
          </div>
          <button
            aria-label="Close dialog"
            className="grid size-8 place-items-center rounded-[7px] border-0 bg-transparent text-[22px] leading-none text-[#737373] hover:bg-[#f4f4f5] hover:text-[#171717] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] disabled:cursor-wait"
            disabled={isSaving}
            onClick={onClose}
            type="button"
          >
            ×
          </button>
        </div>

        <form className="grid gap-4" onSubmit={handleSubmit}>
          <label
            className="grid gap-2 text-sm font-medium text-[#404040]"
            htmlFor="workflow-name"
          >
            <span>Name</span>
            <input
              autoFocus
              id="workflow-name"
              maxLength={120}
              onChange={(event) => {
                setName(event.target.value);
                onChange();
              }}
              required
              className="min-h-11 w-full rounded-lg border border-[#d4d4d8] bg-white px-3 text-sm font-normal text-[#171717] outline-none focus:border-[#356fe0] focus:ring-2 focus:ring-[#356fe0]/20"
              value={name}
            />
          </label>

          <label
            className="grid gap-2 text-sm font-medium text-[#404040]"
            htmlFor="workflow-description"
          >
            <span>
              Description{" "}
              <span className="text-xs font-normal text-[#737373]">
                (optional)
              </span>
            </span>
            <textarea
              id="workflow-description"
              maxLength={2000}
              onChange={(event) => {
                setDescription(event.target.value);
                onChange();
              }}
              rows={4}
              className="min-h-24 w-full resize-y rounded-lg border border-[#d4d4d8] bg-white px-3 py-[10px] text-sm font-normal leading-[1.5] text-[#171717] outline-none focus:border-[#356fe0] focus:ring-2 focus:ring-[#356fe0]/20"
              value={description}
            />
          </label>

          {errorMessage && (
            <p
              className="m-0 rounded-lg border border-[#fecaca] bg-[#fef2f2] px-4 py-3 text-[13px] leading-[1.5] text-[#b42332]"
              role="alert"
            >
              {errorMessage}
            </p>
          )}

          <div className="mt-1 flex justify-end gap-2">
            <button
              className={`${buttonBase} border-[#d4d4d8] bg-white text-[#404040] hover:border-[#a1a1aa] hover:bg-[#f4f4f5]`}
              disabled={isSaving}
              onClick={onClose}
              type="button"
            >
              Cancel
            </button>
            <button
              className={`${buttonBase} border-transparent bg-[#285dc4] text-white hover:bg-[#214eaa]`}
              disabled={isSaving}
              type="submit"
            >
              {isSaving
                ? "Saving…"
                : isEditing
                  ? "Save changes"
                  : "Create workflow"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

export default WorkflowDialog;
