// Browser code reaches this file through lib/freellm.ts, so it must not import the server-only guard (offlineGuard.ts).
import * as offline from "../../desktop/offline-error";

export const isOfflineError: (err: unknown) => boolean = offline.isOfflineError;
