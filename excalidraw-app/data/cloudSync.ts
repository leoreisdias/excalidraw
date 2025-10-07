import { serializeAsJSON } from "@excalidraw/excalidraw/data/json";
import { restore } from "@excalidraw/excalidraw/data/restore";
import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type { ImportedDataState } from "@excalidraw/excalidraw/data/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

export type CloudFlowSummary = {
  id: string;
  name: string;
  updatedAt: string | null;
};

export type CloudFlowDetail = CloudFlowSummary & {
  scene: string;
};

const CLIENT_ID_STORAGE_KEY = "excalidraw-cloud-flow-device-id";
const CURRENT_FLOW_ID_STORAGE_KEY = "excalidraw-cloud-flow-current-id";

const DEFAULT_TABLE = "excalidraw_flows";

const createRandomId = () => {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `flow_${Math.random().toString(36).slice(2, 10)}${Date.now()}`;
};

const getLocalStorageItem = (key: string) => {
  try {
    return window.localStorage.getItem(key);
  } catch (error) {
    console.warn("Unable to access localStorage", error);
    return null;
  }
};

const setLocalStorageItem = (key: string, value: string | null) => {
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
  } catch (error) {
    console.warn("Unable to write to localStorage", error);
  }
};

const getClientId = () => {
  let id = getLocalStorageItem(CLIENT_ID_STORAGE_KEY);
  if (!id) {
    id = createRandomId();
    setLocalStorageItem(CLIENT_ID_STORAGE_KEY, id);
  }
  return id;
};

const getConfiguredSupabase = () => {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const restUrl = import.meta.env.VITE_SUPABASE_REST_URL as string | undefined;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !anonKey) {
    return null;
  }
  const normalizedUrl = url.replace(/\/$/, "");
  return {
    restEndpoint: (restUrl || `${normalizedUrl}/rest/v1`).replace(/\/$/, ""),
    apiKey: anonKey,
    table:
      (import.meta.env.VITE_SUPABASE_FLOW_TABLE as string | undefined) ||
      DEFAULT_TABLE,
  };
};

const extractSupabaseError = async (response: Response) => {
  let message = response.statusText || "Request failed";
  try {
    const data = await response.json();
    if (data?.message) {
      message = data.message;
    } else if (typeof data === "string") {
      message = data;
    }
  } catch (_error) {
    try {
      const text = await response.text();
      if (text) {
        message = text;
      }
    } catch (error) {
      console.warn("Unable to extract Supabase error", error);
    }
  }
  return message;
};

const supabaseFetch = async (path: string, init?: RequestInit) => {
  const config = getConfiguredSupabase();
  if (!config) {
    throw new Error(
      "Supabase is not configured. Provide VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.",
    );
  }
  const headers: HeadersInit = {
    apikey: config.apiKey,
    Authorization: `Bearer ${config.apiKey}`,
    "Content-Type": "application/json",
    ...(init?.headers || {}),
  };
  const response = await fetch(`${config.restEndpoint}/${path}`, {
    ...init,
    headers,
  });
  if (!response.ok) {
    const message = await extractSupabaseError(response);
    throw new Error(message);
  }
  return response;
};

export const isCloudSyncConfigured = () => !!getConfiguredSupabase();

export const getCurrentCloudFlowId = () =>
  getLocalStorageItem(CURRENT_FLOW_ID_STORAGE_KEY);

export const setCurrentCloudFlowId = (flowId: string | null) => {
  setLocalStorageItem(CURRENT_FLOW_ID_STORAGE_KEY, flowId);
};

export const listCloudFlows = async (): Promise<CloudFlowSummary[]> => {
  const config = getConfiguredSupabase();
  if (!config) {
    throw new Error("Cloud sync is not configured.");
  }
  const clientId = getClientId();
  const params = new URLSearchParams();
  params.append("select", "id,name,updated_at");
  params.append("order", "updated_at.desc.nullslast");
  params.append("client_id", `eq.${clientId}`);
  const response = await supabaseFetch(`${config.table}?${params.toString()}`);
  const data = (await response.json()) as Array<{
    id: string;
    name: string | null;
    updated_at: string | null;
  }>;
  return data.map((row) => ({
    id: row.id,
    name: row.name ?? "Untitled flow",
    updatedAt: row.updated_at,
  }));
};

const fetchCloudFlow = async (id: string): Promise<CloudFlowDetail> => {
  const config = getConfiguredSupabase();
  if (!config) {
    throw new Error("Cloud sync is not configured.");
  }
  const clientId = getClientId();
  const params = new URLSearchParams();
  params.append("select", "id,name,scene,updated_at");
  params.append("id", `eq.${id}`);
  params.append("client_id", `eq.${clientId}`);
  const response = await supabaseFetch(`${config.table}?${params.toString()}`);
  const data = (await response.json()) as Array<{
    id: string;
    name: string | null;
    scene: string;
    updated_at: string | null;
  }>;
  if (!data.length) {
    throw new Error("Flow not found.");
  }
  const flow = data[0];
  return {
    id: flow.id,
    name: flow.name ?? "Untitled flow",
    scene: flow.scene,
    updatedAt: flow.updated_at,
  };
};

export const deleteCloudFlow = async (id: string) => {
  const config = getConfiguredSupabase();
  if (!config) {
    throw new Error("Cloud sync is not configured.");
  }
  const clientId = getClientId();
  const params = new URLSearchParams();
  params.append("id", `eq.${id}`);
  params.append("client_id", `eq.${clientId}`);
  await supabaseFetch(`${config.table}?${params.toString()}`, {
    method: "DELETE",
  });
  const currentId = getCurrentCloudFlowId();
  if (currentId === id) {
    setCurrentCloudFlowId(null);
  }
};

export const saveCloudFlow = async (
  excalidrawAPI: ExcalidrawImperativeAPI,
  options: { id?: string | null; name?: string },
): Promise<CloudFlowSummary> => {
  const config = getConfiguredSupabase();
  if (!config) {
    throw new Error("Cloud sync is not configured.");
  }
  const clientId = getClientId();
  const elements = excalidrawAPI.getSceneElements();
  const appState = excalidrawAPI.getAppState();
  const files = excalidrawAPI.getFiles();
  const serialized = serializeAsJSON(elements, appState, files, "database");
  const normalizedName = options.name?.trim() || excalidrawAPI.getName() || "Untitled flow";
  const timestamp = new Date().toISOString();

  if (options.id) {
    const params = new URLSearchParams();
    params.append("id", `eq.${options.id}`);
    params.append("client_id", `eq.${clientId}`);
    const response = await supabaseFetch(`${config.table}?${params.toString()}`, {
      method: "PATCH",
      headers: {
        Prefer: "return=representation",
      },
      body: JSON.stringify({
        name: normalizedName,
        scene: serialized,
        updated_at: timestamp,
      }),
    });
    const data = (await response.json()) as Array<{
      id: string;
      name: string | null;
      updated_at: string | null;
    }>;
    if (!data.length) {
      throw new Error("Flow not found.");
    }
    const flow = data[0];
    setCurrentCloudFlowId(flow.id);
    return {
      id: flow.id,
      name: flow.name ?? normalizedName,
      updatedAt: flow.updated_at,
    };
  }

  const id = createRandomId();
  const response = await supabaseFetch(config.table, {
    method: "POST",
    headers: {
      Prefer: "return=representation",
    },
    body: JSON.stringify({
      id,
      client_id: clientId,
      name: normalizedName,
      scene: serialized,
      updated_at: timestamp,
    }),
  });
  const data = (await response.json()) as {
    id: string;
    name: string | null;
    updated_at: string | null;
  }[];
  const flow = data[0];
  setCurrentCloudFlowId(flow.id);
  return {
    id: flow.id,
    name: flow.name ?? normalizedName,
    updatedAt: flow.updated_at,
  };
};

export const loadCloudFlow = async (
  excalidrawAPI: ExcalidrawImperativeAPI,
  id: string,
) => {
  const flow = await fetchCloudFlow(id);
  const data = JSON.parse(flow.scene) as Pick<
    ImportedDataState,
    "appState" | "elements" | "files"
  >;
  const { elements, appState, files } = restore(
    data,
    excalidrawAPI.getAppState(),
    excalidrawAPI.getSceneElementsIncludingDeleted(),
    {
      refreshDimensions: true,
      repairBindings: true,
      deleteInvisibleElements: true,
    },
  );
  const restoredFiles = Object.values(files);
  if (restoredFiles.length) {
    excalidrawAPI.addFiles(restoredFiles);
  }
  excalidrawAPI.updateScene({
    elements,
    appState,
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  setCurrentCloudFlowId(flow.id);
  return flow;
};

export const startNewFlow = (excalidrawAPI: ExcalidrawImperativeAPI) => {
  excalidrawAPI.resetScene();
  setCurrentCloudFlowId(null);
};

export const CLOUD_SYNC_PROVIDER_LABEL = "Supabase";
