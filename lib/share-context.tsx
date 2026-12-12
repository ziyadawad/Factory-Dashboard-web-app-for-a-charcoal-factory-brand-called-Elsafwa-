"use client";

// النطاق الحالي للواجهة (null = صاحب الداشبورد = كل حاجة زي ما هي). الحماية الحقيقية على السيرفر (middleware + الـ APIs)؛
// ده بس عشان الواجهة تخبي اللي برّه النطاق وأزرار التعديل
// The current scope for the UI (null = the dashboard owner = everything as it was). The real protection is on the
// server (middleware + APIs); this only lets the UI hide out-of-scope items and edit buttons
import { createContext, useContext, type ReactNode } from "react";
import { SHARE_SCOPES, type ShareScope, type ShareScopeId } from "./share-scopes";

const ShareScopeContext = createContext<ShareScope | null>(null);

export function ShareScopeProvider({ scope, children }: { scope: ShareScopeId | null; children: ReactNode }) {
  return <ShareScopeContext.Provider value={scope ? SHARE_SCOPES[scope] : null}>{children}</ShareScopeContext.Provider>;
}

export const useShareScope = () => useContext(ShareScopeContext);
