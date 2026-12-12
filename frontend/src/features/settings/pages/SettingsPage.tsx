import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, Save, UserCheck } from "lucide-react";
import toast from "react-hot-toast";

import { useAuth } from "@/features/auth";
import { updateCurrentUser } from "@/shared/api/arasApi";
import { ApiError, type UserProfile, type UserRole, type UserUpdateRequest } from "@/shared/types";
import { Badge, type BadgeProps } from "@/shared/components/ui/Badge";
import { Button } from "@/shared/components/ui/Button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/Card";
import { Input } from "@/shared/components/ui/Input";
import { Label } from "@/shared/components/ui/Label";

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return error instanceof Error ? error.message : "Failed to update profile.";
}

function roleBadgeVariant(role?: UserRole): BadgeProps["variant"] {
  switch (role) {
    case "admin":
      return "default";
    case "recruiter":
      return "success";
    case "hiring_manager":
      return "secondary";
    default:
      return "outline";
  }
}

interface ProfileFormProps {
  initialName: string;
  initialEmail: string;
  onUpdated: (profile: UserProfile) => void;
}

function ProfileForm({ initialName, initialEmail, onUpdated }: ProfileFormProps) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(initialName);
  const [email, setEmail] = useState(initialEmail);
  const [formError, setFormError] = useState("");

  const updateMutation = useMutation({
    mutationFn: (payload: UserUpdateRequest) => updateCurrentUser(payload),
    onSuccess: (updatedProfile) => {
      onUpdated(updatedProfile);
      queryClient.setQueryData(["currentUser"], updatedProfile);
      void queryClient.invalidateQueries({ queryKey: ["currentUser"] });
      toast.success("Profile updated successfully.");
    },
    onError: (error) => {
      const msg = errorMessage(error);
      setFormError(msg);
      toast.error(msg);
    },
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError("");

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();

    if (!trimmedName) {
      setFormError("Name is required.");
      return;
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFormError("Please enter a valid email address.");
      return;
    }

    updateMutation.mutate({
      name: trimmedName,
      email: trimmedEmail,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      {formError && (
        <div
          className="border-l-4 border-rose-600 bg-rose-50 px-4 py-3 text-sm text-rose-900"
          role="alert"
        >
          {formError}
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="settings-name">Full Name</Label>
        <Input
          id="settings-name"
          type="text"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Your full name"
          required
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="settings-email">Email Address</Label>
        <Input
          id="settings-email"
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@example.com"
          required
        />
      </div>

      <div className="flex justify-end border-t border-[hsl(var(--border))] pt-4">
        <Button type="submit" disabled={updateMutation.isPending} className="gap-2">
          {updateMutation.isPending ? (
            <LoaderCircle size={16} className="animate-spin" aria-hidden="true" />
          ) : (
            <Save size={16} aria-hidden="true" />
          )}
          {updateMutation.isPending ? "Saving..." : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}

export function SettingsPage() {
  const { user } = useAuth();
  const [profileOverride, setProfileOverride] = useState<UserProfile | null>(null);

  const displayedUser = profileOverride ?? user;

  return (
    <section className="mx-auto w-full max-w-4xl space-y-6 animate-in fade-in-50">
      <header className="border-b border-[hsl(var(--border))] pb-6">
        <p className="text-sm font-semibold uppercase tracking-wide text-emerald-700">
          Account preferences
        </p>
        <h1 className="mt-1 text-3xl font-semibold">Settings</h1>
        <p className="mt-2 text-sm text-[hsl(var(--muted-foreground))]">
          Manage your profile information and view your workspace role.
        </p>
      </header>

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <UserCheck size={18} className="text-emerald-700" aria-hidden="true" />
              <CardTitle className="text-lg">Current Profile</CardTitle>
            </div>
            {displayedUser?.role && (
              <Badge variant={roleBadgeVariant(displayedUser.role)}>
                {displayedUser.role}
              </Badge>
            )}
          </div>
          <CardDescription>
            Signed in as{" "}
            <span className="font-medium text-[hsl(var(--foreground))]">
              {displayedUser?.name ?? "Unknown user"}
            </span>{" "}
            ({displayedUser?.email ?? "No email"})
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ProfileForm
            key={displayedUser?.id ?? "anonymous"}
            initialName={displayedUser?.name ?? ""}
            initialEmail={displayedUser?.email ?? ""}
            onUpdated={setProfileOverride}
          />
        </CardContent>
      </Card>
    </section>
  );
}
