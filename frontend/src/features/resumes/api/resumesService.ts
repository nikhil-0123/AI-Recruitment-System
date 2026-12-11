import { apiClient } from "@/shared/services/apiClient";

export interface Candidate {
  id: string;
  full_name: string;
  email: string | null;
  created_at: string;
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
}

export interface CandidateInput {
  full_name: string;
  email?: string;
}

interface CandidateCreateResponse {
  candidate_id: string;
  status: string;
}

interface ResumeUploadResponse {
  resume_id: string;
  status: string;
}

export async function listCandidates(): Promise<Candidate[]> {
  const response = await apiClient.get<Candidate[]>("candidates", {
    params: { page_size: 100 },
  });
  return response.data;
}

export async function createCandidate(payload: CandidateInput): Promise<CandidateCreateResponse> {
  const response = await apiClient.post<CandidateCreateResponse>("candidates", payload);
  return response.data;
}

export async function listResumes(): Promise<Resume[]> {
  const response = await apiClient.get<Resume[]>("resumes", {
    params: { page_size: 100 },
  });
  return response.data;
}

export async function uploadResume(candidateId: string, file: File): Promise<ResumeUploadResponse> {
  const formData = new FormData();
  formData.append("candidate_id", candidateId);
  formData.append("file", file);

  const response = await apiClient.post<ResumeUploadResponse>("resumes/upload", formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return response.data;
}