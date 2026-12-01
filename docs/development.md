# Sync Vault 개발 환경과 빌드

Windows 11 x64와 macOS 14 이상 Apple Silicon에서 각각 네이티브 도구와 Electron 앱을 빌드합니다. 두 기기에서 동작을 비교할 때는 같은 커밋을 사용하세요.

## 환경 준비와 실행

| 플랫폼 | 준비할 도구 |
| --- | --- |
| 공통 | Git, npm, 보안 패치가 적용된 Node.js. 26.x에서는 26.13.1 이상, 24.x에서는 24.22.3 이상을 사용하세요. |
| Windows x64 | Visual Studio C++ Build Tools의 x64 C++ 도구와 Windows SDK |
| Apple Silicon Mac | Xcode Command Line Tools (`xcrun`, `clang++`) |

저장소 루트에서 다음 명령을 실행하세요. `npm start`는 현재 OS용 클립보드 도구와 앱을 빌드한 뒤 Electron을 시작합니다.

```sh
npm ci
npm run check
npm start
```

앱을 열지 않고 빌드만 수행하려면 `npm run build`, 단위 시험만 실행하려면 `npm test`를 사용합니다. 이전 릴리즈의 정확한 도구 버전은 해당 버전 기록에 있습니다. [개발 환경 검증 기록](verification/release-0.2.3.md)

## 변경한 기능 검증하기

| 변경한 내용 | 실행할 명령 |
| --- | --- |
| 앱 코드와 IPC | `npm run check`로 타입, IPC와 시험 파일의 대응, 단위 시험을 검사합니다. |
| 화면, 기기 연결, 클립보드, 파일 가져오기 | `npm run test:e2e`로 격리한 앱에서 사용자 흐름과 실패 후 복구를 확인합니다. |
| 전송 중 응답 시간, 대용량·다량 파일, 장시간 상주 | `npm run test:perf`, `npm run test:large`, `npm run test:soak` 중 해당 시험을 실행합니다. |
| 기본 시험 전체 | `npm run test:all`을 실행합니다. 대용량 시험에는 임시 디스크 여유 11 GiB가 필요합니다. 결과는 `artifacts/scenarios/all-*/summary.json`에서 확인합니다. |
| 기존 설치본·구버전 업데이트 호환 | 설치 파일 경로를 담은 JSON을 준비한 뒤 `npm run test:installed -- packages.json`을 실행합니다. |

실제 Windows와 Mac 사이의 시험은 두 기기의 앱 실행 파일과 Node 환경을 지정해 `npm run test:e2e:desktop`으로 실행합니다. 시험 범위와 환경 변수는 [E2E 가이드](e2e.md), 지연·CPU·메모리의 판정 기준은 [성능 가이드](performance.md)에 있습니다.

## 설치본 만들기

- **개발판**은 해당 OS에서 `npm run dist:dev`로 만듭니다. 결과는 `artifacts/dev/` 아래의 실행별 폴더에 있습니다. 앱 이름은 **Sync Vault Dev**이며 다운로드 안의 `SyncVaultDev_shared`를 공유하고, 수신 파일은 `Sync Vault Dev`에 저장합니다. 개발판끼리 등록해 시험하고 새 개발 설치본으로 갱신합니다.
- **정식판**은 Windows에서 `npm run dist:win`, Apple Silicon Mac에서 `npm run dist:mac`을 실행합니다. `release/`에 설치 파일(EXE 또는 DMG)과 앱 내 업데이트용 ZIP이 생성됩니다. 기존 설치본과의 호환에는 같은 앱 식별자와 릴리즈 검증 공개키가 필요합니다. [릴리즈 절차](release.md)

## 문서 갱신

사용자에게 보이는 버튼, 기본 폴더 또는 동작이 바뀌면 루트 매뉴얼의 해당 절과 화면을 함께 갱신합니다. 화면 이미지는 시험용 기기와 예제 파일로 캡처해 `docs/assets/`에 둡니다. 버전별 설치·시험 결과는 `docs/verification/`에 기록하고 문서 안내에 연결합니다. [사용자 매뉴얼](../README.md) · [문서 안내](README.md)

프로필의 주 상태 파일이 손상되면 백업에서 설정을 복구합니다. 백업이 기기 등록 해제보다 오래되었을 수 있으므로 두 컴퓨터에서 코드를 다시 확인해야 연결할 수 있습니다.
