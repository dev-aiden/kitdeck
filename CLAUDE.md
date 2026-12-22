# Reynr

> 2026-12 이전 이름은 Kitdeck. 같은 이름의 다른 앱이 있어 바꿨다.

## 한 줄 정의
복잡한 터미널 명령어나 IDE 없이, 내 컴퓨터의 AI 코딩 CLI(Claude Code, Codex CLI 등)를 여러 프로젝트에서 동시에 띄우고 상태를 한눈에 보며 안전하게 개발하는 가벼운 데스크톱 워크스페이스 (macOS · Windows, Tauri v2, MIT).

## 바뀌지 않는 원칙
1. **AI를 직접 호출하지 않는다.** 사용자가 이미 구독 중인 공식 CLI를 그대로 실행한다.
2. **로그인·토큰·인증 파일에 손대지 않는다.**
3. **터미널의 투명성은 유지하되, 진입장벽만 UI로 낮춘다.** 실제 프로세스는 `portable-pty` + `xterm.js`로 투명하게 보여 주고, 시작·상태 확인·변경 파일/Diff·Git 체크포인트는 직관적인 버튼으로 보조한다.
4. **로컬 전용.** 자체 서버·계정·텔레메트리를 만들지 않는다.
5. **Kitroom과의 역할 분리.** 상세 설정·권한·팀 표준 관리는 `dev-aiden/kitroom`이 맡고, Reynr는 실행과 개발 흐름에 집중한다.

## 스택과 폴더 구조
- **프론트엔드 (`src/`)**: React 19 + TypeScript + Tailwind CSS v4 + `@xterm/xterm`
- **백엔드 (`src-tauri/src/`)**: Rust (Tauri v2)
  - `cli.rs`: 설치된 AI CLI 탐지 (`claude`, `codex`)
  - `pty.rs`: `portable-pty` 기반 세션 생성·입출력·리사이즈·종료
  - `osc.rs`: `OSC 7501` 에이전트 상태 시퀀스 파서 (`working / blocked / done / idle`). Claude Code는 `7501;?` 질문에 답해야 상태를 보내므로 데몬이 답한다
  - `daemon.rs`: 세션을 가진 백그라운드 데몬. 세션 목록만 `~/.reynr/sessions.json`에 저장해 재부팅 후 이어하기에 쓴다(터미널 출력은 저장하지 않음)
  - `migrate.rs`: Kitdeck 시절 웹뷰 저장소(설정·프로젝트 목록)를 처음 한 번 복사. 예전 폴더는 읽기만 한다
  - `git.rs`: 로컬 `git` CLI 기반 상태 조회·Diff·체크포인트
- **기획 문서 (`docs/ko/spec.md`)**: 제품 기획서 및 로드맵
- **Homebrew (`Casks/reynr.rb`)**: 릴리스를 공개하면 `.github/workflows/homebrew.yml`이 버전과 체크섬을 갱신해 `main`에 커밋한다
- **CI (`.github/workflows/desktop.yml`)**: macOS + Windows 동시 타입체크·Rust 테스트·빌드 검증

## Kitdeck 시절 데이터 (지우지 말 것)
- 새로 만드는 것은 전부 `reynr` 이름을 쓰고, 예전 이름은 읽기만 한다: `refs/kitdeck/checkpoints/*`(목록·복구, 사용자가 누를 때만 삭제), `kitdeck/*` 브랜치(병합·삭제), `~/.kitdeck/daemon.json`(세션이 남은 예전 데몬에 연결), localStorage `kitdeck.*`(`src/lib/migrateStorage.ts`)
- `QUICK_CHAT_PROJECT_ID`는 저장된 데이터와 실행 중인 데몬에 들어 있어 예전 값을 유지한다

## 파일 탭과 비교 (`FileTabPane.tsx`, `lib/fileTabs.ts`, `lib/editor.ts`)
- CodeMirror 6을 쓴다. 보기·좌우 비교·간단한 수정·찾기·저장까지만 하고 LSP·자동완성·정의로 이동은 넣지 않는다
- 입력을 멈추면 자동 저장한다(탭을 떠나거나 닫을 때는 바로). 저장·편집 버튼은 두지 않는다
- 저장은 불러올 때의 내용(`expected`)과 디스크가 같을 때만 쓴다. 다르면 사용자가 고른다 (에이전트의 수정을 말없이 덮어쓰지 않는다)
- 줄바꿈(CRLF)은 원래대로 저장한다. 2MB 초과·UTF-8이 아닌 파일은 읽기 전용
- 탭은 프로젝트마다 10개까지, 넘으면 오래 안 본 탭부터 닫는다. 누른 파일마다 새 탭을 연다. 저장 안 한 탭·고정 탭은 닫지 않는다. 저장 못 한 내용은 localStorage에 남겨 다시 열 때 되살린다(`.env`·키 파일 제외)
- 파일 되돌리기(`git_revert_file`)는 마지막 커밋 기준이고 항상 체크포인트를 먼저 만든다. 체크포인트에 담기지 않는 파일(gitignore)은 지우지 않는다

## 체크포인트 (`CheckpointList.tsx`, `CheckpointFilePane.tsx`, `git.rs`)
- 누르면 "저장 당시 변경"(그때의 마지막 커밋 대비)과 "지금과 비교"를 보여 준다. 좌우 비교 탭은 읽기 전용
- 지금 상태는 항상 `snapshot_tree`로 만든다(추적 안 된 파일 포함). 임시 인덱스는 실제 인덱스를 복사해서 시작한다 — 빈 인덱스로 시작하면 커밋됐지만 `.gitignore`에 걸리는 파일이 빠져 복구 때 지워진다
- 삭제는 ref만 지우고 파일은 건드리지 않는다. 10초 동안 되살릴 수 있다

## 터미널 입력 (`TerminalPane.tsx`, `lib/hangulInput.ts`)
- macOS WebKit은 한글을 조합 이벤트 없이 `insertText`(ㅎ) → `insertReplacementText`(하, 한)로 보내는데 xterm.js가 교체를 무시한다. macOS에서만 숨은 입력칸을 직접 읽어 완성된 글자부터 보내고, 입력 중인 글자는 커서 위치에 겹쳐 보여 준다. 조합 이벤트가 오는 입력은 xterm.js에 맡긴다
- 붙여넣기는 웹뷰의 기본 동작에 맡긴다. `navigator.clipboard.readText()`를 쓰면 macOS가 '붙여넣기' 확인 버튼을 띄운다
- `writeSession`은 세션마다 부른 순서대로 보낸다
- 터미널이 앞에 나오면 커서를 돌려준다(`focusRequest`)

## 화면 디자인
- 색은 `src/index.css`의 토큰 한 곳에서 정한다. Tailwind의 `zinc`·`blue` 이름을 쓰되 값은 청록빛 회색과 민트다. 밝은 테마는 같은 이름의 값을 바꿔 만들므로, 컴포넌트에 `#색상값`이나 테마별 분기를 넣지 않는다 (예외: xterm 테마)
- 사이드바·터미널·오른쪽 패널은 `reynr-card`. 테두리 대신 면의 밝기로 구분하고, 강조색(`blue-600`)은 화면마다 핵심 버튼에만 쓴다
- 아이콘은 이모지 대신 `Icons.tsx`의 `LineIcon`. 글꼴은 앱에 포함한 Pretendard (OFL, 터미널 제외)
- 화면 버전 표시는 `package.json`에서 읽는다

## 하지 않을 것 (Non-Goals)
- 자체 코드 에디터(LSP, 자동완성 등) 개발 (간단한 수정은 위 '파일 탭과 비교' 범위까지만)
- AI API 직접 호출 및 API 키 입력 화면
- 비샌드박스 JS Mod / 플러그인 시스템
- 초기 단계의 원격 SSH, 모바일 앱, 클라우드 동기화

## 작업 방식
- macOS(WebKit)와 Windows(WebView2) 양쪽에서의 `xterm.js` 렌더링·한글 IME 입력·PTY 동작을 항상 염두에 둔다.
- 변경 후 `npm run typecheck`, `npm run build`, `cargo test --manifest-path src-tauri/Cargo.toml`로 검증한다.
- 커밋 메시지는 한국어로 작성한다.
