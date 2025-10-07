import { useCallback, useEffect, useMemo, useState } from "react";
import { Dialog } from "@excalidraw/excalidraw/components/Dialog";
import Spinner from "@excalidraw/excalidraw/components/Spinner";
import {
  CLOUD_SYNC_PROVIDER_LABEL,
  deleteCloudFlow,
  getCurrentCloudFlowId,
  isCloudSyncConfigured,
  listCloudFlows,
  loadCloudFlow,
  saveCloudFlow,
  setCurrentCloudFlowId,
  startNewFlow,
  type CloudFlowSummary,
} from "../data/cloudSync";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

import "./CloudFlowDialog.scss";

type CloudFlowDialogProps = {
  isOpen: boolean;
  onClose: () => void;
  excalidrawAPI: ExcalidrawImperativeAPI;
};

const formatDate = (value: string | null) => {
  if (!value) {
    return "Unknown";
  }
  try {
    return new Date(value).toLocaleString();
  } catch (error) {
    console.warn("Unable to format date", error);
    return value;
  }
};

const normalizeName = (value: string) => {
  const trimmed = value.trim();
  return trimmed.length ? trimmed : "Untitled flow";
};

export const CloudFlowDialog = ({
  isOpen,
  onClose,
  excalidrawAPI,
}: CloudFlowDialogProps) => {
  const [flows, setFlows] = useState<CloudFlowSummary[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flowName, setFlowName] = useState("Untitled flow");
  const [currentFlowId, setCurrentFlowId] = useState<string | null>(null);

  const configured = useMemo(() => isCloudSyncConfigured(), []);

  const refreshFlows = useCallback(async () => {
    if (!configured) {
      return;
    }
    setIsLoading(true);
    try {
      const items = await listCloudFlows();
      setFlows(items);
      setError(null);
    } catch (err) {
      console.error(err);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsLoading(false);
    }
  }, [configured]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const initialName = normalizeName(excalidrawAPI.getName() || "Untitled flow");
    setFlowName(initialName);
    const storedId = getCurrentCloudFlowId();
    setCurrentFlowId(storedId);
    if (configured) {
      refreshFlows();
    }
    setError(null);
  }, [configured, excalidrawAPI, isOpen, refreshFlows]);

  const handleSave = useCallback(
    async (mode: "new" | "update") => {
      if (!configured) {
        return;
      }
      setIsSaving(true);
      try {
        const targetId = mode === "update" ? currentFlowId : null;
        const result = await saveCloudFlow(excalidrawAPI, {
          id: targetId,
          name: flowName,
        });
        setCurrentFlowId(result.id);
        setCurrentCloudFlowId(result.id);
        excalidrawAPI.setToast({
          message:
            mode === "new"
              ? `Saved "${result.name}" to ${CLOUD_SYNC_PROVIDER_LABEL}`
              : `Updated "${result.name}"`,
        });
        setError(null);
        await refreshFlows();
      } catch (err) {
        console.error(err);
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setIsSaving(false);
      }
    },
    [configured, currentFlowId, excalidrawAPI, flowName, refreshFlows],
  );

  const handleLoad = useCallback(
    async (id: string) => {
      setIsLoading(true);
      try {
        const flow = await loadCloudFlow(excalidrawAPI, id);
        const nextName = normalizeName(flow.name);
        setFlowName(nextName);
        setCurrentFlowId(flow.id);
        excalidrawAPI.setToast({ message: `Loaded "${nextName}"` });
        setError(null);
      } catch (err) {
        console.error(err);
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setIsLoading(false);
      }
    },
    [excalidrawAPI],
  );

  const handleDelete = useCallback(
    async (id: string) => {
      if (!window.confirm("Delete this flow from the cloud?")) {
        return;
      }
      setIsLoading(true);
      try {
        await deleteCloudFlow(id);
        if (currentFlowId === id) {
          setCurrentFlowId(null);
        }
        excalidrawAPI.setToast({ message: "Flow deleted" });
        await refreshFlows();
      } catch (err) {
        console.error(err);
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setIsLoading(false);
      }
    },
    [currentFlowId, excalidrawAPI, refreshFlows],
  );

  const handleStartNew = useCallback(() => {
    if (
      !window.confirm(
        "Start a new flow? Unsaved changes on the canvas will be cleared.",
      )
    ) {
      return;
    }
    startNewFlow(excalidrawAPI);
    setFlowName("Untitled flow");
    setCurrentFlowId(null);
    setError(null);
  }, [excalidrawAPI]);

  if (!isOpen) {
    return null;
  }

  return (
    <Dialog title="Cloud flows" onCloseRequest={onClose} size="wide">
      <div className="cloud-flow-dialog">
        {!configured ? (
          <div className="cloud-flow-dialog__empty-state">
            <p>
              {`Configure ${CLOUD_SYNC_PROVIDER_LABEL} to enable cloud sync.`}
            </p>
            <p>
              Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code>{" "}
              to your environment, then restart the app.
            </p>
          </div>
        ) : (
          <>
            <section className="cloud-flow-dialog__section">
              <header className="cloud-flow-dialog__section-header">
                <h3>Current flow</h3>
                <button
                  className="cloud-flow-dialog__button cloud-flow-dialog__button--ghost"
                  onClick={refreshFlows}
                  disabled={isLoading}
                >
                  Refresh list
                </button>
              </header>
              <label className="cloud-flow-dialog__field">
                <span>Flow name</span>
                <input
                  className="cloud-flow-dialog__input"
                  value={flowName}
                  onChange={(event) => setFlowName(event.target.value)}
                  placeholder="Untitled flow"
                />
              </label>
              <div className="cloud-flow-dialog__actions">
                <button
                  className="cloud-flow-dialog__button"
                  onClick={() => handleSave("new")}
                  disabled={isSaving || isLoading}
                >
                  {isSaving ? "Saving..." : "Save as new"}
                </button>
                {currentFlowId && (
                  <button
                    className="cloud-flow-dialog__button"
                    onClick={() => handleSave("update")}
                    disabled={isSaving || isLoading}
                  >
                    {isSaving ? "Saving..." : "Update saved flow"}
                  </button>
                )}
                <button
                  className="cloud-flow-dialog__button cloud-flow-dialog__button--ghost"
                  onClick={handleStartNew}
                  disabled={isLoading}
                >
                  Start new flow
                </button>
              </div>
            </section>

            <section className="cloud-flow-dialog__section">
              <header className="cloud-flow-dialog__section-header">
                <h3>Synced flows</h3>
                {isLoading && <Spinner size="1.5rem" />}
              </header>
              {flows.length === 0 ? (
                <p className="cloud-flow-dialog__muted">
                  No flows synced yet. Save one above to get started.
                </p>
              ) : (
                <ul className="cloud-flow-dialog__list">
                  {flows.map((flow) => {
                    const isActive = currentFlowId === flow.id;
                    return (
                      <li
                        key={flow.id}
                        className={`cloud-flow-dialog__list-item${
                          isActive ? " cloud-flow-dialog__list-item--active" : ""
                        }`}
                      >
                        <div className="cloud-flow-dialog__list-item-body">
                          <span className="cloud-flow-dialog__flow-name">
                            {flow.name}
                          </span>
                          <span className="cloud-flow-dialog__flow-updated">
                            Updated {formatDate(flow.updatedAt)}
                          </span>
                        </div>
                        <div className="cloud-flow-dialog__list-actions">
                          <button
                            className="cloud-flow-dialog__button cloud-flow-dialog__button--ghost"
                            onClick={() => handleLoad(flow.id)}
                            disabled={isLoading}
                          >
                            Restore
                          </button>
                          <button
                            className="cloud-flow-dialog__button cloud-flow-dialog__button--danger"
                            onClick={() => handleDelete(flow.id)}
                            disabled={isLoading}
                          >
                            Delete
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </>
        )}

        {error && <div className="cloud-flow-dialog__error">{error}</div>}
      </div>
    </Dialog>
  );
};
