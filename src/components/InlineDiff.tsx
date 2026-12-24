import { unifiedMergeView } from "@codemirror/merge";
import { Compartment } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { useEffect, useRef, useState } from "react";
import { editorExtensions, loadLanguage } from "../lib/editor";
import { toEditorText } from "../lib/fileTabs";
import { tr } from "../lib/i18n";
import type { UiLanguage } from "../lib/settings";
import { getCheckpointFile } from "../lib/tauri";

/** What one recorded task changed in a file, in a single column. Read-only. */
export default function InlineDiff({
  lang,
  root,
  refName,
  path,
}: {
  lang: UiLanguage;
  root: string;
  refName: string;
  path: string;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [message, setMessage] = useState<string | null>(() => tr(lang, "불러오는 중…", "Loading…"));

  useEffect(() => {
    let view: EditorView | null = null;
    let alive = true;
    getCheckpointFile(root, refName, path)
      .then((file) => {
        const host = hostRef.current;
        if (!alive || !host) return;
        if (file.unsupported) {
          setMessage(tr(lang, "글자 파일이 아니거나 2MB가 넘어 비교할 수 없습니다.", "Binary or over 2 MB, so it can't be compared."));
          return;
        }
        setMessage(null);
        const language = new Compartment();
        view = new EditorView({
          parent: host,
          doc: toEditorText(file.content ?? "").text,
          extensions: [
            editorExtensions({ lang, eol: "lf", readOnly: true, onSave: () => {}, onLineClick: () => {}, onName: () => {} }),
            language.of([]),
            EditorView.lineWrapping,
            unifiedMergeView({
              original: toEditorText(file.before ?? "").text,
              mergeControls: false,
              collapseUnchanged: { margin: 2, minSize: 4 },
              diffConfig: { scanLimit: 1000, timeout: 400 },
            }),
          ],
        });
        requestAnimationFrame(() => alive && host.scrollIntoView({ block: "nearest" }));
        loadLanguage(path, language, () => (alive && view ? [view] : []));
      })
      .catch((err) => alive && setMessage(String(err)));
    return () => {
      alive = false;
      view?.destroy();
    };
  }, [lang, root, refName, path]);

  return (
    <div className="border-t border-hairline">
      {message && <p className="px-3.5 py-2 text-xs text-zinc-500">{message}</p>}
      <div ref={hostRef} className="reynr-editor reynr-inline-diff max-h-80 overflow-y-auto" />
    </div>
  );
}
