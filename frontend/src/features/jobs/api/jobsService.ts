import { apiClient } from "@/shared/services/apiClient";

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

export interface JobInput {
  title: string;
  description: string;
  experience_required: number | null;
  education_required: string | null;
  status: string;
}

interface CreateJobInput extends JobInput {
  recruiter_id: string;
}

interface CreateJobResponse {
  job_id: string;
  status: string;
}

export async function listJobs(): Promise<Job[]> {
  const response = await apiClient.get<Job[]>("jobs");
  return response.data;
}

export async function createJob(payload: CreateJobInput): Promise<CreateJobResponse> {
  const response = await apiClient.post<CreateJobResponse>("jobs", payload);
  return response.data;
}

export async function updateJob(id: string, payload: JobInput): Promise<Job> {
  const response = await apiClient.put<Job>(`jobs/${id}`, payload);
  return response.data;
}

export async function deleteJob(id: string): Promise<void> {
  await apiClient.delete(`jobs/${id}`);
}

export interface JobAnalysisResult {
  job_id: string;
  skills: string[];
  skill_count: number;
}

export async function analyzeJob(id: string): Promise<JobAnalysisResult> {
  const response = await apiClient.post<JobAnalysisResult>(`jobs/${id}/analyze`);
  return response.data;
}