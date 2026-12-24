use base64::Engine as _;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AgentStatus {
    Working,
    Blocked,
    Done,
    Idle,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StatusSource {
    Osc,
    Heuristic,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StatusUpdate {
    pub status: AgentStatus,
    pub message: Option<String>,
    pub source: StatusSource,
}

/// Answer to a program's `OSC 7501 ; ?` query. Claude Code and other CLIs only report
/// their status after the terminal confirms support this way.
pub const OSC_7501_REPLY: &str = "\x1b]7501;?:states=idle,working,blocked,done,error\x1b\\";

const OSC_7501_PREFIX: &str = "\x1b]7501;";
/// Longest record kept while waiting for its terminator.
const MAX_OSC_RECORD_BYTES: usize = 8 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OscEvent {
    /// The program asks whether this terminal understands OSC 7501.
    Query,
    Status(StatusUpdate),
    /// The turn ended with an error, which needs the user as much as a question does.
    Failed(StatusUpdate),
    /// The program withdrew its status, normally because it is exiting.
    Clear,
}

/// Finds OSC 7501 records in PTY output, including records split across reads.
///
/// Understands the Program Status Protocol (`state=blocked:kind=permission:msg=<base64>`)
/// and the older short form (`blocked;Approve npm test`), ended by BEL or ST.
#[derive(Default)]
pub struct OscScanner {
    carry: String,
    /// The program that reported last, by its own name.
    pub app: Option<String>,
}

impl OscScanner {
    pub fn feed(&mut self, chunk: &str) -> Vec<OscEvent> {
        let joined;
        let mut rest = if self.carry.is_empty() {
            chunk
        } else {
            joined = std::mem::take(&mut self.carry) + chunk;
            joined.as_str()
        };
        let mut events = Vec::new();

        while let Some(start) = rest.find(OSC_7501_PREFIX) {
            let after = &rest[start + OSC_7501_PREFIX.len()..];
            let bel = after.find('\x07').map(|i| (i, 1));
            let st = after.find("\x1b\\").map(|i| (i, 2));
            let Some((end, term_len)) = [bel, st].into_iter().flatten().min() else {
                if rest.len() - start <= MAX_OSC_RECORD_BYTES {
                    self.carry = rest[start..].to_string();
                }
                return events;
            };
            let payload = &after[..end];
            events.extend(parse_payload(payload));
            if let Some(app) = app_name(payload) {
                self.app = Some(app.to_string());
            }
            rest = &after[end + term_len..];
        }

        // The chunk may end in the middle of the prefix itself.
        if let Some(len) = (1..OSC_7501_PREFIX.len())
            .rev()
            .find(|n| rest.ends_with(&OSC_7501_PREFIX[..*n]))
        {
            self.carry = rest[rest.len() - len..].to_string();
        }
        events
    }
}

fn app_name(payload: &str) -> Option<&str> {
    let field = |key: &str| payload.split(':').find_map(|f| f.strip_prefix(key));
    if field("id=").is_some() || field("state=") == Some("clear") { None } else { field("app=") }
}

fn osc_status(status: AgentStatus, message: Option<String>) -> OscEvent {
    OscEvent::Status(StatusUpdate {
        status,
        message,
        source: StatusSource::Osc,
    })
}

fn parse_payload(payload: &str) -> Option<OscEvent> {
    if payload == "?" {
        return Some(OscEvent::Query);
    }
    if payload.starts_with("state=") || payload.contains(":state=") {
        return parse_program_status(payload);
    }

    let (raw_state, message) = payload.split_once(';').unwrap_or((payload, ""));
    let status = match raw_state.trim().to_ascii_lowercase().as_str() {
        "working" | "running" | "busy" => AgentStatus::Working,
        "blocked" | "waiting" | "attention" | "input" => AgentStatus::Blocked,
        "done" | "complete" | "completed" => AgentStatus::Done,
        "idle" | "ready" => AgentStatus::Idle,
        _ => return None,
    };
    let message = message.trim();
    Some(osc_status(
        status,
        (!message.is_empty()).then(|| message.to_string()),
    ))
}

fn parse_program_status(payload: &str) -> Option<OscEvent> {
    let mut state = "";
    let mut message = None;
    for (key, value) in payload.split(':').filter_map(|f| f.split_once('=')) {
        match key.trim() {
            "state" => state = value.trim(),
            "msg" => message = decode_message(value.trim()),
            // Records with an id describe one part of the program (e.g. a subagent).
            "id" => return None,
            _ => {}
        }
    }
    let status = match state {
        "working" => AgentStatus::Working,
        "blocked" | "error" => AgentStatus::Blocked,
        "done" => AgentStatus::Done,
        "idle" => AgentStatus::Idle,
        "clear" => return Some(OscEvent::Clear),
        _ => return None,
    };
    match osc_status(status, message) {
        OscEvent::Status(update) if state == "error" => Some(OscEvent::Failed(update)),
        event => Some(event),
    }
}

fn decode_message(encoded: &str) -> Option<String> {
    let bytes = base64::engine::general_purpose::STANDARD_NO_PAD
        .decode(encoded.trim_end_matches('='))
        .ok()?;
    let text = String::from_utf8(bytes).ok()?;
    let text = text.trim();
    (!text.is_empty() && !text.chars().any(char::is_control)).then(|| text.to_string())
}

/// Strip ANSI CSI (`\x1b[...`) and OSC (`\x1b]...`) escape sequences for plain-text inspection.
pub fn strip_ansi(input: &str) -> String {
    strip_escapes(input, false)
}

/// `gaps`: a jump of the cursor counts as a space. The Windows console often moves the cursor
/// instead of writing a line break or spaces, which would join words that are apart on screen.
fn strip_escapes(input: &str, gaps: bool) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();

    while let Some(ch) = chars.next() {
        if ch == '\x1b' {
            match chars.peek().copied() {
                Some('[') => {
                    chars.next();
                    // CSI sequence ends with a byte in 0x40..=0x7E
                    for c in chars.by_ref() {
                        if ('@'..='~').contains(&c) {
                            if gaps && matches!(c, 'A'..='H' | 'd' | 'f') {
                                out.push(' ');
                            }
                            break;
                        }
                    }
                }
                Some(']') => {
                    chars.next();
                    // OSC sequence ends with BEL or ST (`\x1b\\`)
                    while let Some(c) = chars.next() {
                        if c == '\x07' {
                            break;
                        }
                        if c == '\x1b' && chars.peek() == Some(&'\\') {
                            chars.next();
                            break;
                        }
                    }
                }
                _ => {}
            }
        } else {
            out.push(ch);
        }
    }

    out
}

/// Fallback heuristic for CLIs that do not emit OSC 7501.
/// Detects common interactive approval / confirmation prompts in recent output.
pub fn detect_heuristic_prompt(chunk: &str) -> Option<StatusUpdate> {
    let plain = strip_ansi(chunk);
    for raw_line in plain.lines().rev() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }
        let lower = line.to_ascii_lowercase();
        let is_approval = lower.contains("[y/n]")
            || lower.contains("(y/n)")
            || lower.contains("[yes/no]")
            || lower.contains("do you want to proceed")
            || lower.contains("allow once")
            || lower.contains("approve ")
            || lower.contains("confirm?")
            || line.contains("허용할까요")
            || line.contains("진행할까요");

        if is_approval {
            let summary = if line.chars().count() > 64 {
                let truncated: String = line.chars().take(63).collect();
                format!("{truncated}…")
            } else {
                line.to_string()
            };
            return Some(StatusUpdate {
                status: AgentStatus::Blocked,
                message: Some(summary),
                source: StatusSource::Heuristic,
            });
        }
        // Only inspect the last few non-empty lines to avoid stale matches in scrollback dumps.
        break;
    }
    None
}

/// Extract a local dev server URL (localhost / 127.0.0.1 / 0.0.0.0 / [::1] with port)
/// from a PTY output chunk. Normalizes `0.0.0.0` to `localhost` for browser opening.
pub fn extract_local_url(chunk: &str) -> Option<String> {
    let plain = strip_escapes(chunk, true);
    for scheme in ["http://", "https://"] {
        let mut search = plain.as_str();
        while let Some(idx) = search.find(scheme) {
            let candidate = &search[idx..];
            let token: String = candidate
                .chars()
                .take_while(|c| {
                    !c.is_whitespace()
                        && !matches!(
                            c,
                            '"' | '\'' | '`' | '<' | '>' | ')' | ']' | ',' | ';'
                        )
                })
                .collect();

            if let Some(normalized) = normalize_local_url(&token) {
                return Some(normalized);
            }
            search = &candidate[scheme.len()..];
        }
    }
    None
}

fn normalize_local_url(url: &str) -> Option<String> {
    let (scheme, rest) = if let Some(r) = url.strip_prefix("http://") {
        ("http://", r)
    } else if let Some(r) = url.strip_prefix("https://") {
        ("https://", r)
    } else {
        return None;
    };

    let (host, after_host) = if let Some(r) = rest.strip_prefix("localhost:") {
        ("localhost", r)
    } else if let Some(r) = rest.strip_prefix("127.0.0.1:") {
        ("127.0.0.1", r)
    } else if let Some(r) = rest.strip_prefix("0.0.0.0:") {
        ("localhost", r)
    } else if let Some(r) = rest.strip_prefix("[::1]:") {
        ("localhost", r)
    } else {
        return None;
    };

    let port: String = after_host
        .chars()
        .take_while(|c| c.is_ascii_digit())
        .collect();
    let port_num: u16 = port.parse().ok()?;
    if port_num == 0 {
        return None;
    }

    let suffix = &after_host[port.len()..];
    let clean_suffix = suffix.trim_end_matches(['.', ')']);
    Some(format!("{scheme}{host}:{port_num}{clean_suffix}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn statuses(input: &str) -> Vec<(AgentStatus, Option<String>)> {
        OscScanner::default()
            .feed(input)
            .into_iter()
            .filter_map(|e| match e {
                OscEvent::Status(u) | OscEvent::Failed(u) => Some((u.status, u.message)),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn remembers_which_program_reports() {
        let mut scanner = OscScanner::default();
        scanner.feed("\x1b]7501;state=idle:app=codex\x07");
        assert_eq!(scanner.app.take().as_deref(), Some("codex"));
        scanner.feed("\x1b]7501;state=clear:app=codex\x07\x1b]7501;state=done:id=1:app=x\x07\x1b]7501;?\x07");
        assert_eq!(scanner.app, None);
    }

    #[test]
    fn parses_short_form_with_bel_and_st() {
        assert_eq!(
            statuses("hello \x1b]7501;working\x07 mid \x1b]7501;blocked;Approve npm test\x1b\\ tail"),
            vec![
                (AgentStatus::Working, None),
                (AgentStatus::Blocked, Some("Approve npm test".into())),
            ]
        );
        assert!(statuses("\x1b]7501;unknown_state\x07").is_empty());
    }

    #[test]
    fn parses_program_status_records_sent_by_claude_code() {
        assert_eq!(
            OscScanner::default().feed("\x1b]7501;?\x07"),
            vec![OscEvent::Query]
        );
        assert_eq!(
            statuses("\x1b]7501;state=working:app=claude-code:msg=Q3JlYXRpbmcgZmlsZQ==\x1b\\"),
            vec![(AgentStatus::Working, Some("Creating file".into()))]
        );
        assert_eq!(
            statuses("\x1b]7501;state=blocked:kind=permission:app=x\x07\x1b]7501;state=error:app=x\x07"),
            vec![(AgentStatus::Blocked, None), (AgentStatus::Blocked, None)]
        );
        assert_eq!(
            OscScanner::default().feed("\x1b]7501;state=clear\x1b\\"),
            vec![OscEvent::Clear]
        );
        // A subagent's record must not change the session's own status.
        assert!(OscScanner::default()
            .feed("\x1b]7501;state=done:id=agent-1\x07\x1b]7501;state=clear:id=agent-1\x07")
            .is_empty());
    }

    #[test]
    fn joins_records_split_at_any_byte() {
        let input = "출력\x1b]7501;state=done:app=claude-code\x1b\\끝";
        for at in (0..=input.len()).filter(|i| input.is_char_boundary(*i)) {
            let mut scanner = OscScanner::default();
            let mut events = scanner.feed(&input[..at]);
            events.extend(scanner.feed(&input[at..]));
            assert_eq!(events, vec![osc_status(AgentStatus::Done, None)], "split at {at}");
            assert!(scanner.carry.is_empty());
        }
    }

    #[test]
    fn strips_ansi_and_detects_approval_prompt() {
        let input = "\x1b[33mRun command `npm test`? Do you want to proceed [y/N]\x1b[0m\r\n";
        let detected = detect_heuristic_prompt(input).expect("should detect approval prompt");
        assert_eq!(detected.status, AgentStatus::Blocked);
        assert_eq!(detected.source, StatusSource::Heuristic);
        assert!(detected
            .message
            .as_deref()
            .unwrap_or("")
            .contains("Do you want to proceed"));
    }

    #[test]
    fn ignores_normal_output_in_heuristic() {
        let input = "\x1b[32m✓ 12 tests passed in 0.4s\x1b[0m\n";
        assert!(detect_heuristic_prompt(input).is_none());
    }

    #[test]
    fn extracts_vite_and_zero_host_urls() {
        let vite = "  \x1b[32m➜\x1b[0m  \x1b[1mLocal:\x1b[0m   \x1b[36mhttp://localhost:5173/\x1b[0m\r\n";
        assert_eq!(
            extract_local_url(vite).as_deref(),
            Some("http://localhost:5173/")
        );

        let next = "Ready on http://0.0.0.0:3000.\n";
        assert_eq!(
            extract_local_url(next).as_deref(),
            Some("http://localhost:3000")
        );

        let console = "http://localhost:\x1b[1m5173\x1b[22m/app\x1b[12;1HC:\\work>";
        assert_eq!(
            extract_local_url(console).as_deref(),
            Some("http://localhost:5173/app")
        );

        assert!(extract_local_url("See https://example.com for docs").is_none());
    }
}
