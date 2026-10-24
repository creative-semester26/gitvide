# materials

주간 보고서·발표에 쓰는 이미지와 자료를 모아 두는 곳입니다.
코드와 함께 계속 고치는 문서(PRD·로드맵·API 명세)는 여기가 아니라 루트 `docs/`에 둡니다.

## 구조

```
materials/
├── common/      팀 공용 (발표 템플릿, 로고, 팀 공동 발표 자료)
├── member-a/    팀원 A (Backend · 인증/프로젝트 관리)
├── member-b/    팀원 B (Backend · GitHub 연동/AI/진행률)
├── member-c/    팀원 C (Frontend · Dashboard 및 핵심 화면)
└── member-d/    팀원 D (Frontend · UI/UX 및 GitHub 연동 화면)
```

팀원 폴더 안은 주차별로 나눕니다: `member-d/week08/`. 주차는 두 자리로 씁니다(`week08`, `week10`).

## 규칙

- **폴더·파일 이름은 영문 소문자, 숫자, `-`, `_`만 씁니다.** 한글 파일명은 macOS와 Windows에서
  다르게 저장되어 git에서 같은 파일이 두 개로 보이거나 계속 변경됨으로 표시될 수 있습니다.
- 파일명 앞에 보고서 항목 번호를 붙이면 순서대로 정렬됩니다: `1_api-switch-diagram.png`
- 이미지는 PNG(스크린샷·다이어그램) 또는 JPG(사진)로, 한 장에 5MB 이하로 올립니다.
- 영상이나 큰 원본 파일은 커밋하지 않고 링크만 남깁니다. git은 지운 파일도 기록에 영구히 남겨
  저장소가 계속 무거워집니다.
- 최종본만 커밋합니다.
