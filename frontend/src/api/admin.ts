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
  submissions: number;
  evaluations: number;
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

export const adminApi = {
  listUsers: () => api.get<User[]>('/auth/admin/users'),
  updateRole: (id: number, role: UserRole) => api.put<User>(`/auth/users/${id}/role`, { role }),
  createUser: (payload: CreateUserPayload) => api.post<UserWithTempPassword>('/auth/admin/users', payload),
  /** Makes a new temporary password; the person must change it when they next log in. */
  resetPassword: (id: number) => api.put<UserWithTempPassword>(`/auth/admin/users/${id}/password`, {}),
  stats: () => api.get<PlatformStats>('/auth/admin/stats'),
  getSettings: () => api.get<GlobalSettings>('/auth/admin/settings'),
  updateSettings: (payload: GlobalSettingsUpdate) => api.put<GlobalSettings>('/auth/admin/settings', payload),
};
