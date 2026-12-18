# Initiative Workbench

A personal workspace for running many Claude Code agents, organized around initiatives. See [docs/PLAN.md](docs/PLAN.md) for the design and [docs/running.md](docs/running.md) to run it.

```sh
pnpm install && pnpm build && pnpm start   # http://127.0.0.1:4317
pnpm workbench start                          # the same, in the background: sessions keep running after you close it
pnpm verify                                # everything an agent must pass
```
