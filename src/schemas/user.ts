import { z } from 'zod';

import { NestRoleSchema, NotificationTypeSchema } from './enums';
import { DateTimeSchema, UuidSchema } from './shared';

export const UserConfigurationResponseSchema = z.object({
  userConfigurationId: UuidSchema,
  theme: z.number().int(),
  language: z.number().int().optional(),
  locale: z.union([z.string(), z.number()]).optional(),
  city: z.string().nullable().optional(),
  allowLocationByIp: z.boolean(),
  allowLocationByGps: z.boolean(),
  notifyInformative: z.boolean(),
  notifyWarning: z.boolean(),
  notifyError: z.boolean(),
  notifySuccess: z.boolean(),
  shareDataForAnalytics: z.boolean(),
  hasCompletedInitialOnboarding: z.boolean().optional(),
  completedOnboardingTours: z.array(z.string()).optional(),
  profileId: UuidSchema,
});
export type UserConfigurationResponse = z.infer<typeof UserConfigurationResponseSchema>;

export const UserNotificationResponseSchema = z.object({
  notificationId: UuidSchema,
  title: z.string(),
  message: z.string(),
  type: NotificationTypeSchema,
  isRead: z.boolean(),
  isEnabled: z.boolean(),
});
export type UserNotificationResponse = z.infer<typeof UserNotificationResponseSchema>;

export const ProfileResponseSchema = z.object({
  profileId: UuidSchema,
  userId: UuidSchema,
  configuration: UserConfigurationResponseSchema,
  notifications: z.array(UserNotificationResponseSchema),
});
export type ProfileResponse = z.infer<typeof ProfileResponseSchema>;

export const UserNestResponseSchema = z.object({
  userId: UuidSchema,
  nestId: UuidSchema,
  name: z.string(),
  icon: z.string().nullable().optional(),
  isDefault: z.boolean(),
  role: NestRoleSchema,
  joinedAt: DateTimeSchema,
});
export type UserNestResponse = z.infer<typeof UserNestResponseSchema>;

export const UserSummaryResponseSchema = z.object({
  userId: UuidSchema,
  firstName: z.string(),
  lastName: z.string(),
  username: z.string(),
  email: z.string().email(),
  callbyName: z.string(),
  profilePictureUrl: z.string().nullable().optional(),
  avatarSlug: z.string().nullable().optional(),
  /** Fase 4: e-mail comprovado (link de verificação, reset concluído ou Google verificado). */
  emailVerified: z.boolean(),
});
export type UserSummaryResponse = z.infer<typeof UserSummaryResponseSchema>;

export const UserProfileResponseSchema = z.object({
  userId: UuidSchema,
  firstName: z.string(),
  lastName: z.string(),
  fullName: z.string(),
  callbyName: z.string(),
  username: z.string(),
  email: z.string().email(),
  profilePictureUrl: z.string().nullable().optional(),
  avatarSlug: z.string().nullable().optional(),
  profile: ProfileResponseSchema.optional(),
  nests: z.array(UserNestResponseSchema).optional(),
  /** Fase 4: e-mail comprovado (link de verificação, reset concluído ou Google verificado). */
  emailVerified: z.boolean(),
});
export type UserProfileResponse = z.infer<typeof UserProfileResponseSchema>;

export const ChangeAvatarSlugRequestSchema = z.object({
  avatarSlug: z.string().min(1, 'Slug do avatar é obrigatório'),
});
export type ChangeAvatarSlugRequest = z.infer<typeof ChangeAvatarSlugRequestSchema>;

export const UpdateProfileRequestSchema = z.object({
  firstName: z.string().min(1, 'Nome é obrigatório'),
  lastName: z.string().min(1, 'Sobrenome é obrigatório'),
  callbyName: z.string().min(1, 'Apelido é obrigatório'),
});
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequestSchema>;

// Nest schemas moved to src/schemas/nest.ts
export type { CreateNestRequest, UpdateNestMembers, UpdateNestRequest } from './nest';
