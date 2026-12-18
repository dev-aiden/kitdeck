import { useState } from "react";
import type { QuickPrompt } from "../lib/prompts";

export interface QuickPromptsBarProps {
  prompts: QuickPrompt[];
  disabled?: boolean;
  onSendPrompt: (prompt: string) => void;
  onAddPrompt: (label: string, prompt: string) => void;
  onRemovePrompt: (id: string) => void;
}

export function QuickPromptsBar({
  prompts,
  disabled = false,
  onSendPrompt,
  onAddPrompt,
  onRemovePrompt,
}: QuickPromptsBarProps) {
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
    <div className="shrink-0 border-t border-zinc-800 bg-zinc-900/80 px-2.5 py-1.5 text-xs">
      <div className="flex items-center gap-1.5 overflow-x-auto">
        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          className="text-[11px] text-zinc-400 hover:text-zinc-200 shrink-0 px-1 py-0.5 rounded hover:bg-zinc-800 transition"
          title={collapsed ? "빠른 지시 펼치기" : "빠른 지시 접기"}
        >
          ⚡ 빠른 지시 {collapsed ? "▸" : "▾"}
        </button>

        {!collapsed && (
          <>
            {prompts.map((item) => (
              <div
                key={item.id}
                className="flex items-center rounded-md border border-zinc-700/80 bg-zinc-950 hover:border-blue-500/80 overflow-hidden shrink-0 transition"
              >
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onSendPrompt(item.prompt)}
                  className="px-2 py-0.5 text-[11px] text-zinc-200 hover:text-white disabled:opacity-40 transition"
                  title={item.prompt}
                >
                  {item.label}
                </button>
                {item.custom && (
                  <button
                    type="button"
                    onClick={() => onRemovePrompt(item.id)}
                    className="px-1 py-0.5 text-[10px] text-zinc-500 hover:text-rose-400 border-l border-zinc-800"
                    title="커스텀 지시 삭제"
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}
            <button
              type="button"
              onClick={() => setAdding((v) => !v)}
              className="px-2 py-0.5 rounded-md border border-dashed border-zinc-700 text-[11px] text-zinc-400 hover:text-zinc-200 hover:border-zinc-500 shrink-0 transition"
              title="자주 쓰는 지시 추가"
            >
              + 추가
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
            placeholder="버튼 이름 (예: 문서 정리)"
            className="w-36 px-2 py-1 rounded bg-zinc-950 border border-zinc-700 text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
          />
          <input
            type="text"
            value={newPrompt}
            onChange={(e) => setNewPrompt(e.target.value)}
            placeholder="에이전트에게 보낼 지시 문구 입력…"
            className="flex-1 min-w-0 px-2 py-1 rounded bg-zinc-950 border border-zinc-700 text-[11px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            disabled={!newLabel.trim() || !newPrompt.trim()}
            className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-[11px] font-medium text-white shrink-0"
          >
            저장
          </button>
          <button
            type="button"
            onClick={() => setAdding(false)}
            className="px-2 py-1 rounded border border-zinc-700 text-[11px] text-zinc-400 hover:text-zinc-200 shrink-0"
          >
            취소
          </button>
        </form>
      )}
    </div>
  );
}
