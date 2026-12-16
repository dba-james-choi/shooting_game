# Bridge Blitz

분대를 키워 하늘 다리 위로 몰려오는 무리를 막아내는 3D 레인 슈팅 게임 (Three.js + TypeScript + Vite).

> 진행 중인 프로젝트입니다. 단계별로 기능이 추가되고 있습니다.

## 플레이 방법

- **이동**: 화면을 좌우로 드래그 (키보드 ← → / A D)
- **사격**: 자동
- 파란 `+N` 상자를 쏴서 부수면 병사가 합류합니다.
- 게이트는 지나가는 쪽 효과가 적용됩니다. `+/-` 게이트는 쏠수록 숫자가 올라갑니다.
- 금색/주황/보라 상자는 연사(RAPID), 화력(POWER), 멀티샷(MULTI) 강화입니다.

## 개발

```bash
npm install
npm run dev      # 개발 서버
npm test         # 유닛 테스트 (vitest)
npm run build    # 타입 체크 + 프로덕션 빌드 (dist/)
```

URL 파라미터 `?level=N` 으로 특정 레벨부터 시작할 수 있습니다.

## 구조

- `src/sim/` – 렌더링과 분리된 순수 게임 시뮬레이션 (결정적, 헤드리스 테스트 가능)
- `src/render/` – Three.js 렌더링 (인스턴싱, 파티클, 다리/하늘 환경)
- `src/ui/` – DOM HUD, 입력
- `tests/` – vitest 유닛 테스트
