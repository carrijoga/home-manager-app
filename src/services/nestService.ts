import { InviteStatus } from '@/schemas/enums';
import type {
  CreateNestRequest,
  NestConfigurationResponse,
  NestInvite,
  NestMember,
  NestMemberPresence,
  UpdateNestConfigurationRequest,
  UpdateNestRequest,
} from '@/schemas/nest';
import {
  AcceptNestInviteRequestSchema,
  NestConfigurationResponseSchema,
  NestInviteSchema,
} from '@/schemas/nest';
import type { AppUserNest } from '@/types';

import { DATA_MODE } from './api/config';
import { ENDPOINTS } from './api/endpoints';
import { ApiError, httpClient } from './api/httpClient';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const MOCK_NESTS: AppUserNest[] = [
  { nestId: 'nest-mock-0001', name: 'Casa Principal', icon: 'Home', isDefault: true, role: 1 },
  { nestId: 'nest-mock-0002', name: 'Trabalho', icon: 'Briefcase', isDefault: false, role: 2 },
];

const MOCK_NEST_CODES: Record<string, string> = {
  'nest-mock-0001': 'NINHO123',
  'nest-mock-0002': 'TRAB456',
};

const DAY_MS = 24 * 60 * 60 * 1000;
/** Mirrors the API: an invite is valid for 7 days after it is issued or resent. */
const INVITE_VALIDITY_MS = 7 * DAY_MS;

const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString();
const inviteExpiry = (issuedAtIso: string) =>
  new Date(new Date(issuedAtIso).getTime() + INVITE_VALIDITY_MS).toISOString();

// Stored state of the mock invites; `getNestInvites` returns the effective status, like the API.
const MOCK_INVITES: NestInvite[] = [
  {
    nestInviteId: 'invite-mock-0001',
    nestId: 'nest-mock-0001',
    email: 'ana@example.com',
    role: 3,
    status: InviteStatus.Pending,
    createdAtUtc: daysAgo(2),
    expiresAtUtc: inviteExpiry(daysAgo(2)),
  },
  {
    nestInviteId: 'invite-mock-0002',
    nestId: 'nest-mock-0001',
    email: 'pedro@example.com',
    role: 3,
    status: InviteStatus.Accepted,
    createdAtUtc: daysAgo(5),
    expiresAtUtc: inviteExpiry(daysAgo(5)),
  },
  {
    nestInviteId: 'invite-mock-0003',
    nestId: 'nest-mock-0001',
    email: 'lucas@example.com',
    role: 3,
    status: InviteStatus.Pending,
    createdAtUtc: daysAgo(10),
    expiresAtUtc: inviteExpiry(daysAgo(10)),
  },
];

const MOCK_ACCEPT_ERROR_TOKENS: Record<string, string> = {
  // Handy in mock mode to see each error state of the invite page.
  'mock-invalid': 'NestInvite_NotFoundInvite',
  'mock-mismatch': 'NestInvite_RecipientMismatch',
  'mock-member': 'Nest_UserAlreadyMember',
};

function isInvitePendingAndValid(invite: NestInvite, now = Date.now()): boolean {
  return invite.status === InviteStatus.Pending && new Date(invite.expiresAtUtc).getTime() > now;
}

function effectiveInvite(invite: NestInvite, now = Date.now()): NestInvite {
  if (invite.status === InviteStatus.Pending && !isInvitePendingAndValid(invite, now)) {
    return { ...invite, status: InviteStatus.Expired };
  }
  return { ...invite };
}

/** Local error with the same shape the API produces (resolved to text by the code). */
function inviteError(code: string): ApiError {
  return new ApiError(code, 400, code);
}

const MOCK_MEMBERS: NestMember[] = [
  { userId: 'user-mock-0001', name: 'João (Você)', nestId: 'nest-mock-0001', role: 1, avatarSlug: 'face-beaming' },
  { userId: 'user-mock-0002', name: 'Maria', nestId: 'nest-mock-0001', role: 3, avatarSlug: 'grinning-face' },
  { userId: 'user-mock-0001', name: 'Usuário Mock (Você)', nestId: 'mock-nest-id-0000-0000-000000000001', role: 1, avatarSlug: 'face-beaming' },
  { userId: 'user-mock-0002', name: 'Maria Santos', nestId: 'mock-nest-id-0000-0000-000000000001', role: 3, avatarSlug: 'smiling-face' },
  { userId: 'user-mock-0001', name: 'Usuário Mock (Você)', nestId: 'nest-mock-0002', role: 2, avatarSlug: 'face-beaming' },
];

function extractArray<T = unknown>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (Array.isArray(obj.items)) return obj.items as T[];
    if (Array.isArray(obj.members)) return obj.members as T[];
    if (Array.isArray(obj.data)) return obj.data as T[];
    if (Array.isArray(obj.result)) return obj.result as T[];
    if (Array.isArray(obj.value)) return obj.value as T[];
  }
  return [];
}

function normalizeNestMember(rawItem: unknown, fallbackNestId: string): NestMember {
  if (!rawItem || typeof rawItem !== 'object') {
    return {
      userId: crypto.randomUUID(),
      name: 'Membro',
      nestId: fallbackNestId,
      role: 3,
    };
  }
  const item = rawItem as Record<string, unknown>;
  const userId = String(item.userId || item.id || item.memberId || crypto.randomUUID());
  const name = String(
    item.name ||
      item.fullName ||
      item.callbyName ||
      item.userName ||
      item.username ||
      item.email ||
      'Membro'
  ).trim();
  const nestId = String(item.nestId || fallbackNestId);
  const photoUrl = (item.photoUrl as string) || (item.profilePictureUrl as string) || null;
  const avatarSlug = (item.avatarSlug as string) || null;

  let role = 3;
  if (typeof item.role === 'number') {
    role = item.role;
  } else if (typeof item.role === 'string') {
    const lower = (item.role as string).toLowerCase();
    if (lower.includes('owner') || lower.includes('dono')) role = 1;
    else if (lower.includes('admin')) role = 2;
    else role = 3;
  }

  return { userId, name, nestId, role, photoUrl, avatarSlug };
}

function normalizeNestInvite(rawItem: unknown, fallbackNestId: string): NestInvite {
  const parsed = NestInviteSchema.safeParse(rawItem);
  if (parsed.success) return parsed.data;
  if (import.meta.env.DEV) {
    console.warn('[nestService] convite fora do schema:', parsed.error.flatten());
  }
  const item = (rawItem && typeof rawItem === 'object' ? rawItem : {}) as Record<string, unknown>;
  return {
    nestInviteId: String(item.nestInviteId || item.id || item.inviteId || crypto.randomUUID()),
    nestId: String(item.nestId || fallbackNestId),
    email: String(item.email || ''),
    role: typeof item.role === 'number' ? item.role : 3,
    status: typeof item.status === 'number' ? item.status : 1,
    createdAtUtc: String(item.createdAtUtc || item.createdAt || new Date().toISOString()),
    expiresAtUtc: typeof item.expiresAtUtc === 'string' ? item.expiresAtUtc : '',
  };
}

// ── Nest CRUD ─────────────────────────────────────────────────────────────────

export async function createNest(payload: CreateNestRequest): Promise<void> {
  if (DATA_MODE === 'mock') {
    await delay(100);
    const nestId = crypto.randomUUID();
    MOCK_NESTS.push({
      nestId,
      name: payload.name,
      icon: payload.icon ?? 'Home',
      isDefault: false,
      role: 1,
    });
    MOCK_MEMBERS.push({
      userId: 'user-mock-0001',
      name: 'João (Você)',
      nestId,
      role: 1,
    });
    return;
  }
  await httpClient.post<void>(ENDPOINTS.nests.create, payload);
}

export async function updateNest(
  nestId: string,
  payload: Omit<UpdateNestRequest, 'nestId'>
): Promise<void> {
  if (DATA_MODE === 'mock') {
    await delay(100);
    const nest = MOCK_NESTS.find((n) => n.nestId === nestId);
    if (nest) Object.assign(nest, { ...payload });
    return;
  }
  await httpClient.put<void>(ENDPOINTS.nests.update, { ...payload, nestId }, nestId);
}

export async function deleteNest(nestId: string): Promise<void> {
  if (DATA_MODE === 'mock') {
    await delay(100);
    const idx = MOCK_NESTS.findIndex((n) => n.nestId === nestId);
    if (idx >= 0) MOCK_NESTS.splice(idx, 1);
    return;
  }
  await httpClient.del<void>(ENDPOINTS.nests.delete(nestId));
}

export async function leaveNest(nestId: string): Promise<void> {
  if (DATA_MODE === 'mock') {
    await delay(100);
    return;
  }
  await httpClient.post<void>(ENDPOINTS.nests.leave, undefined, { nestId });
}

export async function setDefaultNest(nestId: string): Promise<void> {
  if (DATA_MODE === 'mock') {
    await delay(100);
    MOCK_NESTS.forEach((n) => {
      n.isDefault = n.nestId === nestId;
    });
    return;
  }
  await httpClient.post<void>(ENDPOINTS.nests.setDefault(nestId), undefined, { nestId });
}

export function getMockNests(): AppUserNest[] {
  return [...MOCK_NESTS];
}

function sortMembers(members: NestMember[]): NestMember[] {
  return [...members].sort((a, b) => {
    const roleA = typeof a.role === 'number' ? a.role : 99;
    const roleB = typeof b.role === 'number' ? b.role : 99;
    if (roleA !== roleB) return roleA - roleB;
    return a.name.localeCompare(b.name, 'pt-BR');
  });
}

// ── Members ───────────────────────────────────────────────────────────────────

export async function getNestMembers(nestId: string): Promise<NestMember[]> {
  if (DATA_MODE === 'mock') {
    await delay(100);
    const found = MOCK_MEMBERS.filter((m) => m.nestId === nestId);
    const list =
      found.length > 0
        ? found
        : [
            { userId: 'user-mock-0001', name: 'João (Você)', nestId, role: 1 },
            { userId: 'user-mock-0002', name: 'Maria', nestId, role: 3 },
          ];
    return sortMembers(list);
  }
  try {
    let raw: unknown;
    try {
      raw = await httpClient.post<unknown>(ENDPOINTS.nests.members(nestId), undefined, { nestId });
    } catch {
      raw = await httpClient.get<unknown>(ENDPOINTS.nests.members(nestId), nestId);
    }
    const items = extractArray(raw);
    const list = items.map((item) => normalizeNestMember(item, nestId));
    return sortMembers(list);
  } catch (error) {
    if (import.meta.env.DEV) {
      console.warn(`[nestService] getNestMembers erro para ${nestId}:`, error);
    }
    return [];
  }
}

export async function removeMember(userId: string, nestId: string): Promise<void> {
  if (DATA_MODE === 'mock') {
    await delay(100);
    const idx = MOCK_MEMBERS.findIndex((m) => m.userId === userId && m.nestId === nestId);
    if (idx >= 0) MOCK_MEMBERS.splice(idx, 1);
    return;
  }
  await httpClient.post<void>(ENDPOINTS.nests.removeMember(userId), undefined, { nestId });
}

// ── Presence ──────────────────────────────────────────────────────────────────

export async function getOnlineNestMembers(nestId?: string): Promise<NestMemberPresence[]> {
  if (DATA_MODE === 'mock') {
    await delay(80);
    const members = nestId ? MOCK_MEMBERS.filter((m) => m.nestId === nestId) : MOCK_MEMBERS;
    return members.map((m, idx) => ({
      userId: m.userId,
      name: m.name,
      photoUrl: m.photoUrl ?? null,
      isOnline: idx === 0 || idx % 2 === 0,
    }));
  }

  try {
    const raw = await httpClient.get<unknown>(ENDPOINTS.nests.presenceOnline, nestId);
    const items = extractArray(raw);
    return items.map((item) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      return {
        userId: String(obj.userId || obj.id || ''),
        name: String(obj.name || obj.fullName || '').trim(),
        photoUrl: (obj.photoUrl as string) || (obj.profilePictureUrl as string) || null,
        isOnline: Boolean(obj.isOnline),
      };
    });
  } catch (error) {
    if (import.meta.env.DEV) {
      console.warn(`[nestService] getOnlineNestMembers erro para nestId=${nestId}:`, error);
    }
    return [];
  }
}

export function mergeMembersPresence(
  members: NestMember[],
  presence: NestMemberPresence[]
): NestMember[] {
  if (!presence || presence.length === 0) return members;
  const presenceMap = new Map<string, boolean>();
  for (const p of presence) {
    if (p.userId) presenceMap.set(p.userId, p.isOnline);
  }
  return members.map((m) => ({
    ...m,
    isOnline: presenceMap.get(m.userId) ?? m.isOnline ?? false,
  }));
}

// ── Invites ───────────────────────────────────────────────────────────────────

/**
 * Invites of the nest, with the effective status computed by the API (Pending past its expiry ⇒ Expired,
 * Cancelled = revoked). Owner/Admin only: callers must not call this for a Member (the API refuses it).
 */
export async function getNestInvites(nestId: string): Promise<NestInvite[]> {
  if (DATA_MODE === 'mock') {
    await delay(100);
    const now = Date.now();
    return MOCK_INVITES.filter((i) => i.nestId === nestId).map((i) => effectiveInvite(i, now));
  }
  try {
    const raw = await httpClient.get<unknown>(ENDPOINTS.nests.invites, nestId);
    const list = extractArray(raw);
    return list.map((item) => normalizeNestInvite(item, nestId));
  } catch (error) {
    // The API answers an empty list with 400 NestInvite_NotFoundNest.
    if (error instanceof ApiError && error.code === 'NestInvite_NotFoundNest') return [];
    throw error;
  }
}

export async function inviteMember(email: string, nestId: string): Promise<void> {
  if (DATA_MODE === 'mock') {
    await delay(100);
    const normalized = email.trim().toLowerCase();
    const now = Date.now();
    const existing = MOCK_INVITES.filter(
      (i) => i.nestId === nestId && i.email.toLowerCase() === normalized
    );
    if (existing.some((i) => isInvitePendingAndValid(i, now))) {
      throw inviteError('Nest_AlreadyInvited');
    }
    existing.forEach((i) => {
      if (i.status === InviteStatus.Pending) i.status = InviteStatus.Expired;
    });
    const createdAtUtc = new Date(now).toISOString();
    MOCK_INVITES.push({
      nestInviteId: crypto.randomUUID(),
      nestId,
      email: normalized,
      role: 3,
      status: InviteStatus.Pending,
      createdAtUtc,
      expiresAtUtc: inviteExpiry(createdAtUtc),
    });
    // Mock of the API's "saved but e-mail failed" outcome (NestInvite_EmailNotSent).
    if (normalized.startsWith('mail-fail@')) throw inviteError('NestInvite_EmailNotSent');
    return;
  }
  await httpClient.post<void>(ENDPOINTS.nests.invite(email), undefined, { nestId });
}

/** Reissues a Pending invite (expired ones included): new token, old link stops working, validity renewed. */
export async function resendInvite(inviteId: string, nestId: string): Promise<void> {
  if (DATA_MODE === 'mock') {
    await delay(100);
    const invite = MOCK_INVITES.find((i) => i.nestInviteId === inviteId && i.nestId === nestId);
    if (!invite) throw inviteError('NestInvite_NotFoundInvite');
    if (invite.status !== InviteStatus.Pending) throw inviteError('NestInvite_NotPending');
    invite.expiresAtUtc = inviteExpiry(new Date().toISOString());
    return;
  }
  await httpClient.post<void>(ENDPOINTS.nests.resendInvite(inviteId), undefined, { nestId });
}

/** Revokes a Pending invite (status becomes Cancelled); the same e-mail can be invited again afterwards. */
export async function revokeInvite(inviteId: string, nestId: string): Promise<void> {
  if (DATA_MODE === 'mock') {
    await delay(100);
    const invite = MOCK_INVITES.find((i) => i.nestInviteId === inviteId && i.nestId === nestId);
    if (!invite) throw inviteError('NestInvite_NotFoundInvite');
    if (invite.status !== InviteStatus.Pending) throw inviteError('NestInvite_NotPending');
    invite.status = InviteStatus.Cancelled;
    return;
  }
  await httpClient.post<void>(ENDPOINTS.nests.revokeInvite(inviteId), undefined, { nestId });
}

/**
 * Accepts an e-mail invite. The raw token from the link goes in the JSON body of
 * `POST /api/nests/invites/accept`, never in the URL. Errors are `ApiError` with the API code
 * (NestInvite_NotFoundInvite, NestInvite_RecipientMismatch, Nest_UserAlreadyMember, 429…).
 */
export async function acceptInvite(token: string): Promise<void> {
  const parsed = AcceptNestInviteRequestSchema.safeParse({ token: token.trim() });
  if (!parsed.success) {
    throw inviteError('NestInvite_NotFoundInvite');
  }
  if (DATA_MODE === 'mock') {
    await delay(100);
    const code = MOCK_ACCEPT_ERROR_TOKENS[parsed.data.token];
    if (code) throw inviteError(code);
    return;
  }
  await httpClient.post<void>(ENDPOINTS.nests.acceptInvite, parsed.data);
}

export async function getNestCode(nestId: string): Promise<string> {
  if (DATA_MODE === 'mock') {
    await delay(100);
    if (!MOCK_NEST_CODES[nestId]) {
      MOCK_NEST_CODES[nestId] = Math.random().toString(36).substring(2, 8).toUpperCase();
    }
    return MOCK_NEST_CODES[nestId];
  }
  const raw = await httpClient.get<unknown>(ENDPOINTS.nests.getCode, nestId);
  if (typeof raw === 'string') return raw;
  if (raw && typeof raw === 'object' && 'code' in raw) return String((raw as Record<string, unknown>).code);
  return String(raw || '');
}

export async function regenerateNestCode(nestId: string): Promise<string> {
  if (DATA_MODE === 'mock') {
    await delay(100);
    const newCode = Math.random().toString(36).substring(2, 8).toUpperCase();
    MOCK_NEST_CODES[nestId] = newCode;
    return newCode;
  }
  const raw = await httpClient.post<unknown>(ENDPOINTS.nests.regenerateCode, undefined, { nestId });
  if (typeof raw === 'string') return raw;
  if (raw && typeof raw === 'object' && 'code' in raw) return String((raw as Record<string, unknown>).code);
  return String(raw || '');
}

export async function joinNestByCode(code: string): Promise<void> {
  if (DATA_MODE === 'mock') {
    await delay(100);
    return;
  }
  await httpClient.post<void>(ENDPOINTS.nests.joinByCode(code));
}

// ── NestConfiguration ─────────────────────────────────────────────────────────

const MOCK_CONFIGURATIONS: Record<string, NestConfigurationResponse> = {};

function getMockNestConfiguration(nestId: string): NestConfigurationResponse {
  if (!MOCK_CONFIGURATIONS[nestId]) {
    MOCK_CONFIGURATIONS[nestId] = {
      nestConfigurationId: `nest-config-${nestId}`,
      nestId,
      finishedShoppingListGenerateFinancial: false,
      defaultShoppingExpenseCategoryId: null,
    };
  }
  return { ...MOCK_CONFIGURATIONS[nestId] };
}

export async function getNestConfiguration(nestId: string): Promise<NestConfigurationResponse> {
  if (DATA_MODE === 'mock') {
    await delay(100);
    return getMockNestConfiguration(nestId);
  }
  const raw = await httpClient.get<unknown>(ENDPOINTS.nests.configuration, nestId);
  const result = NestConfigurationResponseSchema.safeParse(raw);
  if (!result.success) {
    if (import.meta.env.DEV) {
      console.warn('[nestService] getNestConfiguration erro de schema:', result.error.flatten());
    }
    return raw as NestConfigurationResponse;
  }
  return result.data;
}

export async function updateNestConfiguration(
  payload: UpdateNestConfigurationRequest,
  nestId: string
): Promise<void> {
  if (DATA_MODE === 'mock') {
    await delay(100);
    const current = getMockNestConfiguration(nestId);
    MOCK_CONFIGURATIONS[nestId] = {
      ...current,
      finishedShoppingListGenerateFinancial: payload.finishedShoppingListGenerateFinancial,
      defaultShoppingExpenseCategoryId: payload.defaultShoppingExpenseCategoryId,
    };
    return;
  }
  await httpClient.put<void>(ENDPOINTS.nests.configuration, payload, nestId);
}

