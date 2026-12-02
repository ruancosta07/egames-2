![Slide 16_9 - 1 (3) (1)](https://github.com/user-attachments/assets/8afa230a-2941-46e6-9bb0-a615a0f532e6)

<div>

![TailwindCSS](https://img.shields.io/badge/tailwindcss-%2338B2AC.svg?style=for-the-badge&logo=tailwind-css&logoColor=white)
![React](https://img.shields.io/badge/react-%2320232a.svg?style=for-the-badge&logo=react&logoColor=%2361DAFB)
![React Query](https://img.shields.io/badge/-React%20Query-FF4154?style=for-the-badge&logo=react%20query&logoColor=white)
![React Router](https://img.shields.io/badge/React_Router-CA4245?style=for-the-badge&logo=react-router&logoColor=white)
![NodeJS](https://img.shields.io/badge/node.js-6DA55F?style=for-the-badge&logo=node.js&logoColor=white)
![Express.js](https://img.shields.io/badge/express.js-%23404d59.svg?style=for-the-badge&logo=express&logoColor=%2361DAFB)
![MongoDB](https://img.shields.io/badge/MongoDB-%234ea94b.svg?style=for-the-badge&logo=mongodb&logoColor=white)
![Turborepo](https://img.shields.io/badge/Turborepo-EF4444?style=for-the-badge&logo=turborepo&logoColor=white)

</div>

# Egames | Ecommerce gamer moderno

O projeto egames é um ecommerce moderno voltado para venda de itens gamers, onde os usuários podem criar sua conta, fazer login, adicionar produtos no carrinho e em seus favoritos, além de também finalizar suas compras e avaliar os produtos comprados.

As principais funcionalidades do projeto são:

- Criação de conta
- Login e recuperação de senha
- Modo escuro e claro
- Carrinho de compras
- Lista de favoritos
- Finalização das compras
- Avaliação de produtos comprados

Para acessar o projeto <a href="https://ruancosta-egames-2.vercel.app/">clique aqui</a>

## Estrutura do monorepo (Turborepo)

- [`apps/web`](./apps/web) — Frontend em React + Vite + TailwindCSS (`egames_front`)
- [`apps/api`](./apps/api) — API REST em Node.js + Express + MongoDB + Supabase (`egames_api`, Swagger em `/api-docs`)

## Como executar localmente

```bash
# Instalar dependências de todo o workspace
pnpm install

# Configurar variáveis de ambiente da API
cp apps/api/.env.example apps/api/.env

# Rodar web e api simultaneamente com Turborepo
pnpm dev

# Build de produção
pnpm build

# Lint
pnpm lint
```
