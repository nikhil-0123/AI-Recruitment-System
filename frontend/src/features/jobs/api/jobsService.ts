import {
  analyzeJob as apiAnalyzeJob,
  createJob as apiCreateJob,
  deleteJob as apiDeleteJob,
  getJob as apiGetJob,
  listJobs as apiListJobs,
  updateJob as apiUpdateJob,
} from "@/shared/api/arasApi";
import type {
  Job,
  JobAnalysisResponse,
  JobCreateRequest,
  JobCreateResponse,
  JobDeleteResponse,
  JobUpdateRequest,
  ListJobsParams,
} from "@/shared/types";

export type {
  Job,
  JobAnalysisResponse,
  JobCreateRequest,
  JobCreateResponse,
  JobDeleteResponse,
  JobUpdateRequest,
  ListJobsParams,
};

export type JobInput = JobUpdateRequest;
export type JobAnalysisResult = JobAnalysisResponse;

export function listJobs(): Promise<Job[]>;
export function listJobs(params: ListJobsParams): Promise<Job[]>;
export async function listJobs(params?: ListJobsParams): Promise<Job[]> {
  const hasFilterParams =
    params !== undefined &&
    ("status" in params || "page" in params || "page_size" in params);
  return apiListJobs(hasFilterParams ? params : { page_size: 100 });
}

export async function getJob(jobId: string): Promise<Job> {
  return apiGetJob(jobId);
}

export async function createJob(payload: JobCreateRequest): Promise<JobCreateResponse> {
  return apiCreateJob(payload);
}

export async function updateJob(id: string, payload: JobUpdateRequest): Promise<Job> {
  return apiUpdateJob(id, payload);
}

export async function deleteJob(id: string): Promise<JobDeleteResponse> {
  return apiDeleteJob(id);
}

export async function analyzeJob(id: string): Promise<JobAnalysisResponse> {
  return apiAnalyzeJob(id);
}
