import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import toast from "react-hot-toast";

import { SettingsPage } from "@/features/settings/pages/SettingsPage";
import * as arasApi from "@/shared/api/arasApi";
import { useAuth } from "@/features/auth";

vi.mock("@/shared/api/arasApi", () => ({
  updateCurrentUser: vi.fn(),
}));

vi.mock("@/features/auth", () => ({
  useAuth: vi.fn(),
}));

vi.mock("react-hot-toast", () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

const mockedUseAuth = vi.mocked(useAuth);
const mockedUpdateCurrentUser = vi.mocked(arasApi.updateCurrentUser);

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <SettingsPage />
    </QueryClientProvider>
  );
}

describe("SettingsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedUseAuth.mockReturnValue({
      user: {
        id: "user-1",
        name: "Taylor Reed",
        email: "taylor@example.com",
        role: "recruiter",
        is_active: true,
      },
      isAuthenticated: true,
      isLoading: false,
      login: vi.fn(),
      register: vi.fn(),
      logout: vi.fn(),
    });
  });

  it("displays current user info and role badge", () => {
    renderPage();

    expect(screen.getByText("Taylor Reed")).toBeInTheDocument();
    expect(screen.getByText(/taylor@example\.com/)).toBeInTheDocument();
    expect(screen.getByText("recruiter")).toBeInTheDocument();
    expect(screen.getByLabelText("Full Name")).toHaveValue("Taylor Reed");
    expect(screen.getByLabelText("Email Address")).toHaveValue("taylor@example.com");
  });

  it("updates name and email via updateCurrentUser and shows success toast", async () => {
    const user = userEvent.setup();
    mockedUpdateCurrentUser.mockResolvedValue({
      id: "user-1",
      name: "Taylor Updated",
      email: "taylor.updated@example.com",
      role: "recruiter",
      is_active: true,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-02-01T00:00:00Z",
    });

    renderPage();

    const nameInput = screen.getByLabelText("Full Name");
    const emailInput = screen.getByLabelText("Email Address");

    await user.clear(nameInput);
    await user.type(nameInput, "Taylor Updated");
    await user.clear(emailInput);
    await user.type(emailInput, "taylor.updated@example.com");
    await user.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => {
      expect(mockedUpdateCurrentUser).toHaveBeenCalledWith({
        name: "Taylor Updated",
        email: "taylor.updated@example.com",
      });
      expect(toast.success).toHaveBeenCalledWith("Profile updated successfully.");
      expect(screen.getByText("Taylor Updated")).toBeInTheDocument();
    });
  });

  it("shows validation error for invalid email without calling API", async () => {
    const user = userEvent.setup();
    renderPage();

    const emailInput = screen.getByLabelText("Email Address");
    await user.clear(emailInput);
    await user.type(emailInput, "not-an-email");
    await user.click(screen.getByRole("button", { name: /save changes/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Please enter a valid email address."
    );
    expect(mockedUpdateCurrentUser).not.toHaveBeenCalled();
  });

  it("shows error toast when updateCurrentUser rejects", async () => {
    const user = userEvent.setup();
    mockedUpdateCurrentUser.mockRejectedValue(new Error("Email already in use"));

    renderPage();

    await user.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith("Email already in use");
      expect(screen.getByRole("alert")).toHaveTextContent("Email already in use");
    });
  });
});
