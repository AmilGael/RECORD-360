export type BudgetFact = {
  code: string;
  description: string;
  unit: string;
  quantity: string | null;
  source: string;
  fileUrl: string;
  fileName: string;
};

export type BudgetFactCopy = {
  blockTitle: string;
  code: string;
  description: string;
  unit: string;
  quantity: string;
  emptyQuantity: string;
  source: string;
  fileLink: string;
};

export function BudgetFacts({ budget, t }: { budget: BudgetFact; t: BudgetFactCopy }) {
  return (
    <section className="card budget-facts">
      <h2 className="h-sm">{t.blockTitle}</h2>
      <dl className="budget-facts-list">
        {budget.code && <div><dt>{t.code}</dt><dd className="mono">{budget.code}</dd></div>}
        <div><dt>{t.description}</dt><dd>{budget.description}</dd></div>
        {budget.unit && <div><dt>{t.unit}</dt><dd>{budget.unit}</dd></div>}
        <div><dt>{t.quantity}</dt><dd className="tabular">{budget.quantity ?? t.emptyQuantity}</dd></div>
        <div><dt>{t.source}</dt><dd className="mono">{budget.source}</dd></div>
      </dl>
      <a className="btn btn-ghost" href={budget.fileUrl}>{t.fileLink}{budget.fileName ? `: ${budget.fileName}` : ""}</a>
    </section>
  );
}
