import React, { createContext, useCallback, useContext, useMemo, useState } from "react";

export type ReportSubjectType = "record" | "person" | "organisation" | "appg" | "council" | "other";

type Subject = { subjectType: ReportSubjectType; subjectId: number | null };

type ReportIssueContextValue = {
  subject: Subject | null;
  setReportSubject: (s: Subject | null) => void;
  dialogOpen: boolean;
  openDialog: () => void;
  closeDialog: () => void;
};

const ReportIssueContext = createContext<ReportIssueContextValue | null>(null);

export function ReportIssueProvider({ children }: { children: React.ReactNode }) {
  const [subject, setReportSubject] = useState<Subject | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const openDialog = useCallback(() => setDialogOpen(true), []);
  const closeDialog = useCallback(() => setDialogOpen(false), []);

  const value = useMemo(
    () => ({
      subject,
      setReportSubject,
      dialogOpen,
      openDialog,
      closeDialog,
    }),
    [subject, dialogOpen, openDialog, closeDialog],
  );

  return <ReportIssueContext.Provider value={value}>{children}</ReportIssueContext.Provider>;
}

export function useReportIssue() {
  const ctx = useContext(ReportIssueContext);
  if (!ctx) {
    throw new Error("useReportIssue must be used within ReportIssueProvider");
  }
  return ctx;
}

/** Mount on entity pages to set the default subject for “Report an issue”. */
export function ReportIssueSubjectSetter({
  subjectType,
  subjectId,
}: {
  subjectType: ReportSubjectType;
  subjectId: number | null;
}) {
  const { setReportSubject } = useReportIssue();
  React.useEffect(() => {
    setReportSubject({ subjectType, subjectId });
    return () => setReportSubject(null);
  }, [subjectType, subjectId, setReportSubject]);
  return null;
}
