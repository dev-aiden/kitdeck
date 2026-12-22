export interface QuickPrompt {
  id: string;
  label: string;
  prompt: string;
  custom?: boolean;
}

const STORAGE_KEY = "reynr.quickPrompts.v1";

export const DEFAULT_QUICK_PROMPTS: QuickPrompt[] = [
  {
    id: "qp-test",
    label: "테스트 실행",
    prompt: "전체 테스트를 실행하고 실패하는 항목이 있으면 원인과 해결 방법을 알려줘.",
  },
  {
    id: "qp-fix-build",
    label: "빌드 에러 수정",
    prompt: "현재 빌드를 실행해서 에러가 있으면 수정하고 다시 통과할 때까지 확인해줘.",
  },
  {
    id: "qp-summary",
    label: "변경사항 요약",
    prompt: "방금 변경한 파일들과 핵심 변경 내용을 이해하기 쉽게 3~5줄로 요약해줘.",
  },
  {
    id: "qp-commit-msg",
    label: "커밋 메시지 제안",
    prompt: "현재 변경사항(git diff)을 바탕으로 깔끔한 한국어 커밋 메시지를 제안해줘.",
  },
  {
    id: "qp-diagram",
    label: "그림으로 설명",
    prompt:
      "방금 다룬 내용의 흐름과 구조를 Mermaid 다이어그램으로 그려서 설명해줘. 답변에 ```mermaid 코드 블록으로 넣고, 관련된 것끼리 subgraph로 묶어줘.",
  },
  {
    id: "qp-review",
    label: "버그·엣지케이스 점검",
    prompt: "현재 변경된 코드에서 잠재적인 버그나 놓친 엣지케이스가 있는지 점검해줘.",
  },
];

export function loadQuickPrompts(): QuickPrompt[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_QUICK_PROMPTS;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_QUICK_PROMPTS;
    const saved = parsed
      .filter(
        (item): item is QuickPrompt =>
          Boolean(item && typeof item.id === "string" && typeof item.label === "string" && typeof item.prompt === "string")
      )
      .map((item) => {
        // Built-in prompts are saved with their label, so take the current wording for those.
        const builtIn = item.custom ? undefined : DEFAULT_QUICK_PROMPTS.find((d) => d.id === item.id);
        return builtIn ? { ...item, label: builtIn.label } : item;
      });
    // Built-in prompts can't be removed, so one that is missing is new in this version.
    const added = DEFAULT_QUICK_PROMPTS.filter((d) => !saved.some((s) => s.id === d.id));
    return [...saved.filter((s) => !s.custom), ...added, ...saved.filter((s) => s.custom)];
  } catch {
    return DEFAULT_QUICK_PROMPTS;
  }
}

export function saveQuickPrompts(prompts: QuickPrompt[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prompts));
  } catch {
    // Ignore storage quota errors
  }
}
