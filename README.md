![Slide 16_9 - 1 (3) (1)](https://github.com/user-attachments/assets/8afa230a-2941-46e6-9bb0-a615a0f532e6)

<div>

![TailwindCSS](https://img.shields.io/badge/tailwindcss-%2338B2AC.svg?style=for-the-badge&logo=tailwind-css&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-000000?style=for-the-badge&logo=next.js&logoColor=white)
![NestJS](https://img.shields.io/badge/NestJS-E0234E?style=for-the-badge&logo=nestjs&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-316192?style=for-the-badge&logo=postgresql&logoColor=white)
![Bun](https://img.shields.io/badge/Bun-000000?style=for-the-badge&logo=bun&logoColor=white)
![Turborepo](https://img.shields.io/badge/Turborepo-EF4444?style=for-the-badge&logo=turborepo&logoColor=white)

</div>

# Egames | Ecommerce gamer moderno

O projeto egames é um ecommerce moderno voltado para venda de itens gamers, onde os usuários podem criar sua conta, fazer login (email/senha ou OAuth com Google e GitHub), adicionar produtos no carrinho e em seus favoritos, além de finalizar suas compras e avaliar os produtos comprados.

As principais funcionalidades do projeto são:

- Criação de conta e autenticação via JWT ou OAuth 2.0 (Google / GitHub)
- Recuperação de senha e emails transacionais com React Email
- Modo escuro e claro
- Carrinho de compras
- Lista de favoritos
- Finalização das compras
- Avaliação de produtos comprados

Para acessar o projeto <a href="https://ruancosta-egames-2.vercel.app/">clique aqui</a>

## Estrutura do monorepo (Turborepo + Bun)

- [`apps/web`](./apps/web) — Frontend em Next.js 16 + React 19 + TailwindCSS
- [`apps/api`](./apps/api) — API REST em NestJS 12 + Drizzle ORM (PostgreSQL) + Bun + Supabase Storage
  - Scalar API Reference em `/docs`
  - Swagger UI em `/api-docs`
  - OpenAPI JSON / YAML em `/openapi.json` e `/openapi.yaml`

## Como executar localmente

```bash
# Instalar dependências de todo o workspace com Bun
bun install

# Configurar variáveis de ambiente da API
cp apps/api/.env.example apps/api/.env

# Rodar web e api simultaneamente com Turborepo
bun dev

# Build de produção
bun run build

# Lint
bun run lint

# Testes
bun run test
```
