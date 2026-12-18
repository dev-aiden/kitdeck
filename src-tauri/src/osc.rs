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

/// Extract OSC 7501 status updates from a PTY output chunk.
///
/// Supports both BEL (`\x07`) and ST (`\x1b\\`) terminators.
/// Example payloads:
/// - `\x1b]7501;working\x07`
/// - `\x1b]7501;blocked;Approve npm test\x1b\\`
pub fn parse_osc_7501(chunk: &str) -> Vec<StatusUpdate> {
    let mut updates = Vec::new();
    let prefix = "\x1b]7501;";
    let mut rest = chunk;

    while let Some(start) = rest.find(prefix) {
        let after = &rest[start + prefix.len()..];
        let bel = after.find('\x07').map(|i| (i, 1));
        let st = after.find("\x1b\\").map(|i| (i, 2));

        let Some((end, term_len)) = (match (bel, st) {
            (Some(a), Some(b)) => Some(if a.0 <= b.0 { a } else { b }),
            (Some(a), None) => Some(a),
            (None, Some(b)) => Some(b),
            (None, None) => None,
        }) else {
            break;
        };

        let payload = &after[..end];
        if let Some(update) = parse_payload(payload) {
            updates.push(update);
        }
        rest = &after[end + term_len..];
    }

    updates
}

fn parse_payload(payload: &str) -> Option<StatusUpdate> {
    let mut parts = payload.splitn(2, ';');
    let raw_state = parts.next()?.trim().to_ascii_lowercase();
    let message = parts
        .next()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);

    let status = match raw_state.as_str() {
        "working" | "running" | "busy" => AgentStatus::Working,
        "blocked" | "waiting" | "attention" | "input" => AgentStatus::Blocked,
        "done" | "complete" | "completed" => AgentStatus::Done,
        "idle" | "ready" => AgentStatus::Idle,
        _ => return None,
    };

    Some(StatusUpdate {
        status,
        message,
        source: StatusSource::Osc,
    })
}

/// Strip ANSI CSI (`\x1b[...`) and OSC (`\x1b]...`) escape sequences for plain-text inspection.
pub fn strip_ansi(input: &str) -> String {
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
    let plain = strip_ansi(chunk);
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

    #[test]
    fn parses_bel_and_st_sequences() {
        let input = "hello \x1b]7501;working\x07 mid \x1b]7501;blocked;Approve npm test\x1b\\ tail";
        let updates = parse_osc_7501(input);
        assert_eq!(
            updates,
            vec![
                StatusUpdate {
                    status: AgentStatus::Working,
                    message: None,
                    source: StatusSource::Osc,
                },
                StatusUpdate {
                    status: AgentStatus::Blocked,
                    message: Some("Approve npm test".to_string()),
                    source: StatusSource::Osc,
                },
            ]
        );
    }

    #[test]
    fn ignores_unknown_status() {
        let updates = parse_osc_7501("\x1b]7501;unknown_state\x07");
        assert!(updates.is_empty());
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

        assert!(extract_local_url("See https://example.com for docs").is_none());
    }
}
