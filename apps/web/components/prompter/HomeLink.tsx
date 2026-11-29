import type { ReactNode } from "react";

type Props = { recording: boolean; editing: boolean; pendingImport: boolean; starting: boolean; startDialog: boolean; children: ReactNode };

export function HomeLink({ recording, editing, pendingImport, starting, startDialog, children }: Props) {
  if (recording || editing || pendingImport || starting || startDialog) return null;
  return <a className="chip" href="/home">{children}</a>;
}
