import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, Smartphone, X } from "lucide-react";

const apkApiUrl = `${(process.env.REACT_APP_BACKEND_URL || "/").replace(/\/?$/, "/")}api/app/apk`;

export default function ApkInstallPopover({ onOpen, label }) {
  const [open, setOpen] = useState(false);
  const [downloadStarted, setDownloadStarted] = useState(false);
  const [apk, setApk] = useState(null);
  const [apkStatus, setApkStatus] = useState("loading");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const rootRef = useRef(null);
  const panelRef = useRef(null);
  const triggerRef = useRef(null);
  const downloadLocked = useRef(false);
  const resetTimer = useRef(null);

  useEffect(() => {
    if (!open) return undefined;

    const closeOnOutsideClick = (event) => {
      if (
        !rootRef.current?.contains(event.target) &&
        !panelRef.current?.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open]);

  useEffect(() => () => clearTimeout(resetTimer.current), []);

  useEffect(() => {
    if (!open) return undefined;

    const controller = new AbortController();
    setApkStatus("loading");
    setApk(null);

    fetch(`${apkApiUrl}/latest`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (response) => {
        if (response.status === 404) return null;
        if (!response.ok) throw new Error("Could not check the latest APK.");
        return response.json();
      })
      .then((result) => {
        if (controller.signal.aborted) return;
        if (!result) {
          setApkStatus("empty");
        } else if (
          typeof result.fileName === "string" &&
          result.fileName.endsWith(".apk")
        ) {
          setApk(result);
          setApkStatus("ready");
        } else {
          setApkStatus("error");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setApkStatus("error");
      });

    return () => controller.abort();
  }, [open, loadAttempt]);

  const startDownload = (event) => {
    if (downloadLocked.current) {
      event.preventDefault();
      return;
    }

    downloadLocked.current = true;
    setDownloadStarted(true);
    resetTimer.current = setTimeout(() => {
      downloadLocked.current = false;
      setDownloadStarted(false);
    }, 1200);
  };

  return (
    <div
      ref={rootRef}
      className={`tw-relative tw-z-50 tw-flex-none ${label ? "max-[768px]:tw-w-full max-[768px]:tw-max-w-[340px]" : ""}`}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-label="Download Attendify Android app"
        aria-expanded={open}
        aria-controls="attendify-install-popover"
        title="Get the Android app"
        onClick={() => {
          onOpen?.();
          if (!open) {
            setApkStatus("loading");
            setApk(null);
          }
          setOpen(!open);
        }}
        className={`${label ? "primary-btn tw-bg-none" : "tw-flex tw-h-11 tw-w-11 tw-items-center tw-justify-center tw-rounded-full tw-border-2 tw-border-white tw-shadow-lg tw-transition-colors"} tw-bg-violet-700 tw-text-white hover:tw-bg-violet-800 focus-visible:tw-outline focus-visible:tw-outline-2 focus-visible:tw-outline-offset-2 focus-visible:tw-outline-violet-700`}
      >
        <Download size={20} aria-hidden="true" />
        {label && <span>{label}</span>}
      </button>

      {open &&
        createPortal(
          <div className="tw-fixed tw-inset-0 tw-z-[4000] tw-flex tw-items-end tw-justify-center tw-bg-slate-950/40 md:tw-items-start md:tw-justify-end md:tw-bg-transparent md:tw-p-4 md:tw-pt-20">
            <div
              ref={panelRef}
              id="attendify-install-popover"
              role="dialog"
              aria-modal="true"
              aria-label="Install Attendify on Android"
              className="tw-w-full tw-max-w-md tw-max-h-[calc(100dvh-1rem)] tw-overflow-y-auto tw-rounded-t-2xl tw-border tw-border-slate-200 tw-bg-white tw-p-5 tw-pb-[max(1.25rem,env(safe-area-inset-bottom))] tw-text-left tw-shadow-2xl md:tw-w-80 md:tw-rounded-2xl md:tw-pb-5"
            >
              <div className="tw-flex tw-items-start tw-justify-between tw-gap-3">
                <div className="tw-flex tw-items-center tw-gap-3">
                  <span className="tw-flex tw-h-10 tw-w-10 tw-items-center tw-justify-center tw-rounded-xl tw-bg-violet-100 tw-text-violet-700">
                    <Smartphone size={20} aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="tw-m-0 tw-text-base tw-font-semibold tw-text-slate-900">
                      Attendify for Android
                    </h3>
                    <p className="tw-m-0 tw-text-xs tw-text-slate-500">
                      {apk?.version
                        ? `Android APK · ${apk.version}`
                        : "Android APK"}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Close installation steps"
                  onClick={() => {
                    setOpen(false);
                    triggerRef.current?.focus();
                  }}
                  className="tw-flex tw-h-9 tw-w-9 tw-flex-none tw-items-center tw-justify-center tw-rounded-lg tw-border-0 tw-bg-transparent tw-text-slate-500 hover:tw-bg-slate-100 hover:tw-text-slate-800 focus-visible:tw-outline focus-visible:tw-outline-2 focus-visible:tw-outline-violet-700"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>

              <ol className="tw-my-4 tw-list-decimal tw-space-y-2 tw-pl-5 tw-text-sm tw-leading-6 tw-text-slate-700">
                <li>Download the APK on your Android phone.</li>
                <li>
                  Open it from Downloads. If asked, allow installs from your
                  browser.
                </li>
                <li>
                  Tap Install, then Open. Connect to the college network to use
                  the app.
                </li>
              </ol>

              <div aria-live="polite" aria-busy={apkStatus === "loading"}>
                {apkStatus === "ready" ? (
                  <a
                    href={`${apkApiUrl}/download`}
                    download={apk.fileName}
                    onClick={startDownload}
                    aria-disabled={downloadStarted}
                    className="tw-flex tw-min-h-11 tw-items-center tw-justify-center tw-gap-2 tw-rounded-xl tw-bg-violet-700 tw-px-4 tw-py-2 tw-text-sm tw-font-semibold tw-text-white tw-no-underline hover:tw-bg-violet-800 hover:tw-text-white focus-visible:tw-outline focus-visible:tw-outline-2 focus-visible:tw-outline-offset-2 focus-visible:tw-outline-violet-700"
                  >
                    <Download size={17} aria-hidden="true" />
                    {downloadStarted ? "Download started" : "Download APK"}
                  </a>
                ) : (
                  <div className="tw-space-y-2">
                    <button
                      type="button"
                      disabled
                      className="tw-flex tw-min-h-11 tw-w-full tw-items-center tw-justify-center tw-rounded-xl tw-bg-slate-200 tw-px-4 tw-py-2 tw-text-sm tw-font-semibold tw-text-slate-600"
                    >
                      {apkStatus === "loading"
                        ? "Checking APK…"
                        : "Download unavailable"}
                    </button>
                    {(apkStatus === "empty" || apkStatus === "error") && (
                      <div className="tw-flex tw-items-center tw-justify-between tw-gap-3 tw-text-sm tw-text-slate-600">
                        <span>
                          {apkStatus === "empty"
                            ? "No APK is available yet."
                            : "Could not check the APK. Try again."}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setApkStatus("loading");
                            setLoadAttempt((attempt) => attempt + 1);
                          }}
                          className="tw-rounded tw-border-0 tw-bg-transparent tw-p-2 tw-font-semibold tw-text-violet-700 hover:tw-text-violet-900 focus-visible:tw-outline focus-visible:tw-outline-2 focus-visible:tw-outline-violet-700"
                        >
                          Retry
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
