//! Finds where a name is defined and used, by its spelling and the words around it. Nothing is
//! compiled or indexed, so two functions with the same name can't be told apart: the screen then
//! shows every candidate instead of guessing.

use crate::files::{for_each_text_line, resolve_safe_path, MAX_LINE_CHARS};
use serde::Serialize;

const MAX_DEFINITIONS: usize = 50;
const MAX_USES: usize = 200;
const MAX_NAME_BYTES: usize = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SymbolKind {
    Definition,
    /// A variable inside a function: no other file can mean this one.
    Local,
    Use,
}

#[derive(Debug, Clone, Serialize)]
pub struct SymbolMatch {
    pub rel_path: String,
    pub line_number: usize,
    pub line_text: String,
    pub kind: SymbolKind,
}

#[derive(Debug, Default, Serialize)]
pub struct SymbolSearch {
    pub matches: Vec<SymbolMatch>,
    /// There are more uses than were returned.
    pub more: bool,
}

/// Files where a definition can be recognised. Elsewhere, as in documents, a name is only used.
const CODE: &[&str] = &[
    "ts", "tsx", "js", "jsx", "mjs", "cjs", "mts", "cts", "vue", "svelte", "rs", "py", "pyi", "go",
    "java", "kt", "kts", "cs", "c", "h", "cc", "cpp", "cxx", "hpp", "swift", "rb", "php", "dart",
    "scala", "sh", "bash", "zsh",
];
const SCRIPT: &[&str] = &["ts", "tsx", "js", "jsx", "mjs", "cjs", "mts", "cts", "vue", "svelte"];
/// Functions are written `Type name(…)`, without a word such as `function` in front.
const TYPE_FIRST: &[&str] = &["java", "cs", "c", "h", "cc", "cpp", "cxx", "hpp", "dart"];

const DEFINING: &[&str] = &[
    "function", "function*", "fn", "func", "fun", "def", "class", "interface", "type", "enum",
    "struct", "trait", "protocol", "record", "union", "typealias", "namespace", "module", "mod",
    "object", "macro_rules!", "#define",
];
const VARIABLE: &[&str] = &["const", "let", "var", "val", "static", "mut"];
const IMPORTING: &[&str] = &["import", "from", "use", "using", "require", "package", "#include"];
/// Words that come before a name without giving it a type.
const NOT_A_TYPE: &[&str] = &[
    "return", "new", "await", "throw", "else", "case", "in", "of", "yield", "typeof", "delete",
    "do", "goto", "not", "and", "or", "is", "as", "extends", "implements", "co_return", "co_await",
];

fn is_name_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_' || c == '$'
}

/// Byte positions where `name` stands on its own, not as a part of a longer name.
fn whole_words<'a>(line: &'a str, name: &'a str) -> impl Iterator<Item = usize> + 'a {
    line.match_indices(name).map(|(at, _)| at).filter(move |&at| {
        !line[..at].chars().next_back().is_some_and(is_name_char)
            && !line[at + name.len()..].chars().next().is_some_and(is_name_char)
    })
}

fn kind_at(line: &str, at: usize, name: &str, ext: &str) -> SymbolKind {
    let before = line[..at].trim();
    let after = line[at + name.len()..].trim_start();
    let first = before.split_whitespace().next().unwrap_or("");
    let last = before.split_whitespace().next_back().unwrap_or("");
    let comment = ["//", "/*", "*", "<!--"].iter().any(|c| before.starts_with(c))
        || (before.starts_with('#') && !before.starts_with("#define") && !before.starts_with("#["));
    // `export { a } from` and `export type { A }` pass a name on.
    let passes_on = before.contains('{') && (first == "export" || first == "import");
    if comment || passes_on || IMPORTING.contains(&first) {
        return SymbolKind::Use;
    }

    if DEFINING.contains(&last) {
        return SymbolKind::Definition;
    }
    // Go: `func (r *Repo) name(`. Ruby: `def self.name`.
    if (ext == "go" && before.starts_with("func (") && before.ends_with(')'))
        || (ext == "rb" && before == "def self.")
    {
        return SymbolKind::Definition;
    }
    if VARIABLE.contains(&last) {
        let indented = line.starts_with([' ', '\t']);
        let inside = indented && (SCRIPT.contains(&ext) || ext == "rs" || ext == "go");
        return if inside { SymbolKind::Local } else { SymbolKind::Definition };
    }
    if ext == "go" && before.is_empty() && after.starts_with(":=") {
        return SymbolKind::Local;
    }
    if matches!(ext, "py" | "pyi" | "rb") && before.is_empty() {
        let value = after.strip_prefix('=').is_some_and(|rest| !rest.starts_with(['=', '~', '>']));
        if value {
            let top = !line.starts_with([' ', '\t']);
            return if top { SymbolKind::Definition } else { SymbolKind::Local };
        }
    }

    // `  name(a: string) {` in a class, and `name() {` in a shell script.
    let body = after.starts_with('(') && after.trim_end().ends_with('{');
    if body && (SCRIPT.contains(&ext) || matches!(ext, "sh" | "bash" | "zsh" | "php")) {
        let modifiers = before.split_whitespace().all(|w| {
            matches!(w, "async" | "static" | "get" | "set" | "public" | "private" | "protected" | "override" | "readonly" | "*")
        });
        // `test("…", () => {` is a call that takes a function.
        if modifiers && !after.contains("=>") && !after.contains("function") {
            return SymbolKind::Definition;
        }
    }
    if TYPE_FIRST.contains(&ext) && after.starts_with('(') && !before.is_empty() {
        let typed = last.chars().next_back().is_some_and(|c| is_name_char(c) || matches!(c, '>' | ']' | '*' | '&'));
        let plain = !before.contains(['=', '(', '.', '"', ';']);
        if typed && plain && !NOT_A_TYPE.contains(&last) && !NOT_A_TYPE.contains(&first) {
            return SymbolKind::Definition;
        }
    }
    SymbolKind::Use
}

fn classify(line: &str, name: &str, ext: &str) -> Option<SymbolKind> {
    let code = CODE.contains(&ext);
    let mut found = None;
    for at in whole_words(line, name) {
        let kind = if code { kind_at(line, at, name, ext) } else { SymbolKind::Use };
        if kind != SymbolKind::Use {
            return Some(kind);
        }
        found = Some(kind);
    }
    found
}

fn find_symbol_sync(project_dir: String, name: String) -> Result<SymbolSearch, String> {
    if name.is_empty() || name.len() > MAX_NAME_BYTES || !name.chars().all(is_name_char) {
        return Ok(SymbolSearch::default());
    }
    let (root, _) = resolve_safe_path(&project_dir, None)?;
    let mut defined = Vec::new();
    let mut used = Vec::new();
    let mut more = false;
    for_each_text_line(&root, &mut |rel_path, line_number, line| {
        let ext = rel_path.rsplit('/').next().and_then(|n| n.rsplit_once('.')).map_or("", |(_, e)| e);
        let Some(kind) = classify(line, &name, ext) else { return };
        let (list, max) = match kind {
            SymbolKind::Use => (&mut used, MAX_USES),
            _ => (&mut defined, MAX_DEFINITIONS),
        };
        if list.len() >= max {
            more = true;
            return;
        }
        list.push(SymbolMatch {
            rel_path: rel_path.to_string(),
            line_number,
            line_text: line.trim().chars().take(MAX_LINE_CHARS).collect(),
            kind,
        });
    });
    defined.append(&mut used);
    Ok(SymbolSearch { matches: defined, more })
}

#[tauri::command]
pub async fn find_symbol(project_dir: String, name: String) -> Result<SymbolSearch, String> {
    tauri::async_runtime::spawn_blocking(move || find_symbol_sync(project_dir, name))
        .await
        .map_err(|e| format!("Task join error: {e}"))?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use SymbolKind::{Definition, Local, Use};

    #[test]
    fn tells_definitions_from_uses() {
        for (ext, line, expected) in [
            ("ts", "export function pay(total: number) {", Some(Definition)),
            ("ts", "export default async function pay() {", Some(Definition)),
            ("ts", "export const pay = (total: number) => total;", Some(Definition)),
            ("ts", "  const pay = usePay();", Some(Local)),
            ("ts", "  async pay(total: number): Promise<void> {", Some(Definition)),
            ("ts", "export type pay = string;", Some(Definition)),
            ("ts", "import { pay } from './pay';", Some(Use)),
            ("ts", "import type pay from './pay';", Some(Use)),
            ("ts", "export { type pay } from './pay';", Some(Use)),
            ("ts", "  pay(\"card\", () => {", Some(Use)),
            ("ts", "  if (pay(total)) {", Some(Use)),
            ("ts", "  return cart.pay(total);", Some(Use)),
            ("ts", "// the function pay is slow", Some(Use)),
            ("ts", "const payment = prepay(total);", None),
            ("ts", "const $pay = 1;", None),
            ("rs", "pub(crate) fn pay(total: u32) -> u32 {", Some(Definition)),
            ("rs", "    let mut pay = 0;", Some(Local)),
            ("rs", "use crate::cart::pay;", Some(Use)),
            ("rs", "macro_rules! pay {", Some(Definition)),
            ("py", "def pay(total):", Some(Definition)),
            ("py", "pay = 3", Some(Definition)),
            ("py", "pay == 3", Some(Use)),
            ("py", "# def pay", Some(Use)),
            ("go", "func (c *Cart) pay(total int) error {", Some(Definition)),
            ("go", "\tpay := c.total()", Some(Local)),
            ("java", "    public static List<String> pay(int total) {", Some(Definition)),
            ("java", "        return pay(total);", Some(Use)),
            ("java", "        int left = pay(total);", Some(Use)),
            ("kt", "    private fun pay(total: Int) = total", Some(Definition)),
            ("c", "static int *pay(int total);", Some(Definition)),
            ("rb", "  def self.pay(total)", Some(Definition)),
            ("sh", "pay() {", Some(Definition)),
            ("md", "The function pay adds the coupon.", Some(Use)),
        ] {
            assert_eq!(classify(line, "pay", ext), expected, "{ext}: {line}");
        }
        assert_eq!(classify("const 합계 = 1;", "합계", "ts"), Some(Definition));
        assert_eq!(classify("const 총합계 = 1;", "합계", "ts"), None);
    }

    #[test]
    fn puts_definitions_first_and_skips_ignored_folders() {
        let root = std::env::temp_dir().join(format!("reynr-symbols-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(root.join("node_modules/x")).unwrap();
        fs::create_dir_all(root.join("src")).unwrap();
        fs::write(root.join("node_modules/x/a.js"), "function pay() {}\n").unwrap();
        fs::write(root.join("src/a.ts"), "pay();\n".repeat(MAX_USES + 5)).unwrap();
        fs::write(root.join("src/z.ts"), "\r\nexport function pay() {\r\n}\r\n").unwrap();
        let dir = root.to_string_lossy().into_owned();

        let found = find_symbol_sync(dir.clone(), "pay".into()).unwrap();
        assert_eq!(found.matches.len(), MAX_USES + 1);
        assert!(found.more);
        let first = &found.matches[0];
        assert_eq!((first.rel_path.as_str(), first.line_number, first.kind), ("src/z.ts", 2, Definition));
        assert_eq!(first.line_text, "export function pay() {");

        assert!(find_symbol_sync(dir.clone(), "Pay".into()).unwrap().matches.is_empty());
        assert!(find_symbol_sync(dir, "pay()".into()).unwrap().matches.is_empty());
        let _ = fs::remove_dir_all(&root);
    }
}
