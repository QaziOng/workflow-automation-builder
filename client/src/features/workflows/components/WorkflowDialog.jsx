import { useState } from "react";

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
    <div className="dashboard-dialog-backdrop">
      <section
        aria-labelledby="workflow-dialog-title"
        aria-modal="true"
        className="dashboard-dialog"
        role="dialog"
      >
        <div className="dashboard-dialog__header">
          <div>
            <p className="dashboard-eyebrow">
              {isEditing ? "Workflow details" : "New workflow"}
            </p>
            <h2 id="workflow-dialog-title">
              {isEditing ? "Edit workflow" : "Create a workflow"}
            </h2>
          </div>
          <button
            aria-label="Close dialog"
            className="dashboard-icon-button"
            disabled={isSaving}
            onClick={onClose}
            type="button"
          >
            ×
          </button>
        </div>

        <form className="dashboard-dialog__form" onSubmit={handleSubmit}>
          <label className="dashboard-form-field" htmlFor="workflow-name">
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
              value={name}
            />
          </label>

          <label
            className="dashboard-form-field"
            htmlFor="workflow-description"
          >
            <span>
              Description <span className="dashboard-optional">(optional)</span>
            </span>
            <textarea
              id="workflow-description"
              maxLength={2000}
              onChange={(event) => {
                setDescription(event.target.value);
                onChange();
              }}
              rows={4}
              value={description}
            />
          </label>

          {errorMessage && (
            <p className="dashboard-error" role="alert">
              {errorMessage}
            </p>
          )}

          <div className="dashboard-dialog__actions">
            <button
              className="dashboard-button dashboard-button--secondary"
              disabled={isSaving}
              onClick={onClose}
              type="button"
            >
              Cancel
            </button>
            <button
              className="dashboard-button dashboard-button--primary"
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
