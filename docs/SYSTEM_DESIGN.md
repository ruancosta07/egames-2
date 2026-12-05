# System Design — Egames Platform

## 1. Visão Geral

A plataforma **Egames** é um e-commerce de hardware e periféricos gamer estruturado em um monorepo (`apps/api` + `apps/web`), utilizando **Bun** como runtime e gerenciador de pacotes, **Turborepo** para orquestração de builds/testes, **NestJS 12** no backend, **Drizzle ORM + PostgreSQL** para persistência relacional, **Redis + BullMQ** para cache e processamento assíncrono, **Cloudflare R2** para mídia e **Stripe** para pagamentos.

---

## 2. Arquitetura de Alto Nível

```mermaid
flowchart LR
  Client["Web / Mobile Client"] -->|HTTP / REST| API["NestJS 12 API (apps/api)"]
  API -->|Drizzle ORM| PG["PostgreSQL"]
  API -->|Cache / Rate Limit / BullMQ| Redis["Redis"]
  API -->|Enqueue Jobs| BullMQ["BullMQ (emails queue)"]
  BullMQ -->|Worker| EmailProc["EmailProcessor (React Email + Nodemailer)"]
  API -->|Upload / Delete Media| Storage["Cloudflare R2"]
  API -->|Checkout / Refunds| Stripe["Stripe API"]
  Stripe -->|Signed Webhooks| API
```

---

## 3. Decisões Arquiteturais

### 3.1. Persistência e Modelagem (PostgreSQL + Drizzle ORM)
- **Schema modular**: cada domínio (`users`, `products`, `orders`, `banners`, `coupons`) define seu próprio arquivo `*.schema.ts` e é reexportado em `apps/api/src/database/schema.ts`.
- **Consistência transacional**: criação de pedidos, reserva/baixa de estoque e reordenação de banners utilizam transações (`db.transaction`) para evitar race conditions.

### 3.2. Filas Assíncronas (BullMQ + Redis)
- **Desacoplamento de I/O**: envios de e-mail transacionais (`welcome`, `password_reset`, `magic_link`, `order_confirmation`, `order_status`) são enfileirados na fila `emails` pelo `MailService`.
- **Resiliência**: `EMAIL_QUEUE_DEFAULT_JOB_OPTIONS` configura 3 tentativas com backoff exponencial (`2000ms`), retenção limitada de jobs concluídos (`100`) e falhos (`500`).
- **Isolamento em testes**: em `VITEST=true` ou `NODE_ENV=test`, o `BullModule` não abre conexões Redis, evitando travamentos no shutdown dos testes.

### 3.3. Pagamentos e Webhooks (Stripe)
- **Checkout Session**: o servidor calcula preços, aplica regras de cupom (`CouponsService`) e frete (`ShippingService`), nunca confiando em valores enviados pelo cliente.
- **Idempotência**: webhooks assinados da Stripe são validados via `stripe-signature` e processados de forma idempotente.

### 3.4. Cotação de Frete e Cache (Redis)
- `POST /shipping/quote` calcula opções de frete (`PAC`, `SEDEX`, `Expresso`) com base no CEP e itens, armazenando o resultado no Redis com TTL de 30 minutos (`shipping:quote:<cep>:<itemsHash>`).

### 3.5. Armazenamento de Mídia (Cloudflare R2)
- Imagens de produtos e banners passam pelo `StorageService`, com compressão opcional para WebP via `sharp` antes do upload para o bucket configurado no Cloudflare R2.

### 3.6. Segurança e Observabilidade
- **Autenticação**: JWT (`AuthGuard`), OAuth2 (Google/GitHub) e Magic Link.
- **Autorização**: `AdminGuard` protege rotas administrativas (`/banners/admin`, `/coupons`, `/orders/admin`, etc.).
- **Rate Limiting**: `RateLimitGuard` global apoiado no Redis.
- **Documentação**: OpenAPI/Swagger + Scalar API Reference.
