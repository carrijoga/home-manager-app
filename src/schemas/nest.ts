import { z } from 'zod';

import { InviteStatusSchema, NestRoleSchema } from './enums';
import { DateTimeSchema, UuidSchema } from './shared';

// ── Responses ─────────────────────────────────────────────────────────────────

export const NestInviteSchema = z.object({
  nestInviteId: UuidSchema,
  nestId: UuidSchema,
  email: z.string().email(),
  role: NestRoleSchema,
  /** Effective status: a Pending invite past `expiresAtUtc` is reported as Expired; Cancelled = revoked. */
  status: InviteStatusSchema,
  createdAtUtc: DateTimeSchema,
  /** End of validity (7 days after the invite was issued or last resent). */
  expiresAtUtc: DateTimeSchema,
});
export type NestInvite = z.infer<typeof NestInviteSchema>;

export const NestInviteListSchema = z.array(NestInviteSchema);

export const NestMemberPresenceSchema = z.object({
  userId: UuidSchema,
  name: z.string(),
  photoUrl: z.string().nullable().optional(),
  isOnline: z.boolean(),
});
export type NestMemberPresence = z.infer<typeof NestMemberPresenceSchema>;

export const NestMemberSchema = z.object({
  userId: UuidSchema,
  name: z.string(),
  nestId: UuidSchema,
  role: NestRoleSchema,
  photoUrl: z.string().nullable().optional(),
  avatarSlug: z.string().nullable().optional(),
  isOnline: z.boolean().optional(),
});
export type NestMember = z.infer<typeof NestMemberSchema>;

// ── Requests ─────────────────────────────────────────────────────────────────

/** Body of `POST /api/nests/invites/accept`: the raw token from the e-mail link. */
export const AcceptNestInviteRequestSchema = z.object({
  token: z.string().min(1),
});
export type AcceptNestInviteRequest = z.infer<typeof AcceptNestInviteRequestSchema>;

export const CreateNestRequestSchema = z.object({
  name: z.string().min(1, 'Nome do ninho é obrigatório'),
  description: z.string().optional().default(''),
  icon: z.string().nullable().optional(),
});
export type CreateNestRequest = z.infer<typeof CreateNestRequestSchema>;

export const UpdateNestMembersSchema = z.object({
  userId: UuidSchema,
  role: NestRoleSchema,
  removeFromNest: z.boolean().optional(),
});
export type UpdateNestMembers = z.infer<typeof UpdateNestMembersSchema>;

export const UpdateNestRequestSchema = z.object({
  userId: UuidSchema.optional(),
  nestId: UuidSchema,
  name: z.string().min(1, 'Nome do ninho é obrigatório').optional(),
  description: z.string().optional(),
  icon: z.string().nullable().optional(),
  isDefault: z.boolean().optional(),
  members: z.array(UpdateNestMembersSchema).optional(),
});
export type UpdateNestRequest = z.infer<typeof UpdateNestRequestSchema>;

// ── NestConfiguration ─────────────────────────────────────────────────────────

export const NestConfigurationResponseSchema = z.object({
  nestConfigurationId: UuidSchema,
  nestId: UuidSchema,
  finishedShoppingListGenerateFinancial: z.boolean(),
  defaultShoppingExpenseCategoryId: UuidSchema.nullable(),
});
export type NestConfigurationResponse = z.infer<typeof NestConfigurationResponseSchema>;

export const UpdateNestConfigurationRequestSchema = z.object({
  finishedShoppingListGenerateFinancial: z.boolean(),
  defaultShoppingExpenseCategoryId: UuidSchema.nullable(),
});
export type UpdateNestConfigurationRequest = z.infer<
  typeof UpdateNestConfigurationRequestSchema
>;

