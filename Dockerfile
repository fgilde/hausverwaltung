# HaVeWa — Produktions-Image (Next.js + Prisma)
FROM node:24-bookworm-slim AS base
WORKDIR /app
# openssl wird vom Prisma-Query-Engine benötigt; ghostscript wandelt Briefe mit
# Anlagen für die Deutsche Post nach PDF/A-1b um
# apt-get upgrade: Sicherheitsupdates von Debian, die das Basis-Image noch nicht enthält (#183)
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
    && apt-get install -y --no-install-recommends openssl ghostscript \
    && rm -rf /var/lib/apt/lists/*

# --- Build ---
FROM base AS build
# Versions-Infos fürs UI (aus CI: run_number + commit-sha); .git ist nicht im Image.
ARG APP_BUILD
ARG APP_SHA
ENV APP_BUILD=$APP_BUILD APP_SHA=$APP_SHA
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npx prisma generate && npm run build

# --- Runtime ---
FROM base AS runner
ENV NODE_ENV=production
# Texterkennung für gescannte PDFs (#148): ocrmypdf + Tesseract Deutsch/Englisch, rund 190 MB mehr.
# Ohne OCR bauen: docker build --build-arg OCR=false . (dann optional externer Dienst per HAVEWA_OCR_URL)
ARG OCR=true
RUN if [ "$OCR" = "true" ]; then       apt-get update && apt-get install -y --no-install-recommends ocrmypdf tesseract-ocr-deu tesseract-ocr-eng       && rm -rf /var/lib/apt/lists/*;     fi
# node_modules inkl. Prisma-CLI (für migrate deploy beim Start) übernehmen
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/messages ./messages
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/next.config.ts ./next.config.ts
# src/ + tsconfig: der Seed (tsx prisma/seed.ts) importiert aus ../src/lib
COPY --from=build /app/src ./src
COPY --from=build /app/tsconfig.json ./tsconfig.json

# Upload-Verzeichnis (per Volume gemountet)
RUN mkdir -p storage/documents

EXPOSE 3000
# AUTH_SECRET sicherstellen, Migrationen anwenden, optionalen Bootstrap (Demo-Seed / Admin
# aus Env) ausführen, dann Server starten.
COPY --from=build /app/deploy/docker-start.sh ./docker-start.sh
CMD ["sh", "./docker-start.sh"]
