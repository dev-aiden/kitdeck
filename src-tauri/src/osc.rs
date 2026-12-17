use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AgentStatus {
    Working,
    Blocked,
    Done,
    Idle,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct StatusUpdate {
    pub status: AgentStatus,
    pub message: Option<String>,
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

    Some(StatusUpdate { status, message })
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
                },
                StatusUpdate {
                    status: AgentStatus::Blocked,
                    message: Some("Approve npm test".to_string()),
                },
            ]
        );
    }

    #[test]
    fn ignores_unknown_status() {
        let updates = parse_osc_7501("\x1b]7501;unknown_state\x07");
        assert!(updates.is_empty());
    }
}
