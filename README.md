# GitVide

GitHub를 쓰는 소규모 개발팀을 위한 AI Task 분해 + 진행도 자동화 Dashboard

## 구조

```
gitvide/
├── frontend/   # Next.js 프론트엔드 (구 creative-semester26/front)
├── backend/    # NestJS + Prisma 백엔드 (구 creative-semester26/backend)
├── shared/     # frontend/backend 공용 코드 (예정)
├── docs/       # 프로젝트 공용 문서
│   ├── project/   # PRD, 로드맵, 추가 기능 아이디어
│   ├── api/       # API 명세, 공통 에러코드, 프론트 API 요구사항
│   └── handoff/   # 팀원 간 연동 안내
└── materials/  # 보고서·발표용 이미지 (팀원별 member-a~d, 공용 common)
```

프론트·백엔드 내부에서만 보는 문서는 각각 `frontend/docs/`(타이포그래피, 와이어프레임),
`backend/docs/`(아키텍처, ERD)에 둔다.

## 협업 규칙

브랜치(`develop`, `member-a`~`member-d`), 작업 시작 전 동기화, 병합 절차, 커밋 메시지 형식은
[CONTRIBUTING.md](CONTRIBUTING.md)를 따른다. AI 에이전트용 규칙은 [AGENTS.md](AGENTS.md)에 있다.

## 로컬 실행

### Backend

```bash
cd backend
npm install
docker compose up -d
cp .env.example .env
npx prisma generate
npx prisma migrate dev
npm run start:dev
```

자세한 내용은 [backend/README.md](backend/README.md) 참고.

### Frontend

```bash
cd frontend
npm install
cp .env.example .env.local
npm run dev
```

http://localhost:3000 에서 확인. 자세한 내용은 [frontend/README.md](frontend/README.md) 참고.
