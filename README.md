# Initiative Workbench

A personal workspace for running many Claude Code agents, organized around initiatives. See [docs/PLAN.md](docs/PLAN.md) for the design and [docs/running.md](docs/running.md) to run it.

```sh
pnpm install && pnpm build && pnpm start   # http://127.0.0.1:4317
pnpm verify                                # everything an agent must pass
```

Or with Docker Compose, reusing your Claude Code login (first-time folders and `.env`: [docs/running.md](docs/running.md#docker-compose)):

```sh
docker compose up -d --build                # http://127.0.0.1:4317
```
