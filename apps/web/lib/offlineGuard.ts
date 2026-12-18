import * as guard from "../../desktop/offline-guard";

export type OfflineGuardHandle = {
  enforceOffline(): void;
  uninstall(): void;
};

export const OfflineError: new (message?: string) => Error & { code: string } = guard.OfflineError;
export const OFFLINE_CODE: string = guard.OFFLINE_CODE;
export const OFFLINE_MESSAGE: string = guard.OFFLINE_MESSAGE;
export const isOfflineError: (err: unknown) => boolean = guard.isOfflineError;
export const isAllowedOfflineUrl = (url: string, env?: Record<string, string | undefined>): boolean =>
  guard.isAllowedOfflineUrl(url, env as NodeJS.ProcessEnv | undefined);
export const installOfflineGuard: () => OfflineGuardHandle = () => guard.installOfflineGuard();
export const uninstallOfflineGuard: () => void = () => guard.uninstallOfflineGuard();
