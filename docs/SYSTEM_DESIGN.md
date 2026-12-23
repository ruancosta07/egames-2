# System Design — Egames Platform

## 1. Visão Geral

A plataforma **Egames** é um e-commerce de hardware e periféricos gamer estruturado em um monorepo (`apps/api` + `apps/web`), utilizando **Bun** como runtime e gerenciador de pacotes, **Turborepo** para orquestração de builds/testes, **NestJS 12** no backend, **Drizzle ORM + PostgreSQL** para persistência relacional, **Redis + BullMQ** para cache e processamento assíncrono, **Cloudflare R2** para mídia e **Stripe** para pagamentos.

---

## 2. Arquitetura de Alto Nível

![Egames Platform: System Design](./assets/system-design.svg)

### Fluxo de Compra & Reserva de Estoque (30 min)

![Egames Platform: Fluxo de Compra](./assets/fluxo-compra.svg)

---

## 3. Decisões Arquiteturais

### 3.1. Persistência e Modelagem (PostgreSQL + Drizzle ORM)
- **Schema modular**: cada domínio (`users`, `categories`, `products`, `orders`, `banners`, `coupons`) define seu próprio arquivo `*.schema.ts` e é reexportado em `apps/api/src/database/schema.ts`.
- **Catálogo e Usuários**: produtos suportam entidade dedicada `categories`, paginação, filtros, ordenação e especificações técnicas; usuários suportam múltiplos endereços, CPF e telefone.
- **Consistência transacional**: criação de pedidos, reserva/baixa de estoque e reordenação de banners utilizam transações (`db.transaction`) para evitar race conditions.
- **Seed inicial**: o script `db:seed` (`apps/api/src/database/seed.ts`) popula categorias, produtos iniciais e usuário administrador configurável via variáveis de ambiente.

### 3.2. Filas Assíncronas (BullMQ + Redis) e E-mails (Amazon SES)
- **Desacoplamento de I/O**: envios de e-mail transacionais (`welcome`, `password_reset`, `magic_link`, `order_confirmation`, `order_status`) são enfileirados na fila `emails` pelo `MailService`.
- **Renderização e entrega**: o `EmailProcessor` renderiza templates **React Email** (HTML + texto) e realiza o envio via **Amazon SES** (`@aws-sdk/client-ses`).
- **Resiliência**: `EMAIL_QUEUE_DEFAULT_JOB_OPTIONS` configura 3 tentativas com backoff exponencial (`2000ms`), retenção limitada de jobs concluídos (`100`) e falhos (`500`).
- **Isolamento em testes**: em `VITEST=true` ou `NODE_ENV=test`, o `BullModule` não abre conexões Redis, evitando travamentos no shutdown dos testes.

### 3.3. Pagamentos e Webhooks (Stripe)
- **Checkout Session**: o servidor calcula preços, aplica regras de cupom (`CouponsService`) e frete (`ShippingService`), nunca confiando em valores enviados pelo cliente.
- **Métodos de pagamento**: suporte a **Cartão com parcelamento**, **PIX (com desconto à vista)** e **Boleto**.
- **Idempotência e webhooks assíncronos**: webhooks assinados da Stripe são validados via `stripe-signature` e processados de forma idempotente, incluindo eventos síncronos e assíncronos de boleto (`async_payment_succeeded` / `async_payment_failed`).

### 3.4. Cotação de Frete e Cache (Melhor Envio + Redis)
- `POST /shipping/quote` integra com a API do **Melhor Envio** considerando peso e dimensões dos itens, com fallback configurável em caso de indisponibilidade e regra de frete grátis alinhada para pedidos a partir de **R$ 299** (`>= R$ 299`).
- Os resultados são armazenados em cache no Redis com TTL de 30 minutos (`shipping:quote:<cep>:<itemsHash>`).

### 3.5. Armazenamento de Mídia (Cloudflare R2)
- Imagens de produtos e banners passam pelo `StorageService`, com compressão opcional para WebP via `sharp` antes do upload para o bucket configurado no Cloudflare R2.

### 3.6. Segurança e Observabilidade
- **Autenticação**: JWT (`AuthGuard`), OAuth2 (Google/GitHub) e Magic Link.
- **Autorização**: `AdminGuard` protege rotas administrativas (`/banners/admin`, `/coupons`, `/orders/admin`, etc.).
- **Rate Limiting**: `RateLimitGuard` global apoiado no Redis.
- **Observabilidade e Saúde**: endpoint `GET /health` verifica conectividade com PostgreSQL e Redis.
- **Documentação**: OpenAPI/Swagger + Scalar API Reference.
