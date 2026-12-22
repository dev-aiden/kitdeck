import type { AgentStatus } from "./tauri";
import type { UiLanguage } from "./settings";

const DICT = {
  ko: {
    newTask: "새 작업",
    splitView: "2분할",
    checkpoint: "체크포인트",
    preview: "미리보기",
    explorer: "탐색",
    history: "기록",
    changes: "변경",
    projects: "프로젝트",
    expandAll: "모두 펼치기",
    collapseAll: "모두 접기",
    addFolder: "프로젝트 폴더 추가",
    addFirstFolder: "+ 첫 프로젝트 폴더 추가",
    noProjectsHint: "등록된 프로젝트가 없습니다. 폴더를 추가해 AI 코딩 CLI를 바로 시작해 보세요.",
    startNewTask: "새 작업 시작",
    reviewQueue: "확인할 작업",
    quickChat: "빠른 질문",
    quickChatDesc: "프로젝트 없이 바로 질문",
    quickPrompts: "빠른 지시",
    addPrompt: "+ 추가",
    noActiveTasks: "아직 실행 중인 작업이 없습니다. 버튼 하나로 에이전트나 터미널을 시작하세요.",
    secondaryPane: "보조 분할 패인",
    closeSplit: "분할 닫기",
    pickSecondaryHint: "오른쪽에 나란히 띄울 작업을 선택하세요.",
    plainShell: "일반 셸",
    devServer: "Dev 서버",
    merge: "병합하기",
    cleanup: "정리",
    statusBlocked: "확인 필요",
    statusWorking: "작업 중",
    statusDone: "완료",
    statusIdle: "대기",
    changedFilesBadge: "개 변경",
    fileTree: "파일 트리",
    textSearch: "전체 검색",
    searchPlaceholder: "프로젝트 전체에서 문자열 검색…",
    searchBtn: "검색",
    searching: "검색 중…",
    noMatches: "검색 결과가 없습니다.",
    selectProjectForExplorer: "프로젝트를 선택하면 파일 트리와 전체 문자열 검색을 사용할 수 있습니다.",
    sendToAgent: "에이전트에 전달",
    emptyFolder: "비어 있는 폴더입니다.",
  },
  en: {
    newTask: "New Task",
    splitView: "Split",
    checkpoint: "Checkpoint",
    preview: "Preview",
    explorer: "Files",
    history: "History",
    changes: "Changes",
    projects: "Projects",
    expandAll: "Expand all",
    collapseAll: "Collapse all",
    addFolder: "Add project folder",
    addFirstFolder: "+ Add First Project",
    noProjectsHint: "No projects yet. Add a folder to launch AI coding CLIs right away.",
    startNewTask: "Start a new task",
    reviewQueue: "To review",
    quickChat: "Quick Chat",
    quickChatDesc: "Ask without a project",
    quickPrompts: "Quick Prompts",
    addPrompt: "+ Add",
    noActiveTasks: "No running tasks yet. Launch an agent or terminal with one click.",
    secondaryPane: "Secondary Pane",
    closeSplit: "Close Split",
    pickSecondaryHint: "Choose a session to run side by side.",
    plainShell: "Shell",
    devServer: "Dev Server",
    merge: "Merge",
    cleanup: "Clean",
    statusBlocked: "Needs Input",
    statusWorking: "Working",
    statusDone: "Done",
    statusIdle: "Idle",
    changedFilesBadge: "changed",
    fileTree: "File Tree",
    textSearch: "Search",
    searchPlaceholder: "Search text across project…",
    searchBtn: "Find",
    searching: "Searching…",
    noMatches: "No matches found.",
    selectProjectForExplorer: "Select a project to browse files and search text across the workspace.",
    sendToAgent: "Send to agent",
    emptyFolder: "Empty folder.",
  },
} as const;

export type I18nKey = keyof typeof DICT.ko;

export function t(lang: UiLanguage, key: I18nKey): string {
  return DICT[lang][key];
}

export function statusLabel(lang: UiLanguage, status: AgentStatus): string {
  switch (status) {
    case "blocked":
      return t(lang, "statusBlocked");
    case "working":
      return t(lang, "statusWorking");
    case "done":
      return t(lang, "statusDone");
    default:
      return t(lang, "statusIdle");
  }
}

/** 사전에 넣기 애매한 한 번 쓰는 문구용: 화면 언어에 맞는 쪽을 고른다. */
export function tr(lang: UiLanguage, ko: string, en: string): string {
  return lang === "ko" ? ko : en;
}

const BUILTIN_TITLES: Record<string, Record<UiLanguage, string>> = {
  "일반 셸": { ko: "일반 셸", en: "Shell" },
  Shell: { ko: "일반 셸", en: "Shell" },
  터미널: { ko: "터미널", en: "Terminal" },
  Terminal: { ko: "터미널", en: "Terminal" },
};

/**
 * 세션 이름은 만들 때의 언어로 저장된다. 앱이 정한 기본 이름(일반 셸·터미널·"(리뷰)")은
 * 언어를 바꾸면 그 언어로 다시 보여 준다. 사용자가 정한 이름은 그대로 둔다.
 */
export function displaySessionTitle(lang: UiLanguage, title: string): string {
  const builtin = BUILTIN_TITLES[title];
  if (builtin) return builtin[lang];
  const review = /^(.*) \((?:리뷰|Review)\)$/.exec(title);
  if (review) return `${review[1]} (${lang === "ko" ? "리뷰" : "Review"})`;
  const handed = /^(.*) \((?:맡긴 일|handed over)\)$/.exec(title);
  if (handed) return `${handed[1]} (${lang === "ko" ? "맡긴 일" : "handed over"})`;
  return title;
}

const AUTO_LABELS: [RegExp, string][] = [
  [/^작업 체크포인트$/, "Work checkpoint"],
  [/^복구 전 자동 백업$/, "Automatic backup before restore"],
  [/^되돌리기 전 자동 백업: (.*)$/s, "Automatic backup before revert: $1"],
  [/^병합 전 자동 백업 \((.*)\)$/s, "Automatic backup before merge ($1)"],
  [/^작업 공간 정리 전 자동 백업 \((.*)\)$/s, "Automatic backup before deleting the workspace ($1)"],
];

/** Labels `git.rs` gives its own checkpoints are saved in Korean. A label the user typed stays. */
export function displayCheckpointLabel(lang: UiLanguage, label: string): string {
  if (lang === "ko") return label;
  const auto = AUTO_LABELS.find(([pattern]) => pattern.test(label));
  return auto ? label.replace(auto[0], auto[1]) : label;
}
