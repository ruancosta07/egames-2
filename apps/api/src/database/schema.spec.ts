import { drizzle } from 'drizzle-orm/node-postgres';
import { type Database, relations } from './schema.js';

describe('PostgreSQL Drizzle Relations', () => {
  const db: Database = drizzle({
    client: {} as never,
    relations,
  });

  it('defines bidirectional relations for users, carts, favorites, lists, and orders', () => {
    expect(Object.keys(relations.users.relations)).toEqual(
      expect.arrayContaining([
        'cart',
        'favorites',
        'lists',
        'orders',
        'oauthAccounts',
        'addresses',
      ]),
    );
    expect(Object.keys(relations.carts.relations)).toEqual(
      expect.arrayContaining(['user', 'items']),
    );
    expect(Object.keys(relations.cartItems.relations)).toEqual(
      expect.arrayContaining(['cart', 'product']),
    );
    expect(Object.keys(relations.favorites.relations)).toEqual(
      expect.arrayContaining(['user', 'items']),
    );
    expect(Object.keys(relations.favoriteItems.relations)).toEqual(
      expect.arrayContaining(['favorite', 'product']),
    );
    expect(Object.keys(relations.userLists.relations)).toEqual(
      expect.arrayContaining(['user', 'items']),
    );
    expect(Object.keys(relations.userListItems.relations)).toEqual(
      expect.arrayContaining(['list', 'product']),
    );
    expect(Object.keys(relations.orders.relations)).toEqual(
      expect.arrayContaining(['user', 'items']),
    );
    expect(Object.keys(relations.orderItems.relations)).toEqual(
      expect.arrayContaining(['order', 'product']),
    );
  });

  it('builds PostgreSQL relational SQL from users -> cart/favorites/lists/orders -> items', () => {
    const { sql: userSql } = db.query.users
      .findFirst({
        where: { id: '00000000-0000-0000-0000-000000000001' },
        with: {
          cart: {
            with: {
              items: {
                with: {
                  product: true,
                },
              },
            },
          },
          favorites: {
            with: {
              items: {
                with: {
                  product: true,
                },
              },
            },
          },
          lists: {
            with: {
              items: {
                with: {
                  product: true,
                },
              },
            },
          },
          orders: {
            with: {
              items: true,
            },
          },
        },
      })
      .toSQL();

    expect(userSql).toContain('from "users"');
    expect(userSql).toContain('from "carts"');
    expect(userSql).toContain('from "cart_items"');
    expect(userSql).toContain('from "favorites"');
    expect(userSql).toContain('from "favorite_items"');
    expect(userSql).toContain('from "user_lists"');
    expect(userSql).toContain('from "user_list_items"');
    expect(userSql).toContain('from "products"');
    expect(userSql).toContain('from "orders"');
    expect(userSql).toContain('from "order_items"');

    const { sql: orderSql } = db.query.orders
      .findMany({
        where: { userId: '00000000-0000-0000-0000-000000000001' },
        orderBy: { createdAt: 'desc' },
        with: { items: true },
      })
      .toSQL();

    expect(orderSql).toContain('from "orders"');
    expect(orderSql).toContain('from "order_items"');
    expect(orderSql).toContain('"order_id"');
  });
});
