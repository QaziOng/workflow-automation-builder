import { useCallback, useEffect, useId, useRef, useState } from "react";

const buttonBase =
  "inline-flex min-h-10 items-center justify-center rounded-lg border px-4 text-[13px] font-medium transition-colors duration-[140ms] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#356fe0] motion-reduce:transition-none";

export function useConfirmDialog() {
  const [options, setOptions] = useState(null);
  const resolveRef = useRef(null);
  const dialogRef = useRef(null);
  const titleId = useId();
  const messageId = useId();

  const finish = useCallback((confirmed) => {
    const resolve = resolveRef.current;
    if (!resolve) return;

    resolveRef.current = null;
    setOptions(null);
    resolve(confirmed);
  }, []);

  const confirm = useCallback(
    (nextOptions) =>
      new Promise((resolve) => {
        if (resolveRef.current) finish(false);
        resolveRef.current = resolve;
        setOptions(nextOptions);
      }),
    [finish],
  );

  useEffect(
    () => () => {
      resolveRef.current?.(false);
      resolveRef.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!options) return undefined;
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, [options]);

  return {
    confirm,
    dialog: options ? (
      <dialog
        aria-describedby={messageId}
        aria-labelledby={titleId}
        className="m-auto max-h-[calc(100%-32px)] w-[calc(100%-32px)] max-w-[440px] overflow-auto rounded-xl border border-[#e5e5e7] bg-white p-0 text-[#171717] shadow-[0_12px_32px_rgba(0,0,0,0.12)] backdrop:bg-[rgba(23,23,23,0.42)]"
        onCancel={(event) => {
          event.preventDefault();
          finish(false);
        }}
        ref={dialogRef}
      >
        <div className="grid gap-3 p-6">
          <h2 className="m-0 text-lg font-medium" id={titleId}>
            {options.title}
          </h2>
          <p
            className="m-0 text-[13px] leading-[1.5] text-[#525252]"
            id={messageId}
          >
            {options.message}
          </p>
          <div className="mt-3 flex justify-end gap-2">
            <button
              autoFocus
              className={`${buttonBase} cursor-pointer border-[#d4d4d8] bg-white text-[#404040] hover:border-[#a1a1aa] hover:bg-[#f4f4f5]`}
              onClick={() => finish(false)}
              type="button"
            >
              {options.cancelLabel || "Cancel"}
            </button>
            <button
              className={`${buttonBase}
              cursor-pointer
              ${
                options.destructive
                  ? "border-transparent bg-[#b42332] text-white hover:bg-[#951d29]"
                  : "border-transparent bg-[#285dc4] text-white hover:bg-[#214eaa]"
              }`}
              onClick={() => finish(true)}
              type="button"
            >
              {options.confirmLabel || "Continue"}
            </button>
          </div>
        </div>
      </dialog>
    ) : null,
  };
}
