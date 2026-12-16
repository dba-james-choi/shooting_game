# Bridge Blitz

하늘 다리 위에서 분대를 키워 몰려오는 무리를 막아내는 3D 레인 슈팅 게임입니다.
Three.js + TypeScript + Vite로 만들었고, 에셋 없이 모델·텍스처·효과음을 전부 코드로 생성합니다.

## 게임 방법

- **이동**: 화면을 좌우로 드래그 (키보드 ← → / A D). 사격은 자동입니다.
- 파란 `+N` 상자를 쏴서 부수면 병사가 합류합니다. 깊숙한 상자일수록 단단합니다.
- 게이트는 **지나가는 쪽**의 효과가 적용됩니다. `+/-` 게이트는 쏠수록 숫자가 올라가고, `xN` 게이트는 고정입니다.
- 금색 RAPID(연사) · 주황 POWER(화력) · 보라 MULTI(멀티샷) 상자는 이번 레벨 동안 강화됩니다.
- 빨간 무리(임프)가 닿으면 병사와 1:1로 함께 쓰러집니다. 회색 갑옷 적은 단단하고, 주황 러너는 빠릅니다.
- 거대한 **브루트**는 가까이 오면 내려찍어 주변 병사를 한꺼번에 쓰러뜨립니다.
- 노란 `BOOM` 드럼통을 쏘면 폭발해 주변 적을 쓸어버립니다(연쇄 폭발).
- 초록 `+N` **우리**를 부수면 갇힌 병사들이 합류합니다.
- 마지막 구간에는 대군이 몰려옵니다. 양옆 상자 열로 분대를 키우며 버티세요.
- 5레벨마다 **보스**가 등장합니다. 졸개를 소환하며, 쓰러뜨리면 남은 무리도 무너집니다.

## 성장

- 적 처치와 레벨 클리어로 코인을 얻습니다(실패해도 처치 보상은 받습니다).
- 메뉴에서 **시작 병력 / 연사 속도 / 화력**을 업그레이드합니다.
- 진행 상황은 브라우저(localStorage)에 자동 저장됩니다.
- `Esc`/`P` 또는 오른쪽 위 `II`로 일시정지, 🔊 로 소리 켜기/끄기.

## 개발

```bash
npm install
npm run dev          # 개발 서버
npm test             # 유닛 테스트 (vitest)
npm run build        # 타입 체크 + 프로덕션 빌드 (dist/)
npm run build:single # 한 파일짜리 HTML (dist-single/index.html)
```

URL 파라미터:

- `?level=N` – 특정 레벨부터 시작
- `?auto=1` – 내장 봇이 자동 조종 (데모/QA용)
- `?quality=low|medium|high` – 렌더링 품질 지정 (기본: PC는 high, 터치 기기는 medium에서 시작하고 프레임이 느리면 자동으로 낮춤)

디버그용으로 `window.__bb` 에 게임 객체가 노출됩니다 (`__bb.fastForward(초)`, `__bb.autopilot = true` 등).

## 배포 (GitHub Pages)

`.github/workflows/deploy.yml` 이 `main` 브랜치에 푸시될 때 빌드·배포합니다.
저장소 **Settings → Pages → Build and deployment → Source** 를 **GitHub Actions** 로 바꾸면 됩니다.
모든 푸시와 PR에서는 `ci.yml` 이 타입 체크·테스트·빌드를 돌립니다.

## 구조

- `src/sim/` – 렌더링과 분리된 결정적 시뮬레이션: 분대 진형, 총알(관통·탄환 예산), 6,000마리까지의 무리(SoA + 공간 그리드), 브루트/보스, 드럼통, 우리, 게이트, 레벨 생성기, 자동 조종 봇
- `src/render/` – Three.js 렌더링: 인스턴싱된 병사/적, 파티클, 하늘·다리 환경, 소품, 화면비에 맞춘 카메라, 적응형 품질
- `src/ui/` – DOM HUD(메뉴·상점·결과·일시정지), 입력
- `src/audio/` – WebAudio로 합성한 효과음
- `src/meta.ts` – 코인·업그레이드·저장
- `tests/` – vitest 유닛 테스트와 밸런스 도구

## 밸런스 현황

코인을 벌고 업그레이드를 사며 재도전하는 "보통 실력" 봇(실력 0.4 / 0.7)으로 시뮬레이션한 결과입니다.

- 레벨 1~24: 대부분 첫 시도에 클리어, 어려운 레벨도 2번 이내
- 레벨 25(보스): 약 7번 재도전 필요 (재도전 중 모은 코인으로 업그레이드하며 돌파)
- 레벨 27 이후: 급격히 어려워짐 — 추가 조정이 필요한 구간입니다

## 밸런스 도구

레벨 생성기는 "레벨 L에 도달한 평범한 플레이어"(기대 업그레이드 포함)를 모델로 적의 수·체력을 정합니다.
아래 명령으로 봇을 돌려 확인할 수 있습니다(시간이 걸립니다).

```bash
# 기대 업그레이드를 가진 보통 실력 봇으로 레벨 1~12
BALANCE=1 BALANCE_LEVELS=12 BALANCE_SEEDS=3 npx vitest run tests/balance.test.ts   # -> balance-report.txt

# 코인을 벌고 업그레이드를 사며 재도전하는 진행 시뮬레이션
PROGRESSION=1 PROGRESSION_LEVELS=20 PROGRESSION_SKILLS=0.4,0.7 npx vitest run tests/progression.test.ts   # -> progression-report.txt

# 구간별 기대 분대 수 vs 실제 분대 수
CALIB=1 CALIB_LEVELS=12 npx vitest run tests/calib.debug.test.ts   # -> calib.txt
```
