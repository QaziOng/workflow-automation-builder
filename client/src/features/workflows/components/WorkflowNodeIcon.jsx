function WorkflowNodeIcon({ type, className = "" }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height="18"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.5"
      viewBox="0 0 24 24"
      width="18"
    >
      {type === "trigger" ? (
        <path d="m13.5 2.5-8 9.5h5.5l-.8 9.5 8.3-11h-5.7l.7-8Z" />
      ) : type === "condition" ? (
        <path d="m12 3 9 9-9 9-9-9 9-9Z" />
      ) : (
        <path d="M7 17 17 7M7 7h10v10" />
      )}
    </svg>
  );
}

export default WorkflowNodeIcon;
