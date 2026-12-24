"use client";
import type { OkfKey } from "@/lib/buddy/text";

/**
 * The presenter's last questions under the type box, each with "Ask again" (idea from freefall's Recent
 * list, MIT: github.com/walidboulanouar/freefall). Nothing asked yet: no list.
 */
export function RecentQuestions({ questions, disabled, onAsk, t }: { questions: string[]; disabled: boolean; onAsk: (q: string) => void; t: (k: OkfKey) => string }) {
  if (!questions.length) return null;
  return (
    <section className="okf-recent" aria-label={t("recentTitle")}>
      <h2>{t("recentTitle")}</h2>
      <ul>
        {questions.map((q) => (
          <li key={q}>
            <span className="okf-recent-q" title={q}>{q}</span>
            <button type="button" className="okf-link" disabled={disabled} aria-label={`${t("askAgain")}: ${q}`} onClick={() => onAsk(q)}>{t("askAgain")}</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
