import { listCandidates as listCandidatesApi } from "@/shared/api/arasApi";
import type { Candidate } from "@/shared/types";

export {
  createCandidate,
  getCandidateDetail,
  searchCandidates,
} from "@/shared/api/arasApi";

export type {
  Candidate,
  CandidateCreateRequest,
  CandidateCreateResponse,
  CandidateDetail,
  CandidateResumeSummary,
  CandidateScoreSummary,
  ListCandidatesParams,
  SearchCandidatesParams,
} from "@/shared/types";

export function listCandidates(): Promise<Candidate[]> {
  return listCandidatesApi({ page_size: 100 });
}
