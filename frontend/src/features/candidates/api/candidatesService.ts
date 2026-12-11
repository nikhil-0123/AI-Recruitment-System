import { apiClient } from "@/shared/services/apiClient";

export interface Candidate {
  id: string;
  full_name: string;
  email: string | null;
  experience_years: number | null;
  education: string | null;
  created_at: string;
}

export interface CandidateJob {
  id: string;
  title: string;
  status: string;
}

export interface RankingEntry {
  rank: number | null;
  candidate_id: string;
  final_score: number;
  recommendation: string | null;
}

export interface ScoreBreakdown {
  candidate_id: string;
  job_id: string;
  skill_score: number;
  experience_score: number;
  education_score: number;
  semantic_score: number;
  ai_score: number;
  final_score: number;
  rank_position: number;
  recommendation: string | null;
}

export interface RankingGenerationResponse {
  success: boolean;
  message: string;
  data: {
    job_id: string;
    status: string;
  };
}

export interface AsyncJobStatus {
  job_id: string;
  job_type: string;
  status: string;
  error_message: string | null;
  created_at: string | null;
  completed_at: string | null;
}

export interface AiGenerationResponse {
  job_id: string;
  status: string;
  status_url: string;
}

export interface AiSummary {
  strengths: string[];
  weaknesses: string[];
  recommendation: string;
  summary_text: string;
  is_fallback: boolean;
}

export interface SkillGap {
  matching_skills: string[];
  missing_skills: string[];
  match_percentage: number;
}

export interface InterviewQuestion {
  question: string;
  category: string;
  difficulty: string;
  expected_skill: string;
}

export interface InterviewQuestions {
  questions: InterviewQuestion[];
  is_fallback: boolean;
}

export async function listCandidates(): Promise<Candidate[]> {
  const response = await apiClient.get<Candidate[]>("candidates", { params: { page_size: 100 } });
  return response.data;
}

export async function listJobs(): Promise<CandidateJob[]> {
  const response = await apiClient.get<CandidateJob[]>("jobs", { params: { page_size: 100 } });
  return response.data;
}

export async function getRankings(jobId: string): Promise<RankingEntry[]> {
  const response = await apiClient.get<RankingEntry[]>(`rankings/${jobId}`);
  return response.data;
}

export async function generateRanking(jobId: string): Promise<RankingGenerationResponse> {
  const response = await apiClient.post<RankingGenerationResponse>(`rankings/generate/${jobId}`);
  return response.data;
}

export async function getRankingStatus(asyncJobId: string): Promise<AsyncJobStatus> {
  const response = await apiClient.get<AsyncJobStatus>(`jobs/status/${asyncJobId}`);
  return response.data;
}

export async function getScoreBreakdown(jobId: string, candidateId: string): Promise<ScoreBreakdown> {
  const response = await apiClient.get<ScoreBreakdown>(`rankings/${jobId}/${candidateId}`);
  return response.data;
}

export async function generateAiInsights(candidateId: string, jobId: string): Promise<AiGenerationResponse> {
  const response = await apiClient.post<AiGenerationResponse>("ai/generate", {
    candidate_id: candidateId,
    job_id: jobId,
  });
  return response.data;
}

export async function getAiJobStatus(asyncJobId: string): Promise<AsyncJobStatus> {
  const response = await apiClient.get<AsyncJobStatus>(`ai/jobs/${asyncJobId}`);
  return response.data;
}

export async function getAiSummary(candidateId: string, jobId: string): Promise<AiSummary> {
  const response = await apiClient.get<AiSummary>(`ai/summary/${candidateId}/${jobId}`);
  return response.data;
}

export async function getSkillGap(candidateId: string, jobId: string): Promise<SkillGap> {
  const response = await apiClient.get<SkillGap>(`ai/skill-gap/${candidateId}/${jobId}`);
  return response.data;
}

export async function getInterviewQuestions(candidateId: string, jobId: string): Promise<InterviewQuestions> {
  const response = await apiClient.get<InterviewQuestions>(`ai/interview/${candidateId}/${jobId}`);
  return response.data;
}