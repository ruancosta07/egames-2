# Egames

Plataforma de e-commerce para hardware e periféricos gamer, construída com **Bun**, **Turborepo**, **NestJS 12**, **Drizzle ORM**, **PostgreSQL**, **Redis**, **BullMQ**, **Stripe** e **Cloudflare R2**.

---

## Visão Geral da Arquitetura

![Egames Platform: System Design](./docs/assets/system-design.svg)

---

## Fluxos Principais

### 1. Fluxo de Checkout, Cupons, Frete e Pagamento

![Egames Platform: Fluxo de Compra](./docs/assets/fluxo-compra.svg)

### 2. Fluxo Assíncrono de E-mails (BullMQ)

![Fluxo Assíncrono de E-mails (BullMQ)](./docs/assets/fluxo-emails.svg)

---

Para detalhes técnicos aprofundados sobre modelagem, consistência transacional e trade-offs, consulte [docs/SYSTEM_DESIGN.md](docs/SYSTEM_DESIGN.md).

---

## Como Rodar Localmente

```bash
# 1. Instalar dependências
bun install

# 2. Subir PostgreSQL e Redis
docker compose up -d

# 3. Aplicar schema, popular dados iniciais (opcional) e iniciar API em desenvolvimento
cd apps/api
bun run db:push
bun run db:seed   # Opcional: popula categorias, produtos, banners, cupons e conta admin
bun run dev
```

### Testes e Qualidade

```bash
cd apps/api
bun run test      # Testes unitários (Vitest)
bun run test:e2e  # Testes E2E (Vitest + Supertest)
bun run lint      # Lint (Oxlint)
```
