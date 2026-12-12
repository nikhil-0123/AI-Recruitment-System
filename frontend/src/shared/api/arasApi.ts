import { apiClient } from "@/shared/services/apiClient";
import type {
  AdminHealthResponse,
  AIGenerateResponse,
  AISummaryResponse,
  AsyncJobResponse,
  AuditLogListResponse,
  BulkResumeUploadResponse,
  Candidate,
  CandidateCreateRequest,
  CandidateCreateResponse,
  CandidateDetail,
  DashboardAnalyticsResponse,
  FunnelAnalyticsResponse,
  InterviewQuestionResponse,
  Job,
  JobAnalysisResponse,
  JobCreateRequest,
  JobCreateResponse,
  JobDeleteResponse,
  JobUpdateRequest,
  ListAuditLogsParams,
  ListCandidatesParams,
  ListJobsParams,
  ListReportsParams,
  ListResumesParams,
  RankingEntry,
  RankingGenerateResponse,
  ReportCreateResponse,
  ReportFormat,
  ReportResponse,
  Resume,
  ResumeCreateResponse,
  ResumeDeleteResponse,
  ScoreBreakdown,
  SearchCandidatesParams,
  SkillGapResponse,
  SkillsAnalyticsResponse,
  UserProfile,
  UserUpdateRequest,
} from "@/shared/types";

// Jobs
export async function listJobs(params?: ListJobsParams): Promise<Job[]> {
  const response = await apiClient.get<Job[]>("jobs", { params });
  return response.data;
}

export async function getJob(jobId: string): Promise<Job> {
  const response = await apiClient.get<Job>(`jobs/${jobId}`);
  return response.data;
}

export async function createJob(payload: JobCreateRequest): Promise<JobCreateResponse> {
  const response = await apiClient.post<JobCreateResponse>("jobs", payload);
  return response.data;
}

export async function updateJob(jobId: string, payload: JobUpdateRequest): Promise<Job> {
  const response = await apiClient.put<Job>(`jobs/${jobId}`, payload);
  return response.data;
}

export async function deleteJob(jobId: string): Promise<JobDeleteResponse> {
  const response = await apiClient.delete<JobDeleteResponse>(`jobs/${jobId}`);
  return response.data;
}

export async function analyzeJob(jobId: string): Promise<JobAnalysisResponse> {
  const response = await apiClient.post<JobAnalysisResponse>(`jobs/${jobId}/analyze`);
  return response.data;
}

// Async Jobs
export async function getJobStatus(jobId: string): Promise<AsyncJobResponse> {
  const response = await apiClient.get<AsyncJobResponse>(`jobs/status/${jobId}`);
  return response.data;
}

// Candidates
export async function listCandidates(params?: ListCandidatesParams): Promise<Candidate[]> {
  const response = await apiClient.get<Candidate[]>("candidates", { params });
  return response.data;
}

export async function searchCandidates(params?: SearchCandidatesParams): Promise<Candidate[]> {
  const response = await apiClient.get<Candidate[]>("candidates/search", { params });
  return response.data;
}

export async function getCandidateDetail(candidateId: string): Promise<CandidateDetail> {
  const response = await apiClient.get<CandidateDetail>(`candidates/${candidateId}`);
  return response.data;
}

export async function createCandidate(
  payload: CandidateCreateRequest
): Promise<CandidateCreateResponse> {
  const response = await apiClient.post<CandidateCreateResponse>("candidates", payload);
  return response.data;
}

// Resumes
export async function listResumes(params?: ListResumesParams): Promise<Resume[]> {
  const response = await apiClient.get<Resume[]>("resumes", { params });
  return response.data;
}

export async function uploadResume(
  candidateId: string,
  file: File
): Promise<ResumeCreateResponse> {
  const formData = new FormData();
  formData.append("candidate_id", candidateId);
  formData.append("file", file);

  const response = await apiClient.post<ResumeCreateResponse>("resumes/upload", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return response.data;
}

export async function uploadBulkResumes(
  files: File[],
  candidateId?: string
): Promise<BulkResumeUploadResponse> {
  const formData = new FormData();
  if (candidateId) {
    formData.append("candidate_id", candidateId);
  }
  for (const file of files) {
    formData.append("files", file);
  }

  const response = await apiClient.post<BulkResumeUploadResponse>(
    "resumes/upload-bulk",
    formData,
    {
      headers: { "Content-Type": "multipart/form-data" },
    }
  );
  return response.data;
}

export async function deleteResume(resumeId: string): Promise<ResumeDeleteResponse> {
  const response = await apiClient.delete<ResumeDeleteResponse>(`resumes/${resumeId}`);
  return response.data;
}

// Rankings
export async function generateRanking(jobId: string): Promise<RankingGenerateResponse> {
  const response = await apiClient.post<RankingGenerateResponse>(`rankings/generate/${jobId}`);
  return response.data;
}

export async function getRankings(jobId: string): Promise<RankingEntry[]> {
  const response = await apiClient.get<RankingEntry[]>(`rankings/${jobId}`);
  return response.data;
}

export async function getScoreBreakdown(
  jobId: string,
  candidateId: string
): Promise<ScoreBreakdown> {
  const response = await apiClient.get<ScoreBreakdown>(`rankings/${jobId}/${candidateId}`);
  return response.data;
}

// AI
export async function generateAiInsights(
  candidateId: string,
  jobId: string
): Promise<AIGenerateResponse> {
  const response = await apiClient.post<AIGenerateResponse>("ai/generate", {
    candidate_id: candidateId,
    job_id: jobId,
  });
  return response.data;
}

export async function getAiJobStatus(jobId: string): Promise<AsyncJobResponse> {
  const response = await apiClient.get<AsyncJobResponse>(`ai/jobs/${jobId}`);
  return response.data;
}

export async function getAiSummary(
  candidateId: string,
  jobId: string
): Promise<AISummaryResponse> {
  const response = await apiClient.get<AISummaryResponse>(`ai/summary/${candidateId}/${jobId}`);
  return response.data;
}

export async function getSkillGap(
  candidateId: string,
  jobId: string
): Promise<SkillGapResponse> {
  const response = await apiClient.get<SkillGapResponse>(`ai/skill-gap/${candidateId}/${jobId}`);
  return response.data;
}

export async function getInterviewQuestions(
  candidateId: string,
  jobId: string
): Promise<InterviewQuestionResponse> {
  const response = await apiClient.get<InterviewQuestionResponse>(
    `ai/interview/${candidateId}/${jobId}`
  );
  return response.data;
}

// Analytics
export async function getAnalyticsDashboard(): Promise<DashboardAnalyticsResponse> {
  const response = await apiClient.get<DashboardAnalyticsResponse>("analytics/dashboard");
  return response.data;
}

export async function getAnalyticsFunnel(): Promise<FunnelAnalyticsResponse> {
  const response = await apiClient.get<FunnelAnalyticsResponse>("analytics/funnel");
  return response.data;
}

export async function getAnalyticsSkills(): Promise<SkillsAnalyticsResponse> {
  const response = await apiClient.get<SkillsAnalyticsResponse>("analytics/skills");
  return response.data;
}

// Reports
export async function listReports(params?: ListReportsParams): Promise<ReportResponse[]> {
  const response = await apiClient.get<ReportResponse[]>("reports", { params });
  return response.data;
}

export async function generateReport(
  jobId: string,
  format: ReportFormat
): Promise<ReportCreateResponse> {
  const response = await apiClient.post<ReportCreateResponse>(`reports/${format}/${jobId}`);
  return response.data;
}

export async function downloadReportBlob(reportId: string): Promise<Blob> {
  const response = await apiClient.get<Blob>(`reports/download/${reportId}`, {
    responseType: "blob",
  });
  return response.data;
}

// Admin
export async function listAuditLogs(
  params?: ListAuditLogsParams
): Promise<AuditLogListResponse> {
  const response = await apiClient.get<AuditLogListResponse>("admin/audit-logs", { params });
  return response.data;
}

export async function getAdminHealth(): Promise<AdminHealthResponse> {
  const response = await apiClient.get<AdminHealthResponse>("admin/health");
  return response.data;
}

// Users
export async function updateCurrentUser(payload: UserUpdateRequest): Promise<UserProfile> {
  const response = await apiClient.put<UserProfile>("users/me", payload);
  return response.data;
}
