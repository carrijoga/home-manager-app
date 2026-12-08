import { motion, useReducedMotion } from 'framer-motion';
import { Edit2, Pin, PinOff, Save, X } from 'lucide-react';
import { forwardRef, useRef, useState } from 'react';

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { getCurrentLanguage } from '@/i18n/language';

interface PostItProps {
  noticeId: string;
  message: string;
  date: string;
  isPinned: boolean;
  expiresAt?: string | null;
  isActive?: boolean;
  createdBy?: string;
  createdAt?: string;
  authorName?: string;
  currentUserId?: string;
  color?: string;
  onRemove?: (id: string) => void;
  onPin?: (id: string) => void;
  onUnpin?: (id: string) => void;
  onEdit?: (id: string, message: string) => void;
  index?: number;
}

// ── Paleta Pastel ─────────────────────────────────────────────────────────────
// line: cor escura para as linhas horizontais (visível sobre o fundo pastel)
const POST_IT_PALETTE: Record<
  string,
  {
    bg: string;
    border: string;
    text: string;
    line: string;
    shadow: string;
  }
> = {
  // sun = vanilla yellow  (oklch 0.91 0.09 88)
  sun: {
    bg: '#f5e6b2',
    border: '#c8b56a',
    text: '#3a2e00',
    line: '#b09050',
    shadow: 'rgba(160,130,0,0.22)',
  },
  // blush = soft rose     (oklch 0.88 0.07 10)
  blush: {
    bg: '#f0d0ce',
    border: '#c49090',
    text: '#3a1010',
    line: '#b07070',
    shadow: 'rgba(140,60,60,0.22)',
  },
  // mint = sage mint      (oklch 0.90 0.07 155)
  mint: {
    bg: '#d2edd8',
    border: '#7ab890',
    text: '#1a3820',
    line: '#50986a',
    shadow: 'rgba(40,110,60,0.22)',
  },
  // sky = dusty blue      (oklch 0.88 0.07 225)
  sky: {
    bg: '#c8ddf0',
    border: '#7aacd4',
    text: '#0a2040',
    line: '#4a80b8',
    shadow: 'rgba(30,80,140,0.22)',
  },
  // peach = warm apricot  (oklch 0.89 0.09 50) — used for pinned notes
  peach: {
    bg: '#f0d9c0',
    border: '#c89868',
    text: '#3a1800',
    line: '#a87040',
    shadow: 'rgba(140,80,0,0.22)',
  },
};

const COLOR_KEYS = ['sun', 'blush', 'mint', 'sky', 'peach'];

function resolveColor(noticeId: string, isPinned: boolean, colorKey?: string) {
  if (isPinned) return POST_IT_PALETTE.peach;
  if (colorKey && POST_IT_PALETTE[colorKey]) return POST_IT_PALETTE[colorKey];
  const hash = noticeId.split('').reduce((acc, c) => acc + c.charCodeAt(0), 0);
  return POST_IT_PALETTE[COLOR_KEYS[hash % COLOR_KEYS.length]];
}

function formatExpiry(expiresAt: string | null | undefined): string | null {
  if (!expiresAt) return null;
  const diff = new Date(expiresAt).getTime() - Date.now();
  if (diff <= 0) return 'Expirado';
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  return h > 0 ? `${h}h` : `${m}min`;
}

/**
 * PostIt — Nota em post-it com paleta neon.
 * - Amarelo quando fixado, neon determinístico por ID quando livre.
 * - Todos podem fixar/desafixar; apenas o criador pode editar/excluir.
 * - Botões sempre visíveis (não dependem de hover state JS).
 * - Edição inline com textarea.
 */
const PostIt = forwardRef<HTMLDivElement, PostItProps>(
  (
    {
      noticeId,
      message,
      date,
      isPinned,
      expiresAt,
      authorName,
      currentUserId,
      createdBy,
      color: colorKey,
      onRemove,
      onPin,
      onUnpin,
      onEdit,
      index = 0,
    },
    ref
  ) => {
    const [showConfirm, setShowConfirm] = useState(false);
    const [editing, setEditing] = useState(false);
    const [editValue, setEditValue] = useState(message);
    const [hovered, setHovered] = useState(false);
    const textareaRef = useRef<HTMLTextAreaElement>(null);

    const prefersReducedMotion = useReducedMotion();
    const color = resolveColor(noticeId, isPinned, colorKey);
    const rotation = prefersReducedMotion
      ? 0
      : ((noticeId.charCodeAt(0) + noticeId.charCodeAt(1)) % 9) - 4;
    const expiryLabel = formatExpiry(expiresAt);

    const canEdit = !createdBy || !currentUserId || createdBy === currentUserId;

    const handleSaveEdit = () => {
      if (editValue.trim() && editValue.trim() !== message) {
        onEdit?.(noticeId, editValue.trim());
      }
      setEditing(false);
    };

    const handleEditKeyDown = (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' && e.ctrlKey) handleSaveEdit();
      if (e.key === 'Escape') {
        setEditing(false);
        setEditValue(message);
      }
    };

    return (
      <>
        {/* group permite CSS hover nativo para mostrar os botões */}
        <motion.div
          ref={ref}
          layout
          initial={
            prefersReducedMotion
              ? { opacity: 0 }
              : { opacity: 0, scale: 0.75, y: -30, rotate: rotation }
          }
          animate={
            prefersReducedMotion ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0, rotate: rotation }
          }
          whileHover={
            prefersReducedMotion ? undefined : { scale: 1.06, y: -10, rotate: 0, zIndex: 10 }
          }
          onHoverStart={() => setHovered(true)}
          onHoverEnd={() => setHovered(false)}
          exit={
            prefersReducedMotion
              ? { opacity: 0 }
              : { opacity: 0, scale: 0.7, rotate: rotation + 20, transition: { duration: 0.2 } }
          }
          transition={
            prefersReducedMotion
              ? { duration: 0.15 }
              : { type: 'spring', stiffness: 280, damping: 22, delay: index * 0.05 }
          }
          className="relative cursor-default"
          style={{ transformOrigin: 'top center', position: 'relative' }}
        >
          {/* Pushpin */}
          <div className="absolute -top-4 left-1/2 z-20" style={{ transform: 'translateX(-50%)' }}>
            <div
              className="flex h-5 w-5 items-center justify-center rounded-full border-2 shadow-md"
              style={{
                background: isPinned
                  ? 'radial-gradient(circle at 35% 35%, #f87171, #dc2626)'
                  : 'radial-gradient(circle at 35% 35%, #e0d4c8, #b8a898)',
                borderColor: isPinned ? '#b91c1c' : '#a89888',
              }}
            >
              <div className="h-1.5 w-1.5 rounded-full bg-white/70" />
            </div>
            <div
              className="mx-auto h-2.5 w-0.5"
              style={{ background: isPinned ? '#991b1b' : '#a89888' }}
            />
          </div>

          {/* Corpo do post-it */}
          <motion.div
            className="relative flex min-h-[130px] flex-col overflow-hidden rounded-sm"
            style={{
              background: color.bg,
              border: `1.5px solid ${color.border}`,
              paddingTop: '16px',
              boxShadow: `3px 7px 14px ${color.shadow}, 1px 2px 4px rgba(0,0,0,0.1)`,
            }}
            whileHover={{
              boxShadow: `6px 14px 28px ${color.shadow}, 2px 4px 8px rgba(0,0,0,0.15)`,
            }}
          >
            {/* Faixa superior colante */}
            <div
              className="absolute left-0 right-0 top-0 h-4"
              style={{ background: `linear-gradient(to bottom, ${color.border}cc, ${color.bg}00)` }}
            />

            {/* Linhas horizontais — cor escura para contraste */}
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                backgroundImage: `repeating-linear-gradient(to bottom, transparent, transparent 22px, ${color.line}20 22px, ${color.line}20 23px)`,
                backgroundPosition: '0 24px',
              }}
            />

            {/* Mensagem / Editor */}
            <div className="relative flex-1 px-3 pb-2 pt-1">
              {editing ? (
                <>
                  <textarea
                    ref={textareaRef}
                    autoFocus
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    onKeyDown={handleEditKeyDown}
                    maxLength={200}
                    rows={4}
                    aria-label="Editar mensagem do post-it"
                    aria-keyshortcuts="Control+Enter"
                    aria-describedby={`postit-hint-${noticeId}`}
                    className="w-full resize-none border-b-2 border-dashed bg-transparent text-sm leading-relaxed outline-none"
                    style={{ color: color.text, borderColor: color.border }}
                  />
                  <p
                    id={`postit-hint-${noticeId}`}
                    className="mt-1 opacity-60"
                    style={{ fontSize: 'var(--text-xs)', color: color.text }}
                  >
                    Ctrl+Enter para salvar · Esc para cancelar
                  </p>
                </>
              ) : (
                <p
                  className="break-words text-sm leading-relaxed"
                  style={{ color: color.text, fontWeight: 500 }}
                >
                  {message}
                </p>
              )}
            </div>

            {/* Rodapé */}
            <div
              className="relative flex items-center justify-between px-3 py-1.5 text-xs"
              style={{ color: color.text, opacity: 0.85 }}
            >
              <span className="max-w-[45%] truncate font-semibold">{authorName ?? '—'}</span>
              <div className="flex items-center gap-1.5 pr-5">
                {isPinned && (
                  <span className="text-xs font-bold" style={{ color: color.text }}>
                    Fixado
                  </span>
                )}
                {!isPinned && expiryLabel && (
                  <span
                    className="text-xs"
                    style={{
                      color: expiryLabel === 'Expirado' ? 'var(--destructive)' : color.text,
                    }}
                  >
                    {expiryLabel}
                  </span>
                )}
                <span>
                  {new Date(date).toLocaleDateString(getCurrentLanguage(), { day: '2-digit', month: '2-digit' })}
                </span>
              </div>
            </div>

            {/* Dobra de canto */}
            <div
              className="pointer-events-none absolute bottom-0 right-0 h-4 w-4"
              style={{
                background: `linear-gradient(225deg, rgba(0,0,0,0.22) 45%, ${color.bg} 50%)`,
              }}
            />
          </motion.div>

          {/* ── Botões de ação ─────────────────────────────────────────────────
              Visíveis sempre em touch (pointer: coarse), aparecem no hover em
              dispositivos com mouse (pointer: fine). A classe postit-actions
              cuida da visibilidade via @media em index.css. */}
          <div
            className={`postit-actions duration-[length:var(--dur-fast)] absolute -top-1 right-0 z-30 flex gap-1 transition-opacity ${hovered ? 'opacity-100' : 'opacity-0'}`}
          >
            {/* Salvar edição */}
            {editing && (
              <button
                onClick={handleSaveEdit}
                title="Salvar (Ctrl+Enter)"
                aria-label="Salvar nota (Ctrl+Enter)"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full p-2.5 shadow transition-colors hover:opacity-80"
                style={{ background: color.border, color: color.text }}
              >
                <Save size={13} />
              </button>
            )}

            {/* Cancelar edição */}
            {editing && (
              <button
                onClick={() => {
                  setEditing(false);
                  setEditValue(message);
                }}
                title="Cancelar"
                aria-label="Cancelar edição"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full p-2.5 shadow transition-colors hover:opacity-80"
                style={{ background: color.border, color: color.text }}
              >
                <X size={13} />
              </button>
            )}

            {/* Editar (só o autor) */}
            {!editing && canEdit && onEdit && (
              <button
                onClick={() => {
                  setEditing(true);
                  setEditValue(message);
                }}
                title="Editar"
                aria-label="Editar nota"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full p-2.5 shadow transition-colors hover:opacity-80"
                style={{ background: color.border, color: color.text }}
              >
                <Edit2 size={13} />
              </button>
            )}

            {/* Pin / Unpin (todos) */}
            {!editing && isPinned && onUnpin && (
              <button
                onClick={() => onUnpin(noticeId)}
                title="Desafixar"
                aria-label="Desafixar nota"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full p-2.5 shadow transition-colors hover:opacity-80"
                style={{ background: color.border, color: color.text }}
              >
                <PinOff size={13} />
              </button>
            )}
            {!editing && !isPinned && onPin && (
              <button
                onClick={() => onPin(noticeId)}
                title="Fixar"
                aria-label="Fixar nota"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full p-2.5 shadow transition-colors hover:opacity-80"
                style={{ background: color.border, color: color.text }}
              >
                <Pin size={13} />
              </button>
            )}

            {/* Excluir (só o autor) */}
            {!editing && canEdit && onRemove && (
              <button
                onClick={() => setShowConfirm(true)}
                title="Remover"
                aria-label="Remover nota"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-destructive p-2.5 text-destructive-foreground shadow transition-opacity hover:opacity-80"
              >
                <X size={13} />
              </button>
            )}
          </div>
        </motion.div>

        <AlertDialog open={showConfirm} onOpenChange={setShowConfirm}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Remover aviso?</AlertDialogTitle>
              <AlertDialogDescription>Esta ação não pode ser desfeita.</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancelar</AlertDialogCancel>
              <AlertDialogAction
                onClick={() => {
                  onRemove?.(noticeId);
                  setShowConfirm(false);
                }}
                className="bg-destructive text-destructive-foreground hover:opacity-80"
              >
                Remover
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </>
    );
  }
);

PostIt.displayName = 'PostIt';

export default PostIt;
export { COLOR_KEYS, POST_IT_PALETTE };
export type { PostItProps };
