# ariane
Plateforme open source de gestion de projets de A à Z

## Installation

Ariane s'installe avec Docker Compose, HTTPS automatique compris : voir [docs/installation.md](docs/installation.md).

## Développement

Prérequis : Node 22 (`nvm use`), pnpm (`corepack enable`), Docker.

```sh
cp .env.example .env
docker compose up -d --wait
pnpm install
pnpm db:migrate
pnpm dev
```

Interface sur http://localhost:5173, API sur http://localhost:3000. Conventions de branches, commits et versions : [CONTRIBUTING.md](CONTRIBUTING.md).
