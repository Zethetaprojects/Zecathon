import api from './client';
import { User, UserRole } from '../types';

export interface CreateUserPayload {
  username: string;
  email: string;
  role: UserRole;
}

/** A user as an admin just created or reset it: temp_password is shown once. */
export type UserWithTempPassword = User & { temp_password?: string | null };

export interface ResetPasswordPayload {
  password: string;
}

export interface PlatformStats {
  users: number;
  users_by_role: Record<string, number>;
  hackathons: number;
  teams: number;
  participants: number;
  submissions: number;
  evaluations: number;
}

export interface SignupStats {
  as_of: string;
  today: number;
  yesterday: number;
  last_7_days: number;
  last_30_days: number;
  total: number;
  today_via_zetheta: number;
  daily: { date: string; count: number }[];
  today_users: { id: number; name: string; username: string; role: string; created_at: string; via_zetheta: boolean }[];
}

export interface RolePermissions {
  superadmin: Record<string, boolean>;
  admin: Record<string, boolean>;
  organizer: Record<string, boolean>;
  judge: Record<string, boolean>;
  participant: Record<string, boolean>;
  employer: Record<string, boolean>;
}

export interface GlobalSettings {
  registration_open: boolean;
  role_permissions: RolePermissions;
}

export interface GlobalSettingsUpdate {
  registration_open?: boolean;
  role_permissions?: RolePermissions;
}

export interface DuplicateUser {
  id: number;
  username: string;
  email: string;
  display_name: string | null;
  role: UserRole;
  zetheta_linked: boolean;
  has_password: boolean;
  created_at: string;
  teams: number;
  game_results: number;
}

export interface DuplicateGroup {
  reason: string;
  users: DuplicateUser[];
}

export interface MergeResult {
  kept: number;
  removed: number;
  moved: Record<string, number>;
}

export const adminApi = {
  listUsers: () => api.get<User[]>('/auth/admin/users'),
  updateRole: (id: number, role: UserRole) => api.put<User>(`/auth/users/${id}/role`, { role }),
  createUser: (payload: CreateUserPayload) => api.post<UserWithTempPassword>('/auth/admin/users', payload),
  /** Makes a new temporary password; the person must change it when they next log in. */
  resetPassword: (id: number) => api.put<UserWithTempPassword>(`/auth/admin/users/${id}/password`, {}),
  duplicates: () => api.get<DuplicateGroup[]>('/auth/admin/users/duplicates'),
  /** Moves everything from removeId to keepId, then deactivates removeId. */
  mergeUsers: (keepId: number, removeId: number) =>
    api.post<MergeResult>('/auth/admin/users/merge', { keep_id: keepId, remove_id: removeId }),
  stats: () => api.get<PlatformStats>('/auth/admin/stats'),
  signups: () => api.get<SignupStats>('/auth/admin/signups'),
  getSettings: () => api.get<GlobalSettings>('/auth/admin/settings'),
  updateSettings: (payload: GlobalSettingsUpdate) => api.put<GlobalSettings>('/auth/admin/settings', payload),
};
