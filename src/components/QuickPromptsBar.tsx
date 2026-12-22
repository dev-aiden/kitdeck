import { useState } from "react";
import { ChevronIcon, LineIcon } from "./Icons";
import { t } from "../lib/i18n";
import type { QuickPrompt } from "../lib/prompts";
import type { UiLanguage } from "../lib/settings";

export interface QuickPromptsBarProps {
  lang?: UiLanguage;
  prompts: QuickPrompt[];
  disabled?: boolean;
  onSendPrompt: (prompt: string) => void;
  onAddPrompt: (label: string, prompt: string) => void;
  onRemovePrompt: (id: string) => void;
}

const EN_LABELS: Record<string, { label: string; prompt: string }> = {
  "qp-test": {
    label: "Run tests",
    prompt: "Run the full test suite and explain any failures with a fix.",
  },
  "qp-fix-build": {
    label: "Fix build",
    prompt: "Run the build, fix any errors, and verify it passes cleanly.",
  },
  "qp-summary": {
    label: "Summarize",
    prompt: "Summarize the files changed and key updates in 3-5 concise bullets.",
  },
  "qp-commit-msg": {
    label: "Commit msg",
    prompt: "Suggest a clean commit message based on the current git diff.",
  },
  "qp-diagram": {
    label: "Draw it",
    prompt:
      "Explain the flow and structure of what we just covered as a Mermaid diagram. Put it in a ```mermaid code block and group related parts with subgraph.",
  },
  "qp-review": {
    label: "Check bugs",
    prompt: "Review the current changes for potential bugs or missed edge cases.",
  },
};

export function QuickPromptsBar({
  lang = "ko",
  prompts,
  disabled = false,
  onSendPrompt,
  onAddPrompt,
  onRemovePrompt,
}: QuickPromptsBarProps) {
  const isKo = lang === "ko";
  const [collapsed, setCollapsed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [newPrompt, setNewPrompt] = useState("");

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newLabel.trim();
    const prompt = newPrompt.trim();
    if (!label || !prompt) return;
    onAddPrompt(label, prompt);
    setNewLabel("");
    setNewPrompt("");
    setAdding(false);
  };

  return (
    <div className="text-zinc-100 shrink-0 border-t border-hairline px-2 py-1.5 text-xs">
      <div className="flex items-center gap-0.5 overflow-x-auto [scrollbar-width:none]">
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-200 shrink-0 px-1 py-0.5 rounded hover:bg-zinc-800 transition"
          title={
            collapsed
              ? isKo
                ? "빠른 지시 펼치기"
                : "Expand quick prompts"
              : isKo
                ? "빠른 지시 접기"
                : "Collapse quick prompts"
          }
        >
          {t(lang, "quickPrompts")}
          <ChevronIcon open={!collapsed} />
        </button>

        {!collapsed && (
          <>
            {prompts.map((item) => {
              const displayLabel = !isKo && !item.custom && EN_LABELS[item.id] ? EN_LABELS[item.id].label : item.label;
              const displayPrompt = !isKo && !item.custom && EN_LABELS[item.id] ? EN_LABELS[item.id].prompt : item.prompt;
              return (
                <div
                  key={item.id}
                  className="flex items-center rounded-lg hover:bg-zinc-800 overflow-hidden shrink-0 transition"
                >
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onSendPrompt(displayPrompt)}
                    className="px-2 py-1 text-xs text-zinc-400 hover:text-zinc-100 disabled:opacity-40 transition"
                    title={displayPrompt}
                  >
                    {displayLabel}
                  </button>
                  {item.custom && (
                    <button
                      type="button"
                      onClick={() => onRemovePrompt(item.id)}
                      className="px-1 py-0.5 text-zinc-500 hover:text-rose-400"
                      title={isKo ? "커스텀 지시 삭제" : "Delete custom prompt"}
                    >
                      <LineIcon name="close" />
                    </button>
                  )}
                </div>
              );
            })}
            <button
              type="button"
              onClick={() => setAdding((v) => !v)}
              className="px-2 py-1 rounded-lg text-xs text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 shrink-0 transition"
              title={isKo ? "자주 쓰는 지시 추가" : "Add custom quick prompt"}
            >
              {t(lang, "addPrompt")}
            </button>
          </>
        )}
      </div>

      {!collapsed && adding && (
        <form onSubmit={handleAdd} className="mt-1.5 flex items-center gap-1.5">
          <input
            type="text"
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder={isKo ? "버튼 이름 (예: 문서 정리)" : "Label (e.g. Update docs)"}
            className="w-36 px-2 py-1 rounded bg-zinc-950 border border-zinc-700 text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
          />
          <input
            type="text"
            value={newPrompt}
            onChange={(e) => setNewPrompt(e.target.value)}
            placeholder={isKo ? "에이전트에게 보낼 지시 문구 입력…" : "Prompt text to send to agent…"}
            className="flex-1 min-w-0 px-2 py-1 rounded bg-zinc-950 border border-zinc-700 text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            disabled={!newLabel.trim() || !newPrompt.trim()}
            className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-[11px] font-medium text-white shrink-0"
          >
            {isKo ? "저장" : "Save"}
          </button>
          <button
            type="button"
            onClick={() => setAdding(false)}
            className="px-2 py-1 rounded border border-zinc-700 text-[11px] text-zinc-400 hover:text-zinc-200 shrink-0"
          >
            {isKo ? "취소" : "Cancel"}
          </button>
        </form>
      )}
    </div>
  );
}
