/**
 * Pré-validação no cliente espelhando `UploadFileGuard.cs` da API (apenas UX — a API continua
 * sendo a autoridade definitiva e valida assinaturas/conteúdo).
 *
 * Políticas espelhadas:
 * - attachment: 10 MiB; PDF, PNG, JPEG, GIF, WebP
 * - profilePicture: 5 MiB; PNG, JPEG, GIF, WebP
 * - shoppingCsv: 2 MiB; CSV (.csv)
 */

import { getCurrentLanguage, getErrorMessageByCode } from '@/i18n';
import type { SupportedLanguage } from '@/i18n/types';
import { ApiError } from '@/services/api/httpClient';

export type UploadPolicyKey = 'attachment' | 'profilePicture' | 'shoppingCsv';

export type UploadValidationErrorCode =
  | 'File_FileEmpty'
  | 'File_TooLarge'
  | 'File_InvalidName'
  | 'File_InvalidType';

export interface UploadPolicyConfig {
  maxBytes: number;
  extensions: readonly string[];
  mimeTypes: readonly string[];
  accept: string;
}

export const UPLOAD_POLICIES: Record<UploadPolicyKey, UploadPolicyConfig> = {
  attachment: {
    maxBytes: 10 * 1024 * 1024,
    extensions: ['.pdf', '.png', '.jpg', '.jpeg', '.gif', '.webp'],
    mimeTypes: ['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp'],
    accept: '.pdf,.png,.jpg,.jpeg,.gif,.webp,application/pdf,image/png,image/jpeg,image/gif,image/webp',
  },
  profilePicture: {
    maxBytes: 5 * 1024 * 1024,
    extensions: ['.png', '.jpg', '.jpeg', '.gif', '.webp'],
    mimeTypes: ['image/png', 'image/jpeg', 'image/gif', 'image/webp'],
    accept: '.png,.jpg,.jpeg,.gif,.webp,image/png,image/jpeg,image/gif,image/webp',
  },
  shoppingCsv: {
    maxBytes: 2 * 1024 * 1024,
    extensions: ['.csv'],
    mimeTypes: ['text/csv', 'application/csv', 'application/vnd.ms-excel'],
    accept: '.csv,text/csv,application/csv,application/vnd.ms-excel',
  },
};

export type UploadValidationResult =
  | { ok: true }
  | { ok: false; code: UploadValidationErrorCode };

export interface UploadFileLike {
  name: string;
  size: number;
  type?: string;
}

const CONTROL_OR_FORMAT_CHAR = /[\p{Cc}\p{Cf}]/u;
const FORBIDDEN_FILENAME_CHARS = /[";:<>|?*]/;
const WINDOWS_RESERVED_NAMES = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9',
]);

const EXTENSION_ALLOWED_MIMES: Record<string, readonly string[]> = {
  '.png': ['image/png'],
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.gif': ['image/gif'],
  '.webp': ['image/webp'],
  '.pdf': ['application/pdf'],
  '.csv': ['text/csv', 'application/csv', 'application/vnd.ms-excel'],
};

function getExtension(safeName: string): string {
  const dot = safeName.lastIndexOf('.');
  if (dot <= 0) return '';
  return safeName.slice(dot).toLowerCase();
}

function getStem(safeName: string): string {
  const dot = safeName.lastIndexOf('.');
  return dot <= 0 ? safeName : safeName.slice(0, dot);
}

function normalizeMime(contentType?: string): string {
  if (!contentType) return '';
  return contentType.split(';', 1)[0].trim().toLowerCase();
}

/**
 * Valida tamanho, nome, extensão e MIME contra a política da API.
 * Ordem espelha `UploadFileGuard.CheckAsync`: vazio → tamanho → nome → tipo.
 */
export function validateUploadFile(
  file: UploadFileLike,
  policyKey: UploadPolicyKey
): UploadValidationResult {
  const policy = UPLOAD_POLICIES[policyKey];

  if (!file || typeof file.size !== 'number' || file.size <= 0) {
    return { ok: false, code: 'File_FileEmpty' };
  }

  if (file.size > policy.maxBytes) {
    return { ok: false, code: 'File_TooLarge' };
  }

  const rawName = typeof file.name === 'string' ? file.name : '';
  if (!rawName.trim() || rawName.length > 255 || CONTROL_OR_FORMAT_CHAR.test(rawName)) {
    return { ok: false, code: 'File_InvalidName' };
  }

  const safeName = rawName.replace(/\\/g, '/').split('/').pop() ?? '';
  if (
    safeName.length === 0 ||
    safeName.length > 120 ||
    safeName.startsWith('.') ||
    FORBIDDEN_FILENAME_CHARS.test(safeName)
  ) {
    return { ok: false, code: 'File_InvalidName' };
  }

  const stem = getStem(safeName);
  const reserved = stem.replace(/[ .]+$/, '').toUpperCase();
  if (!stem.trim() || stem.endsWith('.') || stem.endsWith(' ') || WINDOWS_RESERVED_NAMES.has(reserved)) {
    return { ok: false, code: 'File_InvalidName' };
  }

  const extension = getExtension(safeName);
  if (!policy.extensions.includes(extension)) {
    return { ok: false, code: 'File_InvalidType' };
  }

  const mime = normalizeMime(file.type);
  if (mime) {
    const expectedMimes = EXTENSION_ALLOWED_MIMES[extension];
    if (!expectedMimes || !expectedMimes.includes(mime) || !policy.mimeTypes.includes(mime)) {
      return { ok: false, code: 'File_InvalidType' };
    }
  }

  return { ok: true };
}

export function getUploadValidationMessage(
  code: UploadValidationErrorCode,
  language?: SupportedLanguage
): string {
  const lang = language ?? getCurrentLanguage();
  return getErrorMessageByCode(code, lang) ?? code;
}

/**
 * Garante a pré-validação antes de iniciar o envio HTTP.
 * Lança `ApiError` com o mesmo `ErrorCode` da API (413 para `File_TooLarge`, 400 nos demais).
 */
export function assertValidUploadFile(
  file: UploadFileLike,
  policyKey: UploadPolicyKey
): void {
  const result = validateUploadFile(file, policyKey);
  if (!result.ok) {
    const status = result.code === 'File_TooLarge' ? 413 : 400;
    const message = getUploadValidationMessage(result.code);
    throw new ApiError(message, status, result.code, message);
  }
}
