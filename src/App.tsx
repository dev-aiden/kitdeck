import { useEffect, useState } from "react";
import { detectClis, type DetectedCli } from "./lib/tauri";

export default function App() {
  const [clis, setClis] = useState<DetectedCli[]>([]);
  const [splitOpen, setSplitOpen] = useState(false);
  const [rightOpen, setRightOpen] = useState(true);

  useEffect(() => {
    detectClis()
      .then(setClis)
      .catch(() => setClis([]));
  }, []);

  return (
    <div className="h-full flex flex-col bg-zinc-950 text-zinc-100">
      {/* Top Bar */}
      <header className="h-11 shrink-0 border-b border-zinc-800 bg-zinc-900/80 px-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="w-6 h-6 rounded-md bg-blue-600 text-white font-bold text-xs flex items-center justify-center">
            K
          </div>
          <span className="text-sm font-semibold tracking-tight">Kitdeck</span>
          <span className="text-xs text-zinc-400 px-1.5 py-0.5 rounded bg-zinc-800">v0.1.0-alpha</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSplitOpen((v) => !v)}
            className={`px-2.5 py-1 rounded-md border text-xs transition ${
              splitOpen
                ? "border-blue-500 text-blue-400 bg-blue-950/40"
                : "border-zinc-700 text-zinc-300 hover:border-zinc-500"
            }`}
          >
            ◫ 2분할
          </button>
          <button
            type="button"
            onClick={() => setRightOpen((v) => !v)}
            className="px-2.5 py-1 rounded-md border border-zinc-700 text-zinc-300 hover:border-zinc-500 text-xs transition"
          >
            Δ 변경·체크포인트
          </button>
        </div>
      </header>

      {/* 3-Panel Body */}
      <div className="flex-1 flex min-h-0">
        {/* Left Sidebar: Projects & Agent Cards */}
        <aside className="w-60 shrink-0 border-r border-zinc-800 bg-zinc-900/50 flex flex-col justify-between p-3">
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">프로젝트</span>
              <button type="button" className="text-xs text-blue-400 hover:underline">
                + 폴더 추가
              </button>
            </div>
            <p className="text-xs text-zinc-500 leading-relaxed">
              프로젝트 폴더를 추가하면 Claude Code, Codex CLI, Dev 서버를 버튼 하나로 띄워 병렬로 작업할 수 있습니다.
            </p>
          </div>

          <div className="pt-3 border-t border-zinc-800 space-y-2">
            <div className="text-xs text-zinc-400">감지된 도구</div>
            <div className="flex flex-wrap gap-1.5">
              {clis.map((cli) => (
                <span
                  key={cli.id}
                  className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-xs"
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${cli.installed ? "bg-emerald-400" : "bg-zinc-500"}`} />
                  {cli.name}
                </span>
              ))}
            </div>
          </div>
        </aside>

        {/* Center Terminal Workspace */}
        <main className={`flex-1 grid min-w-0 min-h-0 divide-x divide-zinc-800 ${splitOpen ? "grid-cols-2" : "grid-cols-1"}`}>
          <section className="flex items-center justify-center p-6 text-center">
            <div className="max-w-sm space-y-2">
              <h1 className="text-base font-semibold">Kitdeck 초기 스캐폴딩 완료</h1>
              <p className="text-xs text-zinc-400 leading-relaxed">
                다음 단계에서 <code className="text-zinc-200">xterm.js</code> + <code className="text-zinc-200">portable-pty</code> 터미널 세션과{" "}
                <code className="text-zinc-200">OSC 7501</code> 에이전트 상태 감지를 연결합니다.
              </p>
            </div>
          </section>
          {splitOpen && (
            <section className="flex items-center justify-center p-6 text-center text-xs text-zinc-500">
              보조 분할 터미널 영역 (Dev 서버 / 보조 에이전트)
            </section>
          )}
        </main>

        {/* Right Safety Panel */}
        {rightOpen && (
          <aside className="w-72 shrink-0 border-l border-zinc-800 bg-zinc-900/50 p-3 flex flex-col justify-between">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-zinc-300">변경 파일 & Git 체크포인트</div>
              <p className="text-xs text-zinc-500 leading-relaxed">
                프로젝트를 선택하면 실시간 <code className="text-zinc-300">git status</code>, 간단 Diff, 원클릭 체크포인트 복구가 여기에 표시됩니다.
              </p>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
