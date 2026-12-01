# Sync Vault 문서 안내

처음 설치하거나 파일을 받으려면 [Sync Vault 사용자 매뉴얼](../README.md)에서 시작하세요. 아래에서 개발 환경, 시험 방법과 공개 버전별 결과를 찾을 수 있습니다.

| 하려는 일 | 문서 |
| --- | --- |
| 두 기기를 등록하고 첫 파일 받기 | [기기 연결](../README.md#pairing) · [파일 주고받기](../README.md#files) |
| 클립보드 공유를 켜거나 연결 문제 해결하기 | [클립보드 사용](../README.md#clipboard) · [자주 묻는 질문](../README.md#help) |
| 소스에서 앱 실행하기, 변경한 기능 검사하기 | [개발 환경과 빌드](development.md) |
| 데스크톱 시나리오와 설치본 호환성 시험하기 | [E2E 검증](e2e.md) · [기능별 테스트 대응표](../tests/feature-coverage.json) |
| 대용량 이어받기, 파일 목록 응답 시간, 상주 자원 사용량 측정하기 | [성능 시험과 합격 기준](performance.md) |
| Windows·Mac 설치본 만들기, 서명된 업데이트 준비와 GitHub 게시 | [릴리즈 절차](release.md) |
| 원격 Mac에서 빌드·시험하기 | [프로젝트 작업 지침](../AGENTS.md) · [원격 작업 필수 정리](e2e.md#원격-작업-필수-정리) |

## 공개 버전별 기록

| 버전 | 사용자 문서 | 검증 결과 |
| --- | --- | --- |
| 0.2.7 | [설치와 사용](../README.md) | [보안 수정, 양쪽 설치본과 서명된 공개 업데이트 검증](verification/release-0.2.7.md) |
| 0.2.6 | [배포 당시 README](https://github.com/poyal/sync-vault/blob/v0.2.6/README.md) | [수신·공유 폴더 이전, 양방향 5 GiB 이어받기와 설치본 업데이트](verification/release-0.2.6.md) |
| 0.2.5 | [배포 당시 README](https://github.com/poyal/sync-vault/blob/v0.2.5/README.md) | [양방향 5 GiB 이어받기, 8,000개 항목 수신, 업데이트와 설치 파일 해시](verification/release-0.2.5.md) |
| 0.2.4 | [배포 당시 README](https://github.com/poyal/sync-vault/blob/v0.2.4/README.md) | [공유 폴더 생성, 설정 저장과 설치본 시험](verification/release-0.2.4.md) |
| 0.2.3 | [배포 당시 README](https://github.com/poyal/sync-vault/blob/v0.2.3/README.md) | [Windows·Mac 간 전송, 설치와 업데이트](verification/release-0.2.3.md) |
| 0.2.1 | [배포 당시 README](https://github.com/poyal/sync-vault/blob/v0.2.1/README.md) | [공유 공간과 설치본 검증](verification/release-0.2.1.md) |

0.1.x의 자동 전송 방식과 트레이 상주 후보 시험은 당시 검증 기록에서 확인할 수 있습니다. [이전 검증 기록](../VERIFICATION.md) · [전체 GitHub 릴리즈](https://github.com/poyal/sync-vault/releases)
