# Reynr 운영

## 개발에서 배포까지
1. 작업 브랜치에서 개발하고 한국어 커밋을 남긴다
2. 버전을 올린다: `package.json`, `package-lock.json`(2곳), `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`
3. PR을 만들고 macOS·Windows CI가 통과하는지 본다
4. 아래 확인표를 실제 기기에서 본 뒤 **먼저 머지한다**
5. GitHub Actions의 Release Desktop을 `v0.8.0`처럼 `v`와 숫자로 실행한다. `main`의 버전과 다르면 빌드 전에 멈춘다
6. 초안의 파일 이름에 새 버전이 있는지 보고 공개한다 (pre-release 끔, latest 켬)
7. Update Homebrew Cask가 끝나면 `brew upgrade --cask reynr`로 확인한다

### macOS 서명
- 릴리스 빌드를 시작할 때 `sign`을 켜면 서명과 공증까지 하고, 켜지 않으면 서명 없이 빌드한다(기본값). 서명하면 계정 주인의 이름이 앱에 남는다. 켰는데 저장소 Secrets의 다섯 값 중 하나라도 없으면 빌드 전에 멈춘다: `APPLE_CERTIFICATE`(`.p12`를 base64로), `APPLE_CERTIFICATE_PASSWORD`, `APPLE_API_KEY`(Key ID), `APPLE_API_ISSUER`, `APPLE_API_KEY_P8`(`.p8` 파일 내용)
- 빌드 로그는 누구나 볼 수 있어, 서명하기 전에 인증서에서 이름과 팀을 읽어 로그에서 가린다. 읽지 못하면 멈춘다
- `Check that macOS accepts the app`이 실패하면 초안을 공개하지 않는다
- 인증서에는 만료일이 있다. 만료되면 새로 만들어 앞의 두 값을 바꾼다. `.p12`, `.p8`, 암호는 저장소에 넣지 않는다

공개한 파일은 바꾸지 않는다. 잘못 냈으면 다음 버전으로 고친다. AI는 사용자가 시킬 때만 PR·머지·릴리스를 한다.

버전: 오류 수정과 작은 개선은 끝자리(0.7.x), 로드맵 단계는 가운데 자리(0.x.0).

## 실제 기기 확인표
Windows의 기본 동작은 `windows-e2e.yml`이 실제 설치와 진짜 CLI로 확인한다(AI 응답은 가짜). 아래는 사람이 macOS와 Windows에서 각각 본다. 특히 실제 한글 입력기와 알림은 자동으로 확인하지 못한다.
- [ ] 이전 버전 위에 설치해도 프로젝트·설정·체크포인트가 남음
- [ ] 터미널과 편집기에 `한글 테스트`를 입력하고 받침을 지우고 바로 Enter
- [ ] 붙여넣기가 확인 버튼 없이 한 번만 됨
- [ ] Claude Code, Codex, Copilot에 일을 시켜 작업 중 → 완료로 바뀌고 `기록`에 남음
- [ ] 지시 세 번 뒤 가운데 작업만 되돌려도 나머지가 남고, 되돌리기 취소도 됨
- [ ] 답변 아래에서 한글로 질문하면 터미널에 입력되고 답변이 돌아옴
- [ ] 역할로 시작한 작업이 정해 둔 모델로 열림
- [ ] 다른 작업에 맡긴 일의 답변이 돌아옴. 확인 질문이 떠 있는 동안에는 전달되지 않음
- [ ] 휴대폰에서 원격으로 이어 하기
- [ ] 창을 닫았다 열어도 작업이 이어짐
- [ ] 버려도 되는 폴더에서 파일 하나와 전체를 되돌리고, 자동 백업으로 다시 돌아옴
- [ ] 어두운 테마와 밝은 테마

## 오류 처리 순서
1. **파일을 잃음, 비밀값 노출:** 다른 일을 멈추고 고친다. 릴리스 설명 맨 위에 알린다
2. **실행·입력이 안 됨:** 다음 수정 버전에 넣는다
3. **불편함, 요청:** 이슈로 모아 로드맵을 볼 때 판단한다

이슈는 `.github/ISSUE_TEMPLATE`의 양식으로 받는다(오류 신고, 기능 요청). 끝난 이슈는 지우지 않고 어느 버전에서 됐는지 적고 닫는다.

고칠 때는 먼저 실패하는 테스트로 재현한다. 보안 문제는 [SECURITY.md](../../SECURITY.md)를 따른다.

## 텔레메트리 없이 잘 되고 있는지 알기
- GitHub 릴리스 다운로드 수(설치 수가 아니라 흐름만 본다), 이슈, 별
- 시험 사용자에게 2주마다 세 가지를 묻는다: 아직 쓰는가, 마지막으로 되돌린 것은 무엇인가, 없어지면 무엇이 불편한가
- 가장 중요한 질문은 두 번째다. 되돌리기를 쓰지 않는다면 핵심 약속이 틀린 것이다

## 홈페이지
- `site/`가 홈페이지와 사용 설명서다. `main`에 머지하면 `.github/workflows/pages.yml`이 GitHub Pages에 올린다 (저장소 Settings → Pages → Source가 GitHub Actions여야 한다)
- 주소는 https://reynr.dev 다. 도메인과 DNS는 Cloudflare에 있고 프록시는 끈다. DNS의 `_github-pages-challenge-reynrhq` TXT는 소유 확인용이라 지우지 않는다
- 첫 화면은 `site/index.html`을 직접 고친다
- 링크 미리보기 이미지는 `site/img/share.png`(1200×630)다. 첫 화면의 문구를 바꾸면 이 그림도 다시 만든다
- 설명서(`site/docs/`)의 HTML과 `search.js`는 만들어진 파일이다. 내용은 `scripts/build-docs.mjs`에서 고치고 `node scripts/build-docs.mjs`를 실행한다. 단축키 표는 `src/lib/shortcuts.ts`에서 읽는다
- 화면의 버튼 이름이나 단축키를 바꾸면 설명서도 같은 PR에서 고친다
- 서명된 버전을 배포하면 홈페이지와 설명서에서 `xattr` 줄과 Windows 경고 안내를 지운다

## 문서 관리
- 원칙·대상·차별점이 바뀌면 `product.md`, 순서가 바뀌면 `roadmap.md`, 구현 규칙이 바뀌면 `AGENTS.md`를 **같은 PR에서** 고친다
- 경쟁 앱 이야기는 확인한 날짜와 출처를 함께 적고, 글로 쓰기 전에 다시 확인한다
- README에는 이미 나온 기능만 적는다
