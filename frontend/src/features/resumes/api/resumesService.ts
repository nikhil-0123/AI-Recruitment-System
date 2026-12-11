import {
  createCandidate as apiCreateCandidate,
  deleteResume as apiDeleteResume,
  getJobStatus as apiGetJobStatus,
  listCandidates as apiListCandidates,
  listResumes as apiListResumes,
  uploadBulkResumes as apiUploadBulkResumes,
  uploadResume as apiUploadResume,
} from "@/shared/api/arasApi";
import type {
  AsyncJobResponse,
  BulkResumeUploadResponse,
  BulkUploadSkippedItem,
  Candidate,
  CandidateCreateRequest,
  CandidateCreateResponse,
  ListCandidatesParams,
  ListResumesParams,
  Resume,
  ResumeCreateResponse,
  ResumeDeleteResponse,
} from "@/shared/types";

export type {
  AsyncJobResponse,
  BulkResumeUploadResponse,
  BulkUploadSkippedItem,
  Candidate,
  CandidateCreateRequest,
  CandidateCreateResponse,
  ListCandidatesParams,
  ListResumesParams,
  Resume,
  ResumeCreateResponse,
  ResumeDeleteResponse,
};

export type CandidateInput = CandidateCreateRequest;

export function listCandidates(): Promise<Candidate[]>;
export function listCandidates(params: ListCandidatesParams): Promise<Candidate[]>;
export async function listCandidates(
  params?: ListCandidatesParams
): Promise<Candidate[]> {
  const hasFilterParams =
    params !== undefined && ("page" in params || "page_size" in params);
  return apiListCandidates(hasFilterParams ? params : { page_size: 100 });
}

export async function createCandidate(
  payload: CandidateCreateRequest
): Promise<CandidateCreateResponse> {
  return apiCreateCandidate(payload);
}

export function listResumes(): Promise<Resume[]>;
export function listResumes(params: ListResumesParams): Promise<Resume[]>;
export async function listResumes(params?: ListResumesParams): Promise<Resume[]> {
  const hasFilterParams =
    params !== undefined &&
    ("candidate_id" in params || "page" in params || "page_size" in params);
  return apiListResumes(hasFilterParams ? params : { page_size: 100 });
}

export async function uploadResume(
  candidateId: string,
  file: File
): Promise<ResumeCreateResponse> {
  return apiUploadResume(candidateId, file);
}

export async function uploadBulkResumes(
  files: File[],
  candidateId?: string
): Promise<BulkResumeUploadResponse> {
  return apiUploadBulkResumes(files, candidateId);
}

export async function deleteResume(resumeId: string): Promise<ResumeDeleteResponse> {
  return apiDeleteResume(resumeId);
}

export async function getJobStatus(jobId: string): Promise<AsyncJobResponse> {
  return apiGetJobStatus(jobId);
}
