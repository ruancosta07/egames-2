# Egames

Plataforma de e-commerce para hardware e periféricos gamer, construída com **Bun**, **Turborepo**, **NestJS 12**, **Drizzle ORM**, **PostgreSQL**, **Redis**, **BullMQ**, **Stripe** e **Cloudflare R2**.

---

## Visão Geral da Arquitetura

```mermaid
flowchart LR
  Client["🖥️ Web / Mobile Client"]

  subgraph API["⚙️ NestJS 12 API (apps/api)"]
    Guards["AuthGuard / AdminGuard / RateLimitGuard"]
    Modules["Domínios: Auth · Products · Banners · Coupons · Shipping · Orders · Payments"]
    QueueProd["MailService (Producer)"]
  end

  subgraph Data["🗄️ Persistência & Cache"]
    PG[("PostgreSQL\n(Drizzle ORM)")]
    Redis[("Redis\n(Cache · Rate Limit · BullMQ)")]
  end

  subgraph Workers["⚡ Processamento Assíncrono"]
    BullMQ["BullMQ (fila: emails)"]
    EmailProc["EmailProcessor\n(React Email + Nodemailer)"]
  end

  subgraph External["☁️ Serviços Externos"]
    Stripe["Stripe\n(Checkout · Webhooks · Refunds)"]
    R2["Cloudflare R2\n(Imagens WebP)"]
    SMTP["SMTP Server"]
  end

  Client -->|REST / HTTPS| Guards --> Modules
  Modules -->|Transações & Queries| PG
  Modules -->|Cache & Rate Limit| Redis
  Modules -->|Upload / Delete| R2
  Modules -->|Checkout & Refunds| Stripe
  Stripe -->|Signed Webhooks| Modules
  Modules --> QueueProd -->|Enqueue Job| BullMQ
  BullMQ <-->|Estado da Fila| Redis
  BullMQ -->|Consume| EmailProc -->|Send| SMTP
```

---

## Fluxos Principais

### 1. Fluxo de Checkout, Cupons, Frete e Pagamento

```mermaid
flowchart LR
  User["🛒 Cliente"]

  subgraph Quote["1. Cotação de Frete"]
    ShipCtrl["POST /shipping/quote"]
    RedisCache[("Redis Cache\nTTL 30m")]
    CalcShip["Calcula PAC · SEDEX · Expresso"]
  end

  subgraph Checkout["2. Validação & Checkout"]
    PayCtrl["POST /orders/:id/checkout"]
    Validate["Valida Pedido · Estoque\nCupom (validade/usos/produtos) · Frete"]
    PG[("PostgreSQL")]
    StripeAPI["Stripe Checkout Session"]
  end

  subgraph Webhook["3. Confirmação Assíncrona"]
    StripeWH["Webhook\ncheckout.session.completed"]
    Confirm["Confirma Pedido · Baixa Estoque\nIncrementa Cupom"]
    EmailQ["BullMQ (emails)\norder_confirmation"]
  end

  User -->|CEP + itens| ShipCtrl --> RedisCache
  RedisCache -->|Cache miss| CalcShip --> RedisCache
  RedisCache -->|Opções| User

  User -->|Cupom + Frete| PayCtrl --> Validate
  Validate <--> PG
  Validate -->|Total server-side| StripeAPI -->|checkoutUrl| User

  StripeAPI -->|Evento assinado| StripeWH --> Confirm
  Confirm --> PG
  Confirm -->|Enqueue| EmailQ
```

### 2. Fluxo Assíncrono de E-mails (BullMQ)

```mermaid
flowchart LR
  Trigger["Evento HTTP / Webhook\n(Cadastro · Reset · Pedido)"] --> MailSvc["MailService"]
  MailSvc -->|add job| Q["Fila 'emails' (Redis)\n3 tentativas · backoff exponencial"]
  Q --> Worker["EmailProcessor (@Processor)"]
  Worker --> Render["React Email\n(HTML + PlainText)"]
  Render --> SMTP["Nodemailer SMTP"]
  SMTP -->|Falha transitória| Q
```

### 3. Fluxo de Banners e Mídia (Cloudflare R2)

```mermaid
flowchart LR
  Admin["Admin (AuthGuard + AdminGuard)"] -->|Multipart Upload| BannersCtrl["BannersController"]
  BannersCtrl --> Sharp["StorageService (Sharp -> WebP)"]
  Sharp -->|Upload| Bucket["Cloudflare R2 (banners/)"]
  Bucket -->|Public URL| DB[("PostgreSQL (banners)")]
  Storefront["Vitrine Pública (GET /banners)"] -->|Filtra ativos + janela startsAt/endsAt + displayOrder| DB
```

---

Para detalhes técnicos aprofundados sobre modelagem, consistência transacional e trade-offs, consulte [docs/SYSTEM_DESIGN.md](docs/SYSTEM_DESIGN.md).

---

## Como Rodar Localmente

```bash
# 1. Instalar dependências
bun install

# 2. Subir PostgreSQL e Redis
docker compose up -d

# 3. Aplicar schema e iniciar API em desenvolvimento
cd apps/api
bun run db:push
bun run dev
```

### Testes e Qualidade

```bash
cd apps/api
bun run test      # Testes unitários (Vitest)
bun run test:e2e  # Testes E2E (Vitest + Supertest)
bun run lint      # Lint (Oxlint)
```
