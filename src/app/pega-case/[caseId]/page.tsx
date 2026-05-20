'use client';

import { useEffect, useState, useCallback } from 'react';
import { useParams, useRouter } from 'next/navigation';
import {
  getCase,
  getAssignment,
  getAssignmentAction,
  submitAssignmentAction,
} from '@/lib/pega-client';
import { extractFields, buildContent } from '@/lib/metadata-interpreter';
import DynamicForm from '@/components/DynamicForm';
import type { RenderedField } from '@/types/pega';

type CaseState =
  | 'loading'
  | 'form'
  | 'submitting'
  | 'completed'
  | 'error';

interface StageInfo {
  ID: string;
  name: string;
  visited_status?: string;
}

export default function CaseProcessingPage() {
  const params = useParams();
  const router = useRouter();
  const caseId = params.caseId as string;

  const [state, setState] = useState<CaseState>('loading');
  const [error, setError] = useState<string>('');
  const [fields, setFields] = useState<RenderedField[]>([]);
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [currentAssignment, setCurrentAssignment] = useState<{
    assignmentID: string;
    actionID: string;
    name: string;
  } | null>(null);
  const [etag, setEtag] = useState<string>();
  const [stages, setStages] = useState<StageInfo[]>([]);
  const [currentStage, setCurrentStage] = useState<string>('');
  const [caseStatus, setCaseStatus] = useState<string>('');
  const [confirmationNote, setConfirmationNote] = useState<string>('');
  const [stepHistory, setStepHistory] = useState<string[]>([]);

  // ─── Load case and first assignment ───
  const loadCase = useCallback(async () => {
    try {
      setState('loading');
      setError('');

      // Step 1: GET /cases/{caseID} — get case details
      const caseResult = await getCase(caseId);
      const caseData = caseResult.data as Record<string, unknown>;
      const caseInfo = (caseData as { caseInfo?: Record<string, unknown> }).caseInfo || caseData;

      const status = (caseInfo as { status?: string }).status || '';
      setCaseStatus(status);

      const stagesData = (caseInfo as { stages?: StageInfo[] }).stages || [];
      setStages(stagesData);
      setCurrentStage((caseInfo as { stageLabel?: string }).stageLabel || '');

      // Check for assignments
      const assignments = (caseInfo as { assignments?: Array<Record<string, unknown>> }).assignments || [];

      if (assignments.length === 0) {
        // No assignments left — case might be complete
        setState('completed');
        return;
      }

      const assignment = assignments[0];
      const assignmentID = assignment.ID as string;

      // Step 2: GET /assignments/{assignmentID} — get assignment details
      const assignResult = await getAssignment(assignmentID);
      const assignData = assignResult.data as Record<string, unknown>;

      // Find available actions
      const actions = (assignData as { data?: { caseInfo?: { assignments?: Array<{ actions?: Array<{ ID: string; name: string }> }> } } })
        .data?.caseInfo?.assignments?.[0]?.actions || [];
      const firstAction = actions[0];

      if (!firstAction) {
        setError('No available actions for this assignment');
        setState('error');
        return;
      }

      const actionID = firstAction.ID;

      // Step 3: GET /assignments/{assignmentID}/actions/{actionID} — get form
      const formResult = await getAssignmentAction(assignmentID, actionID);
      const formData = formResult.data as Record<string, unknown>;
      setEtag(formResult.etag);

      // Step 4: Parse uiResources into renderable fields
      const uiResources = (formData as { uiResources?: unknown }).uiResources;
      const content =
        (formData as { data?: { caseInfo?: { content?: Record<string, unknown> } } })
          .data?.caseInfo?.content || {};

      const extractedFields = extractFields(uiResources as never, content);
      setFields(extractedFields);

      setCurrentAssignment({
        assignmentID,
        actionID,
        name: firstAction.name || 'Process',
      });

      setStepHistory((prev) => [...prev, firstAction.name || 'Step']);
      setState('form');
    } catch (err) {
      console.error('Error loading case:', err);
      setError(err instanceof Error ? err.message : 'Failed to load case');
      setState('error');
    }
  }, [caseId]);

  useEffect(() => {
    loadCase();
  }, [loadCase]);

  // ─── Submit form ───
  const handleSubmit = async (formData: Record<string, unknown>) => {
    if (!currentAssignment) return;

    try {
      setState('submitting');
      setValidationErrors({});

      const content = buildContent(formData);

      // PUT /assignments/{assignmentID}/actions/{actionID}
      const result = await submitAssignmentAction(
        currentAssignment.assignmentID,
        currentAssignment.actionID,
        content,
        etag
      );

      const responseData = result.data as Record<string, unknown>;

      // Check for confirmationNote (case complete)
      if ((responseData as { confirmationNote?: string }).confirmationNote) {
        setConfirmationNote((responseData as { confirmationNote?: string }).confirmationNote || '');
        setState('completed');
        return;
      }

      // Check for nextAssignmentInfo (more steps)
      const nextAssignment = (responseData as { nextAssignmentInfo?: { ID: string; context: string } }).nextAssignmentInfo;
      if (nextAssignment) {
        // Reload the case to get the next assignment's form
        await loadCase();
      } else {
        // No next assignment — check if case has more assignments
        await loadCase();
      }
    } catch (err) {
      console.error('Error submitting form:', err);
      setError(err instanceof Error ? err.message : 'Failed to submit');
      setState('error');
    }
  };

  // ─── Cancel ───
  const handleCancel = () => {
    router.push('/');
  };

  // ─── Stage Progress Bar ───
  const StageProgressBar = () => {
    if (stages.length === 0) return null;
    return (
      <div className="mb-8">
        <div className="flex items-center justify-between">
          {stages.map((stage, idx) => {
            const isActive = stage.name === currentStage;
            const isVisited = stage.visited_status === 'visited';
            return (
              <div key={stage.ID} className="flex items-center flex-1">
                <div className="flex flex-col items-center flex-1">
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-medium
                      ${
                        isActive
                          ? 'bg-blue-600 text-white'
                          : isVisited
                            ? 'bg-green-100 text-green-700 border-2 border-green-500'
                            : 'bg-gray-200 text-gray-500'
                      }`}
                  >
                    {isVisited && !isActive ? '✓' : idx + 1}
                  </div>
                  <span
                    className={`text-xs mt-1 ${isActive ? 'font-semibold text-blue-600' : 'text-gray-500'}`}
                  >
                    {stage.name}
                  </span>
                </div>
                {idx < stages.length - 1 && (
                  <div
                    className={`h-0.5 flex-1 mx-2 ${isVisited ? 'bg-green-400' : 'bg-gray-200'}`}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // ─── Render states ───

  if (state === 'loading' || state === 'submitting') {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-10 w-10 border-4 border-blue-600 border-t-transparent" />
          <p className="mt-4 text-gray-600">
            {state === 'loading' ? 'Loading case...' : 'Submitting...'}
          </p>
        </div>
      </div>
    );
  }

  if (state === 'error') {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="bg-white rounded-xl shadow-sm border border-red-200 p-8 max-w-md w-full">
          <div className="text-red-600 text-lg font-semibold mb-2">Error</div>
          <p className="text-gray-700 text-sm mb-4">{error}</p>
          <div className="text-xs text-gray-400 mb-4 font-mono bg-gray-50 p-3 rounded-lg break-all">
            Case ID: {decodeURIComponent(caseId)}
          </div>
          <div className="flex gap-3">
            <button
              onClick={() => loadCase()}
              className="px-4 py-2 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-700"
            >
              Retry
            </button>
            <button
              onClick={handleCancel}
              className="px-4 py-2 bg-white border border-gray-300 text-gray-700 text-sm rounded-lg hover:bg-gray-50"
            >
              Back to Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (state === 'completed') {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <div className="bg-white rounded-xl shadow-sm border border-green-200 p-8 max-w-md w-full text-center">
          <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <svg className="w-8 h-8 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h2 className="text-xl font-semibold text-gray-900 mb-2">
            Case Completed
          </h2>
          {confirmationNote && (
            <p className="text-gray-600 text-sm mb-4">{confirmationNote}</p>
          )}
          <p className="text-xs text-gray-400 mb-6 font-mono">
            {decodeURIComponent(caseId)}
          </p>
          <button
            onClick={handleCancel}
            className="px-6 py-2.5 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700"
          >
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  // ─── Form state ───
  return (
    <div className="min-h-screen bg-gray-50 py-8 px-4">
      <div className="max-w-3xl mx-auto">
        {/* Header */}
        <div className="mb-6">
          <button
            onClick={handleCancel}
            className="text-sm text-gray-500 hover:text-gray-700 mb-4 inline-flex items-center gap-1"
          >
            ← Back to Home
          </button>
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold text-gray-900">
                {currentAssignment?.name || 'Processing Case'}
              </h1>
              <p className="text-xs text-gray-400 font-mono mt-1">
                {decodeURIComponent(caseId)}
              </p>
            </div>
            {caseStatus && (
              <span className="px-3 py-1 bg-blue-50 text-blue-700 text-xs font-medium rounded-full">
                {caseStatus}
              </span>
            )}
          </div>
        </div>

        {/* Stage Progress */}
        <StageProgressBar />

        {/* Step History */}
        {stepHistory.length > 1 && (
          <div className="flex items-center gap-2 mb-6 text-xs text-gray-400">
            {stepHistory.map((step, i) => (
              <span key={i} className="flex items-center gap-2">
                {i > 0 && <span>→</span>}
                <span className={i === stepHistory.length - 1 ? 'text-blue-600 font-medium' : ''}>
                  {step}
                </span>
              </span>
            ))}
          </div>
        )}

        {/* Form Card */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6 md:p-8">
          {fields.length > 0 ? (
            <DynamicForm
              fields={fields}
              onSubmit={handleSubmit}
              onCancel={handleCancel}
              isSubmitting={state === 'submitting'}
              errors={validationErrors}
            />
          ) : (
            <div className="text-center py-12 text-gray-500">
              <p className="text-lg mb-2">No form fields returned</p>
              <p className="text-sm">
                The DX API returned a response but the metadata interpreter
                could not extract renderable fields. Check the API response
                in the browser console.
              </p>
            </div>
          )}
        </div>

        {/* Debug Info (collapsible) */}
        <details className="mt-6">
          <summary className="text-xs text-gray-400 cursor-pointer hover:text-gray-600">
            Debug: View raw fields data
          </summary>
          <pre className="mt-2 bg-gray-900 text-green-400 text-xs p-4 rounded-lg overflow-auto max-h-96">
            {JSON.stringify({ currentAssignment, fields, etag }, null, 2)}
          </pre>
        </details>
      </div>
    </div>
  );
}
