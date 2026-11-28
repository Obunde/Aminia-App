FROM node:22-alpine AS base
WORKDIR /app

ARG NEXT_PUBLIC_API_URL=http://localhost:4000
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}

COPY package*.json ./
RUN npm install

COPY next.config.ts tsconfig.json postcss.config.mjs* ./
COPY src ./src/

RUN npm run build

EXPOSE 3001

CMD ["npm", "run", "start"]
