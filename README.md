# GitVide

GitHub를 쓰는 소규모 개발팀을 위한 AI Task 분해 + 진행도 자동화 Dashboard

## 구조

```
gitvide/
├── frontend/   # Next.js 프론트엔드 (구 creative-semester26/front)
├── backend/    # NestJS + Prisma 백엔드 (구 creative-semester26/backend)
└── shared/     # frontend/backend 공용 코드 (예정)
```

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
