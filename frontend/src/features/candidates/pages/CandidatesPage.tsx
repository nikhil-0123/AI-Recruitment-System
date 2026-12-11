import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Briefcase,
  ExternalLink,
  GraduationCap,
  LoaderCircle,
  Mail,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Users,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
import { Link, useNavigate } from "react-router-dom";

import { useAuth } from "@/features/auth";
import { createCandidate, listCandidates, searchCandidates } from "@/shared/api/arasApi";
import { EmptyState } from "@/shared/components/feedback/EmptyState";
import { ErrorState } from "@/shared/components/feedback/ErrorState";
import { Badge } from "@/shared/components/ui/Badge";
import { Button } from "@/shared/components/ui/Button";
import { Input } from "@/shared/components/ui/Input";
import { Modal } from "@/shared/components/ui/Modal";
import { ApiError, type Candidate, type CandidateCreateRequest, type SearchCandidatesParams } from "@/shared/types";

interface CandidateFormValues {
  full_name: string;
  email: string;
  phone: string;
  linkedin_url: string;
  experience_years: string;
  education: string;
}

const EMPTY_FORM: CandidateFormValues = {
  full_name: "",
  email: "",
  phone: "",
  linkedin_url: "",
  experience_years: "",
  education: "",
};

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function isSafeExternalUrl(url: string | null): url is string {
  if (!url) return false;
  return /^https?:\/\//i.test(url.trim());
}

export function CandidatesPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const [searchTerm, setSearchTerm] = useState("");
  const [skillFilter, setSkillFilter] = useState("");
  const [minExperienceInput, setMinExperienceInput] = useState("");
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [form, setForm] = useState<CandidateFormValues>(EMPTY_FORM);
  const [formError, setFormError] = useState("");

  const canManageCandidates = user?.role === "admin" || user?.role === "recruiter";

  const searchParams = useMemo<SearchCandidatesParams | null>(() => {
    const q = searchTerm.trim();
    const skill = skillFilter.trim();
    const minExpText = minExperienceInput.trim();
    const parsedMinExp = minExpText ? Number(minExpText) : undefined;
    const validMinExp =
      parsedMinExp !== undefined && Number.isFinite(parsedMinExp) && parsedMinExp >= 0
        ? parsedMinExp
        : undefined;

    if (!q && !skill && validMinExp === undefined) {
      return null;
    }

    return {
      ...(q ? { q } : {}),
      ...(skill ? { skill } : {}),
      ...(validMinExp !== undefined ? { min_experience: validMinExp } : {}),
    };
  }, [searchTerm, skillFilter, minExperienceInput]);

  const hasActiveFilters = searchParams !== null;

  const candidatesQuery = useQuery({
    queryKey: ["candidates", searchParams],
    queryFn: () => (searchParams ? searchCandidates(searchParams) : listCandidates()),
  });

  const createCandidateMutation = useMutation({
    mutationFn: (payload: CandidateCreateRequest) => createCandidate(payload),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["candidates"] });
    },
  });

  const openAddModal = () => {
    setForm(EMPTY_FORM);
    setFormError("");
    setIsAddModalOpen(true);
  };

  const closeAddModal = () => {
    if (createCandidateMutation.isPending) return;
    setIsAddModalOpen(false);
    setFormError("");
  };

  const clearFilters = () => {
    setSearchTerm("");
    setSkillFilter("");
    setMinExperienceInput("");
  };

  const handleCreateCandidate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError("");

    const fullName = form.full_name.trim();
    if (!fullName) {
      setFormError("Full name is required.");
      return;
    }

    const expText = form.experience_years.trim();
    let experienceYears: number | undefined;
    if (expText) {
      const parsed = Number(expText);
      if (!Number.isFinite(parsed) || parsed < 0) {
        setFormError("Years of experience must be 0 or greater.");
        return;
      }
      experienceYears = parsed;
    }

    const payload: CandidateCreateRequest = {
      full_name: fullName,
      ...(form.email.trim() ? { email: form.email.trim() } : {}),
      ...(form.phone.trim() ? { phone: form.phone.trim() } : {}),
      ...(form.linkedin_url.trim() ? { linkedin_url: form.linkedin_url.trim() } : {}),
      ...(experienceYears !== undefined ? { experience_years: experienceYears } : {}),
      ...(form.education.trim() ? { education: form.education.trim() } : {}),
    };

    try {
      await createCandidateMutation.mutateAsync(payload);
      toast.success("Candidate added to directory.");
      setIsAddModalOpen(false);
      setForm(EMPTY_FORM);
    } catch (error) {
      const message = getErrorMessage(error);
      setFormError(message);
      toast.error(message);
    }
  };

  const candidates = candidatesQuery.data ?? [];

  return (
    <section className="mx-auto w-full max-w-7xl space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">
            Talent pool
          </p>
          <h1 className="mt-1 text-3xl font-semibold">Candidate Directory</h1>
          <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">
            Search, filter, and open candidate profiles, resumes, and evaluation history.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <Button
            type="button"
            variant="outline"
            onClick={() => void candidatesQuery.refetch()}
            className="gap-2"
          >
            <RefreshCw size={16} aria-hidden="true" />
            Refresh
          </Button>
          {canManageCandidates && (
            <Button type="button" onClick={openAddModal} className="gap-2">
              <Plus size={16} aria-hidden="true" />
              Add candidate
            </Button>
          )}
        </div>
      </header>

      <div className="grid gap-3 border-y border-[hsl(var(--border))] py-4 md:grid-cols-12 md:items-end">
        <label className="block space-y-1.5 text-sm font-medium md:col-span-5">
          <span>Search name or email</span>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[hsl(var(--muted-foreground))]"
              aria-hidden="true"
            />
            <Input
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder="Search by name or email..."
              className="pl-9"
              aria-label="Search name or email"
            />
          </div>
        </label>

        <label className="block space-y-1.5 text-sm font-medium md:col-span-3">
          <span>Skill filter</span>
          <Input
            value={skillFilter}
            onChange={(event) => setSkillFilter(event.target.value)}
            placeholder="e.g. Python, React"
            aria-label="Filter by skill"
          />
        </label>

        <label className="block space-y-1.5 text-sm font-medium md:col-span-2">
          <span>Min experience (yrs)</span>
          <Input
            type="number"
            min="0"
            step="0.5"
            value={minExperienceInput}
            onChange={(event) => setMinExperienceInput(event.target.value)}
            placeholder="0"
            aria-label="Minimum years of experience"
          />
        </label>

        <div className="flex items-center justify-end md:col-span-2">
          {hasActiveFilters ? (
            <Button
              type="button"
              variant="outline"
              onClick={clearFilters}
              className="w-full gap-1.5 md:w-auto"
            >
              <X size={15} aria-hidden="true" />
              Clear filters
            </Button>
          ) : (
            <span className="text-xs text-[hsl(var(--muted-foreground))]">
              Showing all candidates
            </span>
          )}
        </div>
      </div>

      {candidatesQuery.isPending ? (
        <div
          className="flex min-h-56 items-center justify-center gap-3 text-sm text-[hsl(var(--muted-foreground))]"
          role="status"
        >
          <LoaderCircle className="h-5 w-5 animate-spin" aria-hidden="true" />
          Loading candidates
        </div>
      ) : candidatesQuery.isError ? (
        <ErrorState
          title="Could not load candidates"
          description={getErrorMessage(candidatesQuery.error)}
          onRetry={() => void candidatesQuery.refetch()}
        />
      ) : candidates.length === 0 ? (
        <EmptyState
          className="min-h-64 border-0"
          title={hasActiveFilters ? "No matching candidates" : "No candidates yet"}
          description={
            hasActiveFilters
              ? "Try broadening your search query, skill filter, or minimum experience."
              : "Add a candidate profile or upload resumes to populate the directory."
          }
          icon={<Users className="h-6 w-6 text-emerald-700" aria-hidden="true" />}
        >
          {hasActiveFilters ? (
            <Button type="button" variant="outline" onClick={clearFilters}>
              Clear filters
            </Button>
          ) : (
            canManageCandidates && (
              <Button type="button" onClick={openAddModal} className="gap-2">
                <Plus size={16} aria-hidden="true" />
                Add candidate
              </Button>
            )
          )}
        </EmptyState>
      ) : (
        <div className="overflow-hidden border-y border-[hsl(var(--border))]">
          <div className="flex items-center justify-between py-3 text-sm text-[hsl(var(--muted-foreground))]">
            <span>
              {candidates.length} {candidates.length === 1 ? "candidate" : "candidates"}
              {hasActiveFilters ? " matching filters" : ""}
            </span>
            {candidatesQuery.isFetching && (
              <span className="inline-flex items-center gap-2">
                <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden="true" />
                Updating
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px] border-collapse text-left text-sm">
              <thead className="border-y border-[hsl(var(--border))] bg-[hsl(var(--muted))] text-xs uppercase text-[hsl(var(--muted-foreground))]">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Candidate
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Contact
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Experience
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Education
                  </th>
                  <th scope="col" className="px-4 py-3 font-semibold">
                    Added
                  </th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold">
                    Profile
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[hsl(var(--border))]">
                {candidates.map((candidate: Candidate) => (
                  <tr
                    key={candidate.id}
                    onClick={() => navigate(`/candidates/${candidate.id}`)}
                    className="cursor-pointer transition-colors hover:bg-[hsl(var(--muted))]/50"
                  >
                    <td className="px-4 py-4">
                      <Link
                        to={`/candidates/${candidate.id}`}
                        onClick={(event) => event.stopPropagation()}
                        className="font-semibold text-[hsl(var(--foreground))] hover:text-emerald-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {candidate.full_name}
                      </Link>
                      {isSafeExternalUrl(candidate.linkedin_url) && (
                        <div className="mt-1">
                          <a
                            href={candidate.linkedin_url}
                            target="_blank"
                            rel="noreferrer noopener"
                            onClick={(event) => event.stopPropagation()}
                            className="inline-flex items-center gap-1 text-xs text-emerald-700 hover:underline"
                          >
                            LinkedIn <ExternalLink size={11} aria-hidden="true" />
                          </a>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-4 text-[hsl(var(--muted-foreground))]">
                      <div className="space-y-1">
                        <span className="flex items-center gap-1.5">
                          <Mail size={13} aria-hidden="true" />
                          <span>{candidate.email ?? "No email"}</span>
                        </span>
                        {candidate.phone && (
                          <span className="flex items-center gap-1.5 text-xs">
                            <Phone size={12} aria-hidden="true" />
                            <span>{candidate.phone}</span>
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      {candidate.experience_years !== null ? (
                        <Badge variant="secondary" className="gap-1">
                          <Briefcase size={12} aria-hidden="true" />
                          {candidate.experience_years} {candidate.experience_years === 1 ? "yr" : "yrs"}
                        </Badge>
                      ) : (
                        <span className="text-[hsl(var(--muted-foreground))]">Not specified</span>
                      )}
                    </td>
                    <td className="px-4 py-4 text-[hsl(var(--muted-foreground))]">
                      {candidate.education ? (
                        <span className="inline-flex items-center gap-1.5">
                          <GraduationCap size={14} aria-hidden="true" />
                          <span>{candidate.education}</span>
                        </span>
                      ) : (
                        "Not specified"
                      )}
                    </td>
                    <td className="px-4 py-4 text-[hsl(var(--muted-foreground))]">
                      {formatDate(candidate.created_at)}
                    </td>
                    <td className="px-4 py-4 text-right">
                      <Link
                        to={`/candidates/${candidate.id}`}
                        onClick={(event) => event.stopPropagation()}
                        className="inline-flex items-center rounded-md border border-[hsl(var(--input))] px-3 py-1.5 text-xs font-medium hover:bg-[hsl(var(--secondary))]"
                      >
                        View details
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        isOpen={isAddModalOpen}
        onClose={closeAddModal}
        title="Add candidate"
        description="Create a candidate profile in the talent directory."
      >
        <form onSubmit={(event) => void handleCreateCandidate(event)} className="space-y-4">
          {formError && (
            <p
              className="border-l-4 border-rose-600 bg-rose-50 px-3 py-2 text-sm text-rose-900"
              role="alert"
            >
              {formError}
            </p>
          )}
          <label className="block space-y-1.5 text-sm font-medium">
            <span>
              Full name <span className="text-rose-700" aria-hidden="true">*</span>
            </span>
            <Input
              required
              maxLength={255}
              value={form.full_name}
              onChange={(event) => setForm({ ...form, full_name: event.target.value })}
              placeholder="Alice Smith"
              autoFocus
            />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5 text-sm font-medium">
              <span>Email</span>
              <Input
                type="email"
                maxLength={255}
                value={form.email}
                onChange={(event) => setForm({ ...form, email: event.target.value })}
                placeholder="alice@example.com"
              />
            </label>
            <label className="block space-y-1.5 text-sm font-medium">
              <span>Phone</span>
              <Input
                maxLength={50}
                value={form.phone}
                onChange={(event) => setForm({ ...form, phone: event.target.value })}
                placeholder="555-0100"
              />
            </label>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block space-y-1.5 text-sm font-medium">
              <span>Experience (years)</span>
              <Input
                type="number"
                min="0"
                step="0.5"
                value={form.experience_years}
                onChange={(event) => setForm({ ...form, experience_years: event.target.value })}
                placeholder="4"
              />
            </label>
            <label className="block space-y-1.5 text-sm font-medium">
              <span>Education</span>
              <Input
                maxLength={255}
                value={form.education}
                onChange={(event) => setForm({ ...form, education: event.target.value })}
                placeholder="B.S. Computer Science"
              />
            </label>
          </div>
          <label className="block space-y-1.5 text-sm font-medium">
            <span>LinkedIn URL</span>
            <Input
              type="url"
              maxLength={500}
              value={form.linkedin_url}
              onChange={(event) => setForm({ ...form, linkedin_url: event.target.value })}
              placeholder="https://linkedin.com/in/alice"
            />
          </label>
          <div className="flex justify-end gap-2 border-t border-[hsl(var(--border))] pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={closeAddModal}
              disabled={createCandidateMutation.isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={createCandidateMutation.isPending}
              className="min-w-32"
            >
              {createCandidateMutation.isPending && (
                <LoaderCircle className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              Create candidate
            </Button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
