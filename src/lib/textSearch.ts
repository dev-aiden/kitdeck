export interface TextMatch {
  /** 0부터 센 줄 번호 */
  line: number;
  /** 줄 안에서의 시작 위치 */
  column: number;
  /** 전체 텍스트에서의 시작 위치 (textarea 선택용) */
  offset: number;
  length: number;
}

const MAX_MATCHES = 5000;

/** 대소문자 구분 없이 query 가 나오는 위치를 줄 단위로 모두 찾는다. */
export function findTextMatches(text: string, query: string, limit = MAX_MATCHES): TextMatch[] {
  if (!query) return [];
  const out: TextMatch[] = [];
  const lines = text.split("\n");
  const needle = query.toLowerCase();
  let lineOffset = 0;
  for (let line = 0; line < lines.length && out.length < limit; line++) {
    const raw = lines[line];
    const lower = raw.toLowerCase();
    // 소문자로 바꾸면 길이가 달라지는 글자(예: İ)가 있으면 위치가 어긋나므로 그대로 비교한다.
    const sameLength = lower.length === raw.length && needle.length === query.length;
    const hay = sameLength ? lower : raw;
    const pin = sameLength ? needle : query;
    let from = 0;
    while (out.length < limit) {
      const idx = hay.indexOf(pin, from);
      if (idx < 0) break;
      out.push({ line, column: idx, offset: lineOffset + idx, length: query.length });
      from = idx + Math.max(1, pin.length);
    }
    lineOffset += raw.length + 1;
  }
  return out;
}
