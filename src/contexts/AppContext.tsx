// Importado também para registrar a limpeza do cache de categorias em resetClientState.
import '@/hooks/useCategories';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { toast } from 'sonner';

import {
  apiLocaleToLanguage,
  getCurrentLanguage,
  getErrorMessageByCode,
  setCurrentLanguage,
} from '@/i18n';
import { SESSION_EXPIRED_EVENT } from '@/services/api/authSession';
import { DATA_MODE } from '@/services/api/config';
import * as authService from '@/services/authService';
import { resetClientState, type ResetClientStateOptions } from '@/services/clientState';
import * as nestService from '@/services/nestService';
import * as notificationService from '@/services/notificationService';
import * as userService from '@/services/userService';
import type { AppNotification, AppUser, AppUserNest } from '@/types';
import { userProfileToAppUser } from '@/types';

// ---------- Types ----------

interface AppContextValue {
  // States
  user: AppUser | null;
  userLoading: boolean;
  sessionChecked: boolean;
  activeNestId: string | null;
  notifications: AppNotification[];

  // User actions
  checkSession: () => Promise<void>;
  loadUserProfile: () => Promise<AppUser>;
  /** Logout local. `keepPendingInvite` só para falha de login (ex.: callback do Google). */
  clearUser: (options?: ResetClientStateOptions) => void;
  setActiveNestId: (id: string | null) => void;
  refreshNests: () => Promise<AppUserNest[]>;

  // Nest actions
  createNest: (payload: import('@/schemas/nest').CreateNestRequest) => Promise<void>;
  updateNest: (
    nestId: string,
    payload: Omit<import('@/schemas/nest').UpdateNestRequest, 'nestId'>
  ) => Promise<void>;
  setDefaultNest: (nestId: string) => Promise<void>;
  deleteNest: (nestId: string) => Promise<void>;
  leaveNest: (nestId: string) => Promise<void>;

  // Notification actions (local-optimistic; TODO: wire to API/WebSocket)
  markAsRead: (notificationId: string) => void;
  markAllAsRead: () => void;
  clearNotification: (notificationId: string) => void;
  clearAllNotifications: () => void;
  /** WebSocket integration point — call this from a WS listener to push a new notification */
  pushNotification: (notification: AppNotification) => void;
}

// ---------- Context ----------

export const AppContext = createContext<AppContextValue | null>(null);

// ---------- Provider ----------

export function AppProvider({ children }: { children: React.ReactNode }) {
  // ========== ESTADOS ==========
  const [user, setUser] = useState<AppUser | null>(null);
  const [userLoading, setUserLoading] = useState(false);
  const [sessionChecked, setSessionChecked] = useState(false);
  const [activeNestId, setActiveNestId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const sessionCheckRef = useRef(false);
  // Id do usuário exibido; usado para detectar troca de usuário e para o aviso de sessão expirada.
  const currentUserIdRef = useRef<string | null>(null);

  // Helper to derive default nestId from an AppUser
  const deriveDefaultNestId = (appUser: AppUser): string | null => {
    const nests = appUser.nests ?? [];
    const defaultNest = nests.find((n) => n.isDefault) ?? nests[0];
    return defaultNest?.nestId ?? null;
  };

  // Aplica o usuário carregado. Se for outro usuário (login de outra conta sem logout), o nest ativo
  // e as notificações do anterior não são reaproveitados.
  const applyUser = (appUser: AppUser) => {
    const sameUser = currentUserIdRef.current === appUser.id;
    currentUserIdRef.current = appUser.id;
    if (!sameUser) setNotifications([]);
    setUser(appUser);
    setActiveNestId((prev) => (sameUser ? (prev ?? deriveDefaultNestId(appUser)) : deriveDefaultNestId(appUser)));
  };

  // ========== NOTIFICATIONS ==========
  useEffect(() => {
    if (!user) {
      setNotifications([]);
      return;
    }

    let isMounted = true;

    if (DATA_MODE === 'mock') {
      setNotifications(user.notifications ?? []);
      return;
    }

    notificationService
      .getNotifications()
      .then((items) => {
        if (isMounted) setNotifications(items);
      })
      .catch((err) => {
        if (import.meta.env.DEV) {
          console.warn('[AppContext] Erro ao carregar notificações da API:', err);
        }
        if (isMounted) setNotifications(user.notifications ?? []);
      });

    return () => {
      isMounted = false;
    };
  }, [user]);

  const markAsRead = useCallback((notificationId: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.notificationId === notificationId ? { ...n, isRead: true } : n))
    );

    notificationService.markAsRead(notificationId).catch((err) => {
      const msg = err instanceof Error ? err.message : 'Notificação não encontrada';
      toast.error(msg);
    });
  }, []);

  const markAllAsRead = useCallback(() => {
    setNotifications((prev) => {
      const unreadIds = prev.filter((n) => !n.isRead).map((n) => n.notificationId);
      if (unreadIds.length > 0) {
        Promise.allSettled(unreadIds.map((id) => notificationService.markAsRead(id))).catch(
          () => {}
        );
      }
      return prev.map((n) => ({ ...n, isRead: true }));
    });
  }, []);

  const clearNotification = useCallback((notificationId: string) => {
    setNotifications((prev) => prev.filter((n) => n.notificationId !== notificationId));

    notificationService.deleteNotification(notificationId).catch((err) => {
      const msg = err instanceof Error ? err.message : 'Notificação não encontrada';
      toast.error(msg);
    });
  }, []);

  const clearAllNotifications = useCallback(() => {
    setNotifications((prev) => {
      const allIds = prev.map((n) => n.notificationId);
      if (allIds.length > 0) {
        Promise.allSettled(allIds.map((id) => notificationService.deleteNotification(id))).catch(
          () => {}
        );
      }
      return [];
    });
  }, []);

  const pushNotification = useCallback((notification: AppNotification) => {
    setNotifications((prev) => {
      if (prev.some((n) => n.notificationId === notification.notificationId)) {
        return prev;
      }
      return [notification, ...prev];
    });
  }, []);

  // O hub de notificações em tempo real é montado uma única vez, no NotificationContext (chaveado
  // pelo id do usuário). Aqui fica só a lista carregada por REST.

  // ========== USER PROFILE ==========
  const loadUserProfile = async (): Promise<AppUser> => {
    try {
      setUserLoading(true);
      const profileData = await authService.getUserProfile();
      const serverLocale =
        profileData?.profile?.configuration?.locale ??
        profileData?.profile?.configuration?.language;
      if (serverLocale !== undefined && serverLocale !== null) {
        const lang = apiLocaleToLanguage(serverLocale);
        setCurrentLanguage(lang);
      }
      const appUser = userProfileToAppUser(profileData);
      applyUser(appUser);
      return appUser;
    } catch (error) {
      if (import.meta.env.DEV) console.error('Erro ao carregar perfil do usuário:', error);
      currentUserIdRef.current = null;
      setUser(null);
      throw error;
    } finally {
      setUserLoading(false);
    }
  };

  // Logout: zera o estado do cliente (token em memória, caches, SignalR, convite pendente) e o
  // estado React do usuário. Idempotente: authService.logout() também chama resetClientState().
  const clearUser = (options?: ResetClientStateOptions) => {
    resetClientState(options);
    currentUserIdRef.current = null;
    setUser(null);
    setActiveNestId(null);
    setNotifications([]);
  };

  const refreshNests = async (): Promise<AppUserNest[]> => {
    try {
      const nests: AppUserNest[] = (await userService.getNests()).map((n) => ({
        nestId: n.nestId,
        name: n.name,
        icon: n.icon,
        isDefault: n.isDefault,
        role: n.role as number,
      }));
      setUser((prev) => (prev ? { ...prev, nests } : prev));
      return nests;
    } catch (error) {
      if (import.meta.env.DEV) console.error('Erro ao atualizar ninhos:', error);
      return [];
    }
  };

  const createNest = async (payload: import('@/schemas/nest').CreateNestRequest): Promise<void> => {
    await nestService.createNest(payload);
    await refreshNests();
  };

  const updateNest = async (
    nestId: string,
    payload: Omit<import('@/schemas/nest').UpdateNestRequest, 'nestId'>
  ): Promise<void> => {
    await nestService.updateNest(nestId, payload);
    await refreshNests();
  };

  const setDefaultNest = async (nestId: string): Promise<void> => {
    await userService.setDefaultNest(nestId);
    setUser((prev) => {
      if (!prev) return prev;
      const updatedNests = (prev.nests ?? []).map((n) => ({
        ...n,
        isDefault: n.nestId === nestId,
      }));
      return { ...prev, nests: updatedNests };
    });
    await refreshNests();
  };

  const deleteNest = async (nestId: string): Promise<void> => {
    await nestService.deleteNest(nestId);
    if (activeNestId === nestId) {
      setActiveNestId(null);
    }
    await refreshNests();
  };

  const leaveNest = async (nestId: string): Promise<void> => {
    await nestService.leaveNest(nestId);
    const updatedNests = await refreshNests();
    if (activeNestId === nestId) {
      const defaultNest = updatedNests.find((n) => n.isDefault) ?? updatedNests[0];
      setActiveNestId(defaultNest?.nestId ?? null);
    }
  };

  // ========== CHECK SESSION ==========
  const checkSession = async () => {
    if (sessionCheckRef.current) return;
    sessionCheckRef.current = true;
    try {
      const hasSession = await authService.checkSession();
      if (!hasSession) {
        currentUserIdRef.current = null;
        setUser(null);
        return;
      }
      const profileData = await authService.getUserProfile();
      applyUser(userProfileToAppUser(profileData));
    } catch {
      currentUserIdRef.current = null;
      setUser(null);
    } finally {
      setSessionChecked(true);
    }
  };

  // Kick off session check on mount so the splash screen resolves on public routes too.
  useEffect(() => {
    checkSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ========== SESSION EXPIRY LISTENER ==========
  useEffect(() => {
    // Disparado uma vez por sessão (authSession.notifySessionExpired) quando o refresh falha.
    const handleSessionExpired = () => {
      const hadUser = currentUserIdRef.current !== null;
      // Sem chamar /logout aqui: o refresh já falhou, e um logout pendente cujo reset chegasse depois
      // apagaria uma sessão nova aberta nesse meio-tempo.
      resetClientState();
      currentUserIdRef.current = null;
      setUser(null);
      setActiveNestId(null);
      setNotifications([]);
      sessionCheckRef.current = false;
      setSessionChecked(true);
      if (hadUser) {
        toast.error(
          getErrorMessageByCode('Auth_InvalidOrExpiredRefreshToken', getCurrentLanguage()) ??
            'Sessão expirada. Faça login novamente.'
        );
      }
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, handleSessionExpired);
  }, []);

  // ========== MEMOIZED VALUE ==========
  const value = useMemo<AppContextValue>(
    () => ({
      user,
      userLoading,
      sessionChecked,
      activeNestId,
      notifications,
      checkSession,
      loadUserProfile,
      clearUser,
      setActiveNestId,
      refreshNests,
      createNest,
      updateNest,
      setDefaultNest,
      deleteNest,
      leaveNest,
      markAsRead,
      markAllAsRead,
      clearNotification,
      clearAllNotifications,
      pushNotification,
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }),
    [user, userLoading, sessionChecked, activeNestId, notifications]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

// ========== HOOK ==========
export function useApp(): AppContextValue {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('useApp deve ser usado dentro de AppProvider');
  }
  return context;
}
