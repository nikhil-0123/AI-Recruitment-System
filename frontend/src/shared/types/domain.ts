export type UserRole = "admin" | "recruiter" | "hiring_manager";

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface UserUpdateRequest {
  name?: string | null;
  email?: string | null;
}

export interface Job {
  id: string;
  recruiter_id: string;
  title: string;
  description: string;
  experience_required: number | null;
  education_required: string | null;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface JobCreateRequest {
  title: string;
  description: string;
  recruiter_id?: string | null;
  experience_required?: number | null;
  education_required?: string | null;
  status?: string | null;
}

export interface JobUpdateRequest {
  title?: string | null;
  description?: string | null;
  experience_required?: number | null;
  education_required?: string | null;
  status?: string | null;
}

export interface JobCreateResponse {
  job_id: string;
  status: string;
}

export interface JobDeleteResponse {
  job_id: string;
  status: string;
}

export interface JobAnalysisResponse {
  job_id: string;
  skills: string[];
  skill_count: number;
}

export interface ListJobsParams {
  status?: string;
  page?: number;
  page_size?: number;
}

export interface AsyncJobResponse {
  job_id: string;
  job_type: string;
  status: string;
  entity_type: string | null;
  entity_id: string | null;
  attempts: number;
  max_attempts: number;
  payload: Record<string, unknown> | null;
  result: Record<string, unknown> | null;
  error_message: string | null;
  created_at: string | null;
  started_at: string | null;
  completed_at: string | null;
}

export interface Candidate {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  linkedin_url: string | null;
  experience_years: number | null;
  education: string | null;
  created_at: string;
  updated_at: string;
}

export interface CandidateResumeSummary {
  id: string;
  file_name: string;
  file_url: string | null;
  file_type: string | null;
  file_size: number | null;
  parsing_status: string;
  uploaded_at: string;
}

export interface CandidateScoreSummary {
  id: string;
  job_id: string;
  job_title: string | null;
  skill_score: number | null;
  experience_score: number | null;
  education_score: number | null;
  semantic_score: number | null;
  ai_score: number | null;
  final_score: number | null;
  rank_position: number | null;
  matched_skills: string[] | null;
  missing_skills: string[] | null;
  recommendation: string | null;
  created_at: string | null;
}

export interface CandidateDetail extends Candidate {
  skills: string[];
  resumes: CandidateResumeSummary[];
  scores: CandidateScoreSummary[];
}

export interface CandidateCreateRequest {
  full_name: string;
  email?: string | null;
  phone?: string | null;
  linkedin_url?: string | null;
  experience_years?: number | null;
  education?: string | null;
}

export interface CandidateCreateResponse {
  candidate_id: string;
  status: string;
}

export interface ListCandidatesParams {
  page?: number;
  page_size?: number;
}

export interface SearchCandidatesParams {
  skill?: string;
  min_experience?: number;
  q?: string;
  page?: number;
  page_size?: number;
}

export interface Resume {
  id: string;
  candidate_id: string;
  file_name: string;
  file_url: string | null;
  file_type: string | null;
  file_size: number | null;
  parsing_status: string;
  uploaded_at: string;
  created_at: string;
  updated_at: string;
}

export interface ResumeCreateResponse {
  resume_id: string;
  status: string;
}

export interface BulkUploadSkippedItem {
  file_name: string;
  error: string;
}

export interface BulkResumeUploadResponse {
  parent_job_id: string;
  queued_count: number;
  skipped: BulkUploadSkippedItem[];
  resume_ids: string[];
}

export interface ResumeDeleteResponse {
  resume_id: string;
  status: string;
}

export interface ListResumesParams {
  candidate_id?: string;
  page?: number;
  page_size?: number;
}

export interface RankingGenerateResponse {
  success: boolean;
  message: string;
  data: {
    job_id: string;
    status: string;
    job_type?: string;
  };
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

export type AIRecommendation =
  | "Highly Recommended"
  | "Recommended"
  | "Consider"
  | "Rejected";

export interface AIGenerateRequest {
  candidate_id: string;
  job_id: string;
}

export interface AIGenerateResponse {
  job_id: string;
  status: string;
  status_url: string;
}

export interface AISummaryResponse {
  id: string;
  candidate_id: string;
  job_id: string;
  strengths: string[];
  weaknesses: string[];
  recommendation: AIRecommendation;
  summary_text: string;
  is_fallback: boolean;
  created_at: string;
  updated_at: string;
}

export interface SkillGapResponse {
  matching_skills: string[];
  missing_skills: string[];
  match_percentage: number;
}

export interface InterviewQuestion {
  question: string;
  category: string;
  difficulty: "Easy" | "Medium" | "Hard";
  expected_skill: string;
}

export interface InterviewQuestionResponse {
  questions: InterviewQuestion[];
  is_fallback: boolean;
}

export interface DashboardAnalyticsResponse {
  total_jobs: number;
  active_jobs: number;
  total_candidates: number;
  total_resumes: number;
  parsed_resumes: number;
  average_final_score: number;
  recommendation_distribution: Record<string, number>;
}

export interface FunnelAnalyticsResponse {
  uploaded_resumes: number;
  parsed_resumes: number;
  ranked_candidates: number;
  shortlisted_candidates: number;
}

export interface SkillCountItem {
  skill_name: string;
  count: number;
}

export interface SkillsAnalyticsResponse {
  top_candidate_skills: SkillCountItem[];
  top_job_skills: SkillCountItem[];
}

export type ReportFormat = "pdf" | "csv" | "xlsx";

export interface ReportCreateResponse {
  report_id: string;
  job_id: string;
  async_job_id: string;
  report_type: string;
  status: string;
}

export interface ReportResponse {
  id: string;
  recruiter_id: string;
  job_id: string | null;
  report_type: string;
  status: string;
  file_url: string | null;
  generated_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ListReportsParams {
  job_id?: string;
  limit?: number;
  offset?: number;
}

export type SubsystemStatus =
  | "healthy"
  | "degraded"
  | "unavailable"
  | "not_configured";

export interface AuditLogItem {
  id: string;
  user_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  timestamp: string;
}

export interface AuditLogListResponse {
  items: AuditLogItem[];
  total: number;
  page: number;
  page_size: number;
  pages: number;
  has_next: boolean;
  has_prev: boolean;
}

export interface ListAuditLogsParams {
  page?: number;
  page_size?: number;
  user_id?: string;
  action?: string;
  entity_type?: string;
}

export interface AdminHealthResponse {
  status: "healthy" | "degraded";
  database: SubsystemStatus;
  redis: SubsystemStatus;
  version: string;
  environment: string;
  timestamp: string;
}
