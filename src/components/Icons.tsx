import type { ReactNode } from "react";

interface IconProps {
  className?: string;
}

/** Crisp 14px inline SVG icons for projects, AI sessions, folders, and file types. */
/** 펼치기/접기 화살표. 회전으로 열림 상태를 보여 준다. */
export function ChevronIcon({ open = false, className = "w-3 h-3" }: IconProps & { open?: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      className={`${className} shrink-0 transition-transform duration-100 ${open ? "rotate-90" : ""}`}
      aria-hidden="true"
    >
      <path
        d="M6 3.5 10.5 8 6 12.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function FolderIcon({ open = false, isGit = false, className = "w-3.5 h-3.5" }: IconProps & { open?: boolean; isGit?: boolean }) {
  const color = isGit ? "text-blue-400" : "text-amber-400";
  if (open) {
    return (
      <svg viewBox="0 0 16 16" fill="none" className={`${className} ${color} shrink-0`} aria-hidden="true">
        <path
          d="M1.5 4.25C1.5 3.56 2.06 3 2.75 3H6.1l1.2 1.25h5.95c.69 0 1.25.56 1.25 1.25v.5H3.35c-.62 0-1.15.44-1.28 1.05L1.5 9.75V4.25Z"
          fill="currentColor"
          fillOpacity="0.35"
        />
        <path
          d="M2.25 7.25A1 1 0 0 1 3.22 6.5h10.8a.75.75 0 0 1 .73.92l-1.08 4.6a1.25 1.25 0 0 1-1.22.98H2.75A1.25 1.25 0 0 1 1.5 11.75V4.25C1.5 3.56 2.06 3 2.75 3H6.1l1.2 1.25h5.95c.69 0 1.25.56 1.25 1.25v1"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" fill="none" className={`${className} ${color} shrink-0`} aria-hidden="true">
      <path
        d="M2.75 3h3.35l1.2 1.25h5.95c.69 0 1.25.56 1.25 1.25v6.25c0 .69-.56 1.25-1.25 1.25H2.75c-.69 0-1.25-.56-1.25-1.25V4.25C1.5 3.56 2.06 3 2.75 3Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SessionKindIcon({
  command,
  title,
  hasWorktree = false,
  className = "w-3.5 h-3.5",
}: IconProps & { command?: string; title?: string; hasWorktree?: boolean }) {
  const cmd = (command ?? "").toLowerCase();
  const label = (title ?? "").toLowerCase();

  // Claude Code — warm terracotta/orange spark
  if (cmd.includes("claude") || label.includes("claude")) {
    return (
      <svg viewBox="0 0 16 16" fill="none" className={`${className} text-orange-400 shrink-0`} aria-hidden="true">
        <path
          d="M8 1.75v12.5M1.75 8h12.5M3.58 3.58l8.84 8.84M12.42 3.58l-8.84 8.84"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
        <circle cx="8" cy="8" r="2.1" fill="currentColor" />
      </svg>
    );
  }

  // Codex CLI — emerald hexagon / AI node
  if (cmd.includes("codex") || label.includes("codex")) {
    return (
      <svg viewBox="0 0 16 16" fill="none" className={`${className} text-emerald-400 shrink-0`} aria-hidden="true">
        <path
          d="M8 1.75 13.4 4.9v6.2L8 14.25 2.6 11.1V4.9L8 1.75Z"
          fill="currentColor"
          fillOpacity="0.2"
          stroke="currentColor"
          strokeWidth="1.25"
          strokeLinejoin="round"
        />
        <circle cx="8" cy="8" r="1.75" fill="currentColor" />
      </svg>
    );
  }

  // Dev server / preview session
  if (label.includes("서버") || label.includes("server") || label.includes("dev")) {
    return (
      <svg viewBox="0 0 16 16" fill="none" className={`${className} text-sky-400 shrink-0`} aria-hidden="true">
        <circle cx="8" cy="8" r="6" fill="currentColor" fillOpacity="0.16" stroke="currentColor" strokeWidth="1.25" />
        <path d="M6.6 5.5 10.6 8l-4 2.5v-5Z" fill="currentColor" />
      </svg>
    );
  }

  // Isolated Git Worktree session
  if (hasWorktree) {
    return (
      <svg viewBox="0 0 16 16" fill="none" className={`${className} text-violet-400 shrink-0`} aria-hidden="true">
        <circle cx="4.5" cy="3.75" r="1.5" stroke="currentColor" strokeWidth="1.25" />
        <circle cx="11.5" cy="5.25" r="1.5" stroke="currentColor" strokeWidth="1.25" />
        <circle cx="4.5" cy="12.25" r="1.5" stroke="currentColor" strokeWidth="1.25" />
        <path d="M4.5 5.25v5.5M11.5 6.75c0 2.5-7 1.5-7 4" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
      </svg>
    );
  }

  // Plain terminal / shell
  return (
    <svg viewBox="0 0 16 16" fill="none" className={`${className} text-zinc-400 shrink-0`} aria-hidden="true">
      <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2" fill="currentColor" fillOpacity="0.12" stroke="currentColor" strokeWidth="1.2" />
      <path d="M4.5 6.25 6.75 8 4.5 9.75M8.25 9.75h3" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

interface FileVisual {
  color: string;
  glyph: ReactNode;
}

function resolveFileVisual(filename: string): FileVisual {
  const lower = filename.toLowerCase();
  const ext = lower.includes(".") ? lower.slice(lower.lastIndexOf(".") + 1) : "";

  if (lower.startsWith(".env")) {
    return {
      color: "text-emerald-400",
      glyph: (
        <>
          <rect x="4" y="7" width="8" height="6" rx="1.2" stroke="currentColor" strokeWidth="1.2" />
          <path d="M5.75 7V5.5a2.25 2.25 0 0 1 4.5 0V7" stroke="currentColor" strokeWidth="1.2" />
        </>
      ),
    };
  }

  if (lower === "dockerfile" || lower.startsWith("docker-compose")) {
    return {
      color: "text-sky-400",
      glyph: (
        <path
          d="M2.5 8.5h11c-.2 2.4-2 4-4.7 4H6c-2.2 0-3.5-1.5-3.5-4Zm2-2h2v2h-2v-2Zm2.5 0h2v2H7v-2Zm2.5 0h2v2h-2v-2ZM7 4.2h2v2H7v-2Z"
          stroke="currentColor"
          strokeWidth="1.1"
          strokeLinejoin="round"
        />
      ),
    };
  }

  if (lower === ".gitignore" || lower === ".gitattributes") {
    return {
      color: "text-orange-400",
      glyph: (
        <>
          <circle cx="5" cy="4.2" r="1.3" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="11" cy="5.5" r="1.3" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="5" cy="11.8" r="1.3" stroke="currentColor" strokeWidth="1.2" />
          <path d="M5 5.5v5M11 6.8c0 2-6 1.5-6 3.7" stroke="currentColor" strokeWidth="1.2" />
        </>
      ),
    };
  }

  // Code files colored by language
  const codeColorByExt: Record<string, string> = {
    ts: "text-blue-400",
    tsx: "text-sky-400",
    js: "text-amber-300",
    jsx: "text-amber-300",
    mjs: "text-amber-300",
    cjs: "text-amber-300",
    rs: "text-orange-400",
    py: "text-yellow-400",
    go: "text-cyan-400",
    java: "text-rose-400",
    kt: "text-violet-400",
    swift: "text-orange-400",
    rb: "text-rose-400",
    c: "text-blue-300",
    cpp: "text-blue-300",
    h: "text-blue-300",
    sh: "text-emerald-400",
    zsh: "text-emerald-400",
    bash: "text-emerald-400",
  };
  if (ext in codeColorByExt) {
    return {
      color: codeColorByExt[ext],
      glyph: (
        <path
          d="M5.5 5 2.5 8l3 3M10.5 5l3 3-3 3M9 3.75 7 12.25"
          stroke="currentColor"
          strokeWidth="1.25"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ),
    };
  }

  // Structured data / config
  if (["json", "yaml", "yml", "toml", "xml", "ini", "lock"].includes(ext)) {
    return {
      color: "text-amber-400",
      glyph: (
        <path
          d="M5.75 3.25c-1 0-1.5.5-1.5 1.5v1.75c0 .75-.5 1.25-1.25 1.5.75.25 1.25.75 1.25 1.5v1.75c0 1 .5 1.5 1.5 1.5M10.25 3.25c1 0 1.5.5 1.5 1.5v1.75c0 .75.5 1.25 1.25 1.5-.75.25-1.25.75-1.25 1.5v1.75c0 1-.5 1.5-1.5 1.5"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ),
    };
  }

  // Styles & markup
  if (["css", "scss", "sass", "less", "html", "htm"].includes(ext)) {
    return {
      color: ext.startsWith("htm") ? "text-orange-400" : "text-sky-400",
      glyph: (
        <path
          d="M3.5 4.25h9l-.9 7.5L8 13l-3.6-1.25-.9-7.5Zm2.25 2.75h4.5m-4.2 2.25h3.9"
          stroke="currentColor"
          strokeWidth="1.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ),
    };
  }

  // Images
  if (["png", "jpg", "jpeg", "gif", "webp", "svg", "ico", "icns"].includes(ext)) {
    return {
      color: "text-fuchsia-400",
      glyph: (
        <>
          <rect x="2.25" y="3" width="11.5" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="5.75" cy="6.25" r="1" fill="currentColor" />
          <path d="m3.25 11.25 3-3 2.25 2 2-1.75 2.25 2.75" stroke="currentColor" strokeWidth="1.15" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ),
    };
  }

  // Markdown & docs
  if (["md", "mdx", "txt", "rst"].includes(ext)) {
    return {
      color: "text-zinc-300",
      glyph: (
        <>
          <path d="M3.5 2.5h6l3 3v8a1 1 0 0 1-1 1h-8a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M5.25 7.5h5.5M5.25 10h4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
        </>
      ),
    };
  }

  // Default file icon
  return {
    color: "text-zinc-400",
    glyph: (
      <path
        d="M3.75 2.5h5.5l3 3v8a1 1 0 0 1-1 1h-7.5a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1Z"
        fill="currentColor"
        fillOpacity="0.1"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    ),
  };
}

export function FileTypeIcon({ filename, className = "w-3.5 h-3.5" }: IconProps & { filename: string }) {
  const { color, glyph } = resolveFileVisual(filename);
  return (
    <svg viewBox="0 0 16 16" fill="none" className={`${className} ${color} shrink-0`} aria-hidden="true">
      {glyph}
    </svg>
  );
}
