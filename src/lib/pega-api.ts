import pegaConfig from '../../../pega-config.json';
import type {
  PegaConfig,
  CreateCaseResponse,
  AssignmentActionResponse,
  CaseData,
} from '@/types/pega';

const config = pegaConfig as PegaConfig;

// ─── Auth Header ───
function getAuthHeader(): string {
  if (config.auth.type === 'basic') {
    const encoded = Buffer.from(
      `${config.auth.username}:${config.auth.password}`
    ).toString('base64');
    return `Basic ${encoded}`;
  }
  // For OAuth, you'd implement token exchange here
  throw new Error('OAuth not implemented in this POC — use basic auth');
}

// ─── Base URL builder ───
function apiUrl(path: string): string {
  const base = config.pegaServer.baseUrl.replace(/\/$/, '');
  const alias = config.pegaServer.appAlias;
  // If appAlias is set, use /prweb/app/{alias}/api/application/v2
  // Otherwise use /prweb/api/application/v2
  const prefix = alias
    ? `${base.replace('/prweb', '')}/prweb/app/${alias}${config.pegaServer.apiBasePath}`
    : `${base}${config.pegaServer.apiBasePath}`;
  return `${prefix}${path}`;
}

// ─── Common headers ───
function headers(extra: Record<string, string> = {}): Record<string, string> {
  return {
    Authorization: getAuthHeader(),
    'Content-Type': 'application/json',
    ...extra,
  };
}

// ─── Generic fetch wrapper ───
async function pegaFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<{ data: T; etag?: string; status: number }> {
  const response = await fetch(url, {
    ...options,
    headers: {
      ...headers(),
      ...(options.headers as Record<string, string>),
    },
    // Don't cache DX API responses
    cache: 'no-store',
  });

  if (!response.ok) {
    const errorBody = await response.text();
    console.error(`Pega API error [${response.status}]: ${errorBody}`);
    throw new Error(
      `Pega DX API error: ${response.status} ${response.statusText}`
    );
  }

  const data = (await response.json()) as T;
  const etag = response.headers.get('etag') || undefined;

  return { data, etag, status: response.status };
}

// ═══════════════════════════════════════════
// DX API V2 ENDPOINTS
// ═══════════════════════════════════════════

/**
 * GET /casetypes
 * Returns available case types for the application
 */
export async function getCaseTypes() {
  const url = apiUrl('/casetypes');
  return pegaFetch<{ caseTypes: Array<{ ID: string; name: string }> }>(url);
}

/**
 * POST /cases
 * Creates a new case with optional starting fields
 */
export async function createCase(
  caseTypeID: string,
  startingFields?: Record<string, unknown>
): Promise<{ data: CreateCaseResponse; etag?: string }> {
  const url = apiUrl('/cases');
  const body: Record<string, unknown> = { caseTypeID };

  if (startingFields && Object.keys(startingFields).length > 0) {
    body.content = startingFields;
  }

  return pegaFetch<CreateCaseResponse>(url, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

/**
 * GET /cases/{caseID}
 * Retrieves case details with UI metadata
 */
export async function getCase(
  caseID: string,
  viewType: 'page' | 'none' = 'page'
): Promise<{ data: CaseData; etag?: string }> {
  const url = apiUrl(`/cases/${encodeURIComponent(caseID)}?viewType=${viewType}`);
  return pegaFetch<CaseData>(url);
}

/**
 * GET /assignments/{assignmentID}
 * Retrieves assignment details
 */
export async function getAssignment(assignmentID: string) {
  const url = apiUrl(`/assignments/${encodeURIComponent(assignmentID)}`);
  return pegaFetch<AssignmentActionResponse>(url);
}

/**
 * GET /assignments/{assignmentID}/actions/{actionID}
 * Retrieves the form/view for a specific action on an assignment
 */
export async function getAssignmentAction(
  assignmentID: string,
  actionID: string
): Promise<{ data: AssignmentActionResponse; etag?: string }> {
  const url = apiUrl(
    `/assignments/${encodeURIComponent(assignmentID)}/actions/${encodeURIComponent(actionID)}`
  );
  return pegaFetch<AssignmentActionResponse>(url);
}

/**
 * PUT /assignments/{assignmentID}/actions/{actionID}
 * Submits form data for an assignment action
 */
export async function submitAssignmentAction(
  assignmentID: string,
  actionID: string,
  content: Record<string, unknown>,
  etag?: string
): Promise<{ data: AssignmentActionResponse; etag?: string }> {
  const url = apiUrl(
    `/assignments/${encodeURIComponent(assignmentID)}/actions/${encodeURIComponent(actionID)}`
  );

  const extraHeaders: Record<string, string> = {};
  if (etag) {
    extraHeaders['If-Match'] = etag;
  }

  return pegaFetch<AssignmentActionResponse>(url, {
    method: 'PUT',
    body: JSON.stringify({ content }),
    headers: extraHeaders,
  });
}

/**
 * PUT /cases/{caseID}
 * Updates case data
 */
export async function updateCase(
  caseID: string,
  content: Record<string, unknown>,
  etag?: string
) {
  const url = apiUrl(`/cases/${encodeURIComponent(caseID)}`);

  const extraHeaders: Record<string, string> = {};
  if (etag) {
    extraHeaders['If-Match'] = etag;
  }

  return pegaFetch(url, {
    method: 'PUT',
    body: JSON.stringify({ content }),
    headers: extraHeaders,
  });
}

/**
 * GET /data_views/{dataViewID}
 * Queries a data view / data page
 */
export async function getDataView(
  dataViewID: string,
  params?: Record<string, string>
) {
  const searchParams = new URLSearchParams(params || {});
  const query = searchParams.toString();
  const url = apiUrl(
    `/data_views/${encodeURIComponent(dataViewID)}${query ? `?${query}` : ''}`
  );
  return pegaFetch(url);
}

// ─── Config getter ───
export function getPegaConfig(): PegaConfig {
  return config;
}
