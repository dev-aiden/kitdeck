import { useEffect, useState, type ComponentProps } from "react";
import { LineIcon, SessionKindIcon } from "./Icons";
import { AGENT_CLIS } from "../lib/clis";
import { tr } from "../lib/i18n";
import { CLAUDE_MODELS, EFFORTS, isModelName, REVIEW_ROLE, roleSummary, type Role } from "../lib/roles";
import type { UiLanguage } from "../lib/settings";
import { cliModels, type CliModel, type DetectedCli } from "../lib/tauri";
import { useDialog } from "../lib/useDialog";

const OTHER = "\0other";

/** Which CLI and model does which kind of work. */
export function RolesDialog({
  lang,
  roles,
  own,
  clis,
  onChange,
  onClose,
}: {
  lang: UiLanguage;
  roles: Role[];
  /** The user changed something. */
  own: boolean;
  clis: DetectedCli[];
  /** Null goes back to the defaults. */
  onChange: (roles: Role[] | null) => void;
  onClose: () => void;
}) {
  const overlay = useDialog(true, onClose);
  const [open, setOpen] = useState<string | null>(null);
  const update = (role: Role) => onChange(roles.map((r) => (r.id === role.id ? role : r)));
  const title = tr(lang, "역할별 모델", "Models by role");
  return (
    <div
      ref={overlay}
      className="reynr-overlay fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="reynr-dialog w-full max-w-md"
      >
        <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-3">
          <div>
            <h2>{title}</h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              {tr(
                lang,
                "일의 종류마다 쓸 AI를 정합니다. 새로 시작하는 작업부터 적용됩니다.",
                "Choose the AI for each kind of work. Applies to new tasks."
              )}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label={tr(lang, "닫기", "Close")} className="reynr-icon-btn">
            <LineIcon name="close" />
          </button>
        </div>

        <div className="px-2.5 pb-3 space-y-0.5 max-h-[calc(100vh-12rem)] overflow-y-auto">
          {roles.map((role) => {
            const missing = !clis.some((c) => c.id === role.cli && c.installed);
            const on = open === role.id;
            return (
              <div key={role.id} className={on ? "rounded-lg bg-zinc-800/50" : ""}>
                <button
                  type="button"
                  aria-expanded={on}
                  onClick={() => setOpen(on ? null : role.id)}
                  className="w-full px-2.5 py-2 rounded-lg flex items-center gap-3 text-left hover:bg-zinc-800/50 transition"
                >
                  <SessionKindIcon command={role.cli} className="w-4 h-4" />
                  <span className="flex-1 min-w-0">
                    <span className="block truncate text-[13px] font-medium text-zinc-100">
                      {role.name.trim() || tr(lang, "이름 없음", "No name")}
                    </span>
                    <span className="block truncate text-xs text-zinc-400">
                      {roleSummary(role)}
                      {missing && ` · ${tr(lang, "설치되지 않음", "Not installed")}`}
                    </span>
                  </span>
                  <Chevron className={`w-3.5 h-3.5 text-zinc-400 transition-transform ${on ? "rotate-180" : ""}`} />
                </button>
                {on && (
                  <RoleFields
                    lang={lang}
                    role={role}
                    onChange={update}
                    onRemove={
                      role.id === REVIEW_ROLE
                        ? null
                        : () => {
                            setOpen(null);
                            onChange(roles.filter((r) => r.id !== role.id));
                          }
                    }
                  />
                )}
              </div>
            );
          })}
        </div>

        <div className="px-5 py-3 border-t border-hairline flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              const id = `role-${Date.now()}`;
              onChange([...roles, { id, name: tr(lang, "새 역할", "New role"), cli: roles[0]?.cli ?? "claude", model: "", effort: "" }]);
              setOpen(id);
            }}
            className="reynr-btn-soft"
          >
            {tr(lang, "역할 추가", "Add a role")}
          </button>
          <button
            type="button"
            disabled={!own}
            onClick={() => {
              setOpen(null);
              onChange(null);
            }}
            className="reynr-btn"
          >
            {tr(lang, "모두 기본값으로", "Reset all")}
          </button>
        </div>
      </div>
    </div>
  );
}

function Chevron({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <path d="M4.5 6.25 8 9.75l3.5-3.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A select that looks the same on macOS and Windows. */
function Select(props: ComponentProps<"select">) {
  return (
    <span className="relative flex-1 min-w-0">
      <select {...props} className="reynr-input w-full appearance-none pr-8 cursor-pointer" />
      <Chevron className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-zinc-400" />
    </span>
  );
}

function RoleFields({
  lang,
  role,
  onChange,
  onRemove,
}: {
  lang: UiLanguage;
  role: Role;
  onChange: (role: Role) => void;
  onRemove: (() => void) | null;
}) {
  const [listed, setListed] = useState<CliModel[]>([]);
  useEffect(() => {
    let stale = false;
    setListed([]);
    void cliModels(role.cli).then((m) => !stale && setListed(m));
    return () => {
      stale = true;
    };
  }, [role.cli]);
  const known = role.cli === "claude" ? CLAUDE_MODELS : listed.map((m) => m.id);
  const [typing, setTyping] = useState(false);
  const levels = listed.find((m) => m.id === role.model)?.efforts ?? [];
  const efforts = levels.length > 0 ? levels : EFFORTS;
  const label = "w-14 shrink-0 text-xs text-zinc-400";
  const byDefault = tr(lang, "CLI 기본값", "CLI default");
  return (
    <div className="pl-[38px] pr-2.5 pt-1 pb-3 space-y-2">
      <label className="flex items-center gap-2">
        <span className={label}>{tr(lang, "이름", "Name")}</span>
        <input
          value={role.name}
          maxLength={24}
          onChange={(e) => onChange({ ...role, name: e.target.value })}
          className="reynr-input flex-1 min-w-0"
        />
      </label>
      <div className="flex items-center gap-2">
        <span className={label}>CLI</span>
        <div className="reynr-segment flex-1" role="group" aria-label="CLI">
          {AGENT_CLIS.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={role.cli === c.id}
              onClick={() => {
                if (role.cli === c.id) return;
                setTyping(false);
                onChange({ ...role, cli: c.id, model: "", effort: "" });
              }}
              className="flex-1"
            >
              {c.name.replace(/ (Code|CLI)$/, "")}
            </button>
          ))}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <span className={label}>{tr(lang, "모델", "Model")}</span>
        <Select
          aria-label={tr(lang, "모델", "Model")}
          value={typing ? OTHER : role.model}
          onChange={(e) => {
            const other = e.target.value === OTHER;
            setTyping(other);
            if (!other) onChange({ ...role, model: e.target.value, effort: "" });
          }}
        >
          <option value="">{byDefault}</option>
          {role.model && !known.includes(role.model) && <option value={role.model}>{role.model}</option>}
          {known.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
          <option value={OTHER}>{tr(lang, "직접 입력…", "Type a name…")}</option>
        </Select>
      </div>
      {typing && (
        <div className="pl-16 space-y-1">
          <input
            autoFocus
            value={role.model}
            onChange={(e) => onChange({ ...role, model: e.target.value.trim() })}
            aria-label={tr(lang, "모델 이름", "Model name")}
            placeholder={tr(lang, "모델 이름", "Model name")}
            className="reynr-input w-full font-mono"
          />
          {!isModelName(role.model) && (
            <p className="text-xs text-rose-300">
              {tr(lang, "모델 이름에 쓸 수 없는 글자가 있습니다.", "This can't be a model name.")}
            </p>
          )}
        </div>
      )}
      <label className="flex items-center gap-2">
        <span className={label}>{tr(lang, "생각 깊이", "Effort")}</span>
        <Select
          value={role.effort}
          onChange={(e) => onChange({ ...role, effort: e.target.value })}
        >
          <option value="">{byDefault}</option>
          {role.effort && !efforts.includes(role.effort) && <option value={role.effort}>{role.effort}</option>}
          {efforts.map((e) => (
            <option key={e} value={e}>
              {e}
            </option>
          ))}
        </Select>
      </label>
      {onRemove && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onRemove}
            className="h-7 px-2 rounded-md text-xs text-rose-300 hover:bg-rose-950 transition"
            aria-label={tr(lang, `${role.name} 삭제`, `Delete ${role.name}`)}
          >
            {tr(lang, "역할 삭제", "Delete role")}
          </button>
        </div>
      )}
    </div>
  );
}
