export type HoldStatus = "OPEN" | "INTEGRATED" | "REJECTED";

export type HoldCopy = {
  open: string;
  resolvedBy: string;
  resolvedUnknown: string;
  deadline: string;
  noDeadline: string;
};

function fill(template: string, key: string, value: string): string {
  return template.replaceAll(`{${key}}`, value);
}

/**
 * One line for a request: who holds it, then its deadline.
 * Open requests have no assignee column, so the holder is management review
 * rather than a person's name. Closed requests name the resolver.
 */
export function requestHoldLine(
  row: { status: HoldStatus; resolverName: string | null; deadlineText: string | null },
  copy: HoldCopy,
): string {
  const who = row.status === "OPEN"
    ? copy.open
    : row.resolverName
      ? fill(copy.resolvedBy, "name", row.resolverName)
      : copy.resolvedUnknown;
  const when = row.deadlineText ? fill(copy.deadline, "date", row.deadlineText) : copy.noDeadline;
  return `${who}. ${when}.`;
}
