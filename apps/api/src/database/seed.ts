import 'dotenv/config';
import bcrypt from 'bcrypt';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import {
  banners,
  carts,
  categories,
  coupons,
  favorites,
  type NewProduct,
  products,
  relations,
  users,
} from './schema.js';

async function seed() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL não configurada para executar db:seed');
  }

  const pool = new Pool({ connectionString: databaseUrl });
  const db = drizzle({ client: pool, relations });

  try {
    console.log('Iniciando seed idempotente do banco Egames...');

    // 1. Conta Admin inicial
    const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? 'admin@egames.dev')
      .trim()
      .toLowerCase();
    const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? 'Admin@123456';

    const [existingAdmin] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, adminEmail))
      .limit(1);

    if (!existingAdmin) {
      const hashedPassword = await bcrypt.hash(adminPassword, 12);
      const [admin] = await db
        .insert(users)
        .values({
          name: 'Admin Egames',
          email: adminEmail,
          password: hashedPassword,
          role: 'admin',
          emailVerified: true,
          emailVerifiedAt: new Date(),
        })
        .returning({ id: users.id });

      await db.insert(carts).values({ userId: admin.id });
      await db.insert(favorites).values({ userId: admin.id });
      console.log(`Admin criado: ${adminEmail}`);
    } else {
      console.log(`Admin já existente: ${adminEmail}`);
    }

    // 2. Categorias (departamentos e marcas)
    const seedCategories = [
      {
        name: 'Periféricos',
        slug: 'perifericos',
        description: 'Teclados mecânicos, mouses, headsets e mousepads',
        type: 'department' as const,
      },
      {
        name: 'Hardware',
        slug: 'hardware',
        description: 'Placas de vídeo, processadores, memórias e SSDs',
        type: 'department' as const,
      },
      {
        name: 'Monitores',
        slug: 'monitores',
        description: 'Monitores gamer de alta taxa de atualização',
        type: 'department' as const,
      },
      {
        name: 'HyperX',
        slug: 'hyperx',
        description: 'Loja oficial HyperX',
        type: 'brand' as const,
      },
      {
        name: 'Logitech G',
        slug: 'logitech-g',
        description: 'Loja oficial Logitech G',
        type: 'brand' as const,
      },
    ];

    const categoryMap = new Map<string, string>();
    for (const cat of seedCategories) {
      await db
        .insert(categories)
        .values(cat)
        .onConflictDoNothing({ target: categories.slug });

      const [found] = await db
        .select({ id: categories.id })
        .from(categories)
        .where(eq(categories.slug, cat.slug))
        .limit(1);

      if (found) {
        categoryMap.set(cat.slug, found.id);
      }
    }

    // 3. Produtos iniciais
    const seedProducts: NewProduct[] = [
      {
        title: 'Headset Gamer HyperX Cloud Alpha Wireless',
        slug: 'headset-gamer-hyperx-cloud-alpha-wireless',
        description:
          'Headset gamer sem fio com até 300 horas de bateria e drivers Dual Chamber de 50mm.',
        price: '899.90',
        oldPrice: '1099.90',
        category: 'perifericos',
        categoryId: categoryMap.get('perifericos') ?? null,
        section: 'ofertas',
        tags: ['headset', 'wireless', 'hyperx', 'fps'],
        specifications: {
          Drivers: '50mm Neodímio Dual Chamber',
          Bateria: 'Até 300 horas',
          Conexão: 'Wireless 2.4GHz USB-C',
        },
        images: ['https://cdn.egames.dev/products/hyperx-cloud-alpha.webp'],
        stockQuantity: 25,
        weightGrams: 480,
        heightCm: 22,
        widthCm: 19,
        lengthCm: 11,
      },
      {
        title: 'Mouse Gamer Logitech G Pro X Superlight 2',
        slug: 'mouse-gamer-logitech-g-pro-x-superlight-2',
        description:
          'Mouse competitivo ultraleve de 60g com sensor HERO 2 de 32.000 DPI e switches híbridos LIGHTFORCE.',
        price: '799.00',
        oldPrice: '899.00',
        category: 'perifericos',
        categoryId: categoryMap.get('perifericos') ?? null,
        section: 'mais-vendidos',
        tags: ['mouse', 'wireless', 'logitech', 'esports'],
        specifications: {
          Sensor: 'HERO 2 (32.000 DPI)',
          Peso: '60g',
          PollingRate: '4000Hz',
        },
        images: ['https://cdn.egames.dev/products/g-pro-superlight-2.webp'],
        stockQuantity: 40,
        weightGrams: 220,
        heightCm: 8,
        widthCm: 12,
        lengthCm: 17,
      },
      {
        title: 'Monitor Gamer 27" QHD 180Hz IPS',
        slug: 'monitor-gamer-27-qhd-180hz-ips',
        description:
          'Monitor IPS 27 polegadas QHD 1440p, 180Hz, 1ms GtG e suporte a FreeSync / G-Sync Compatible.',
        price: '1699.90',
        oldPrice: '1999.90',
        category: 'monitores',
        categoryId: categoryMap.get('monitores') ?? null,
        section: 'destaques',
        tags: ['monitor', '180hz', 'qhd', 'ips'],
        specifications: {
          Resolução: '2560x1440 (QHD)',
          Painel: 'Fast IPS 180Hz',
          Resposta: '1ms GtG',
        },
        images: ['https://cdn.egames.dev/products/monitor-27-qhd.webp'],
        stockQuantity: 12,
        weightGrams: 5400,
        heightCm: 45,
        widthCm: 18,
        lengthCm: 68,
      },
      {
        title: 'Placa de Vídeo RTX 4070 Super 12GB GDDR6X',
        slug: 'placa-de-video-rtx-4070-super-12gb',
        description:
          'GPU arquitetura Ada Lovelace com DLSS 3.5, Ray Tracing de 3ª geração e 12GB GDDR6X.',
        price: '3999.00',
        oldPrice: null,
        category: 'hardware',
        categoryId: categoryMap.get('hardware') ?? null,
        section: 'lancamentos',
        tags: ['gpu', 'nvidia', 'rtx', 'ray-tracing'],
        specifications: {
          Memória: '12GB GDDR6X 192-bit',
          Interface: 'PCIe 4.0 x16',
          FonteRecomendada: '650W',
        },
        images: ['https://cdn.egames.dev/products/rtx-4070-super.webp'],
        stockQuantity: 8,
        weightGrams: 1350,
        heightCm: 16,
        widthCm: 24,
        lengthCm: 36,
      },
    ];

    for (const prod of seedProducts) {
      const [existingProd] = await db
        .select({ id: products.id })
        .from(products)
        .where(eq(products.slug, prod.slug))
        .limit(1);

      if (!existingProd) {
        await db.insert(products).values(prod);
      }
    }

    // 4. Banners iniciais
    const seedBanners = [
      {
        title: 'Semana Gamer Egames — Até 30% OFF',
        imageUrl: 'https://cdn.egames.dev/banners/semana-gamer.webp',
        linkUrl: '/produtos?section=ofertas',
        placement: 'hero',
        displayOrder: 0,
        isActive: true,
      },
      {
        title: 'Frete Grátis acima de R$ 299',
        imageUrl: 'https://cdn.egames.dev/banners/frete-gratis.webp',
        linkUrl: '/produtos',
        placement: 'secondary',
        displayOrder: 1,
        isActive: true,
      },
    ];

    for (const banner of seedBanners) {
      const [existingBanner] = await db
        .select({ id: banners.id })
        .from(banners)
        .where(eq(banners.title, banner.title))
        .limit(1);

      if (!existingBanner) {
        await db.insert(banners).values(banner);
      }
    }

    // 5. Cupons iniciais
    const seedCoupons = [
      {
        code: 'EGAMES10',
        discountType: 'percentage' as const,
        discountValue: '10.00',
        minOrderAmount: '100.00',
        maxUses: 500,
        isActive: true,
      },
      {
        code: 'BEMVINDO20',
        discountType: 'fixed' as const,
        discountValue: '20.00',
        minOrderAmount: '150.00',
        maxUses: 1000,
        isActive: true,
      },
    ];

    for (const coupon of seedCoupons) {
      await db
        .insert(coupons)
        .values(coupon)
        .onConflictDoNothing({ target: coupons.code });
    }

    console.log('Seed concluído com sucesso!');
  } finally {
    await pool.end();
  }
}

seed().catch((err) => {
  console.error('Erro ao executar db:seed:', err);
  process.exit(1);
});
