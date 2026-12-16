import { GoogleGenAI } from '@google/genai';
import type { HeuristicSolverResult } from '../domain/solverAssistant.ts';

export interface SolverAiAdvisory {
  executiveSummary: string;
  bottleneckAnalysis: string;
  capacityNotes: string;
  priorityRecommendations: string[];
}

export interface SolverAiAdvisoryResponse {
  available: boolean;
  model: string;
  advisory: SolverAiAdvisory | null;
  error?: string;
}

const ADVISORY_SCHEMA = {
  type: 'object',
  properties: {
    executiveSummary: {
      type: 'string',
      description: 'Concise 1-2 sentence assessment of the heuristic constraint optimization run.',
    },
    bottleneckAnalysis: {
      type: 'string',
      description: 'Analysis of detected faculty scheduling bottlenecks (double-bookings, daily overload, consecutive teaching hours) and how they were resolved or remain.',
    },
    capacityNotes: {
      type: 'string',
      description: 'Analysis of classroom/laboratory capacity fit against section enrollment and any room overlap repairs.',
    },
    priorityRecommendations: {
      type: 'array',
      items: { type: 'string' },
      description: '2-4 concrete, actionable scheduling recommendations for the academic coordinator.',
    },
  },
  required: [
    'executiveSummary',
    'bottleneckAnalysis',
    'capacityNotes',
    'priorityRecommendations',
  ],
};

export async function generateSolverAdvisory(
  sectionName: string,
  studentCount: number,
  solverResult: HeuristicSolverResult,
): Promise<SolverAiAdvisoryResponse> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const model = 'gemini-3.5-flash-lite';

  if (!apiKey) {
    return {
      available: false,
      model,
      advisory: null,
      error: 'GEMINI_API_KEY is not configured in server environment; heuristic solver results are shown without AI commentary.',
    };
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' }, timeout: 30000 },
    });

    const payload = {
      sectionName,
      studentCount,
      stats: solverResult.stats,
      detectedIssues: solverResult.issues.slice(0, 12).map((i) => ({
        category: i.category,
        severity: i.severity,
        code: i.code,
        message: i.message,
        resolved: i.resolved,
      })),
      repairActions: solverResult.repairActions.slice(0, 12).map((a) => ({
        actionType: a.actionType,
        subjectCode: a.subjectCode,
        fromLabel: a.fromLabel,
        toLabel: a.toLabel,
        summary: a.summary,
      })),
      beforeBreakdown: solverResult.beforeValidation.breakdown,
      afterBreakdown: solverResult.afterValidation.breakdown,
    };

    const interactionPromise = ai.interactions.create({
      model,
      store: false,
      system_instruction:
        'You are a Principal Academic Operations & Constraint Optimization Advisor for an engineering university timetable system. Be precise, concise, and factual based solely on the provided solver metrics, issues, and repair actions. Do not invent room numbers, faculty names, or scores not present in the input.',
      input: `Analyze this constraint optimization solver execution for section ${sectionName} (${studentCount} students) and produce structured advisory guidance:\n${JSON.stringify(payload)}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: ADVISORY_SCHEMA,
      },
    });

    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Gemini advisory request exceeded 30s timeout.')), 30000),
    );

    const interaction = await Promise.race([interactionPromise, timeoutPromise]);

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      return {
        available: false,
        model,
        advisory: null,
        error: 'Gemini returned an empty response payload.',
      };
    }

    const parsed = JSON.parse(rawText) as SolverAiAdvisory;
    return {
      available: true,
      model,
      advisory: {
        executiveSummary: String(parsed.executiveSummary || ''),
        bottleneckAnalysis: String(parsed.bottleneckAnalysis || ''),
        capacityNotes: String(parsed.capacityNotes || ''),
        priorityRecommendations: Array.isArray(parsed.priorityRecommendations)
          ? parsed.priorityRecommendations.map((r) => String(r)).slice(0, 5)
          : [],
      },
    };
  } catch (err) {
    const errMessage = err instanceof Error ? err.message : 'Gemini API request failed.';
    console.error('Gemini solver advisory error:', errMessage);
    return {
      available: false,
      model,
      advisory: null,
      error: errMessage,
    };
  }
}
