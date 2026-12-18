import type { UiLanguage } from "./settings";

const DICT = {
  ko: {
    newTask: "+ 새 작업",
    splitView: "◫ 2분할",
    checkpoint: "⚑ 체크포인트",
    preview: "🌐 미리보기",
    changesAndCheckpoints: "Δ 변경·체크포인트",
    projects: "프로젝트",
    addFolder: "+ 폴더 추가",
    addFirstFolder: "+ 첫 프로젝트 폴더 추가",
    noProjectsHint: "등록된 프로젝트가 없습니다. 폴더를 추가해 AI 코딩 CLI를 바로 시작해 보세요.",
    startNewTask: "+ 새 작업 시작",
    detectedTools: "감지된 도구",
    openKitroom: "⚙ Kitroom에서 설정 관리",
    waitingAgents: "확인 기다리는 에이전트",
    quickPrompts: "⚡ 빠른 지시",
    addPrompt: "+ 추가",
    noActiveTasks: "아직 실행 중인 작업이 없습니다. 버튼 하나로 에이전트나 터미널을 시작하세요.",
    statusBlocked: "확인 필요",
    statusWorking: "작업 중",
    statusDone: "완료",
    statusIdle: "대기",
  },
  en: {
    newTask: "+ New Task",
    splitView: "◫ Split",
    checkpoint: "⚑ Checkpoint",
    preview: "🌐 Preview",
    changesAndCheckpoints: "Δ Changes & Snapshots",
    projects: "Projects",
    addFolder: "+ Add Folder",
    addFirstFolder: "+ Add First Project",
    noProjectsHint: "No projects yet. Add a folder to launch AI coding CLIs right away.",
    startNewTask: "+ Start New Task",
    detectedTools: "Detected CLIs",
    openKitroom: "⚙ Manage in Kitroom",
    waitingAgents: "Agents waiting for input",
    quickPrompts: "⚡ Quick Prompts",
    addPrompt: "+ Add",
    noActiveTasks: "No running tasks yet. Launch an agent or terminal with one click.",
    statusBlocked: "Needs Input",
    statusWorking: "Working",
    statusDone: "Done",
    statusIdle: "Idle",
  },
} as const;

export type I18nKey = keyof typeof DICT.ko;

export function t(lang: UiLanguage, key: I18nKey): string {
  return DICT[lang][key];
}
