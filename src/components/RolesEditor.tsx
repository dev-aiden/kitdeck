import { useEffect, useState } from "react";
import { LineIcon, SessionKindIcon } from "./Icons";
import { AGENT_CLIS, type CliId } from "../lib/clis";
import { tr } from "../lib/i18n";
import { CLAUDE_MODELS, EFFORTS, isModelName, REVIEW_ROLE, roleSummary, type Role } from "../lib/roles";
import type { UiLanguage } from "../lib/settings";
import { cliModels, type CliModel, type DetectedCli } from "../lib/tauri";

const OTHER = "\0other";

/** Which CLI and model does which kind of work. */
export function RolesEditor({
  lang,
  roles,
  clis,
  onChange,
}: {
  lang: UiLanguage;
  roles: Role[];
  clis: DetectedCli[];
  onChange: (roles: Role[] | null) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const update = (role: Role) => onChange(roles.map((r) => (r.id === role.id ? role : r)));
  return (
    <div className="space-y-1">
      {roles.map((role) => {
        const missing = !clis.some((c) => c.id === role.cli && c.installed);
        return (
          <div key={role.id} className={open === role.id ? "rounded-lg bg-zinc-800/50" : ""}>
            <button
              type="button"
              aria-expanded={open === role.id}
              onClick={() => setOpen(open === role.id ? null : role.id)}
              className="w-full h-9 px-2.5 rounded-lg flex items-center gap-3 text-left hover:bg-zinc-800/50 transition"
            >
              <SessionKindIcon command={role.cli} className="w-4 h-4" />
              <span className="shrink-0 text-zinc-100">{role.name || tr(lang, "이름 없음", "No name")}</span>
              <span className="flex-1 min-w-0 truncate text-right text-xs text-zinc-400">
                {missing ? tr(lang, "설치되지 않음", "Not installed") : roleSummary(role)}
              </span>
            </button>
            {open === role.id && (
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
      <div className="px-2.5 flex items-center justify-between text-xs text-zinc-400">
        <button
          type="button"
          onClick={() => {
            const id = `role-${Date.now()}`;
            onChange([...roles, { id, name: tr(lang, "새 역할", "New role"), cli: roles[0]?.cli ?? "claude", model: "", effort: "" }]);
            setOpen(id);
          }}
          className="h-8 hover:text-zinc-100 transition"
        >
          {tr(lang, "+ 역할 추가", "+ Add a role")}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(null);
            onChange(null);
          }}
          className="h-8 hover:text-zinc-100 transition"
        >
          {tr(lang, "처음 값으로", "Reset")}
        </button>
      </div>
    </div>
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
  const label = "w-16 shrink-0 text-xs text-zinc-400";
  const byDefault = tr(lang, "CLI 기본값", "CLI default");
  return (
    <div className="px-2.5 pt-1 pb-2.5 space-y-2">
      <label className="flex items-center gap-2">
        <span className={label}>{tr(lang, "이름", "Name")}</span>
        <input
          value={role.name}
          maxLength={24}
          onChange={(e) => onChange({ ...role, name: e.target.value })}
          className="reynr-input flex-1 min-w-0"
        />
      </label>
      <label className="flex items-center gap-2">
        <span className={label}>CLI</span>
        <select
          value={role.cli}
          onChange={(e) => {
            setTyping(false);
            onChange({ ...role, cli: e.target.value as CliId, model: "", effort: "" });
          }}
          className="reynr-input flex-1 min-w-0"
        >
          {AGENT_CLIS.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <div className="flex items-center gap-2">
        <span className={label}>{tr(lang, "모델", "Model")}</span>
        <select
          aria-label={tr(lang, "모델", "Model")}
          value={typing ? OTHER : role.model}
          onChange={(e) => {
            const other = e.target.value === OTHER;
            setTyping(other);
            if (!other) onChange({ ...role, model: e.target.value, effort: "" });
          }}
          className="reynr-input flex-1 min-w-0"
        >
          <option value="">{byDefault}</option>
          {role.model && !known.includes(role.model) && <option value={role.model}>{role.model}</option>}
          {known.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
          <option value={OTHER}>{tr(lang, "직접 입력…", "Type a name…")}</option>
        </select>
      </div>
      {typing && (
        <div className="pl-[72px] space-y-1">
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
        <select
          value={role.effort}
          onChange={(e) => onChange({ ...role, effort: e.target.value })}
          className="reynr-input flex-1 min-w-0"
        >
          <option value="">{byDefault}</option>
          {role.effort && !efforts.includes(role.effort) && <option value={role.effort}>{role.effort}</option>}
          {efforts.map((e) => (
            <option key={e} value={e}>
              {e}
            </option>
          ))}
        </select>
      </label>
      {onRemove && (
        <div className="flex justify-end">
          <button type="button" onClick={onRemove} className="reynr-icon-btn text-xs" aria-label={tr(lang, `${role.name} 삭제`, `Delete ${role.name}`)}>
            <LineIcon name="close" />
            {tr(lang, "삭제", "Delete")}
          </button>
        </div>
      )}
    </div>
  );
}
