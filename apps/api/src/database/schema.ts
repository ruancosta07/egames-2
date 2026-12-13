import { defineRelations } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import {
  orderItems,
  orders,
  payments,
  stripeWebhookEvents,
} from '../orders/orders.schema.js';
import {
  categories,
  productComments,
  products,
} from '../products/products.schema.js';
import {
  cartItems,
  carts,
  favoriteItems,
  favorites,
  userListItems,
  userLists,
} from '../users/user-items.schema.js';
import {
  oauthAccounts,
  userAddresses,
  users,
} from '../users/users.schema.js';

export const relations = defineRelations(
  {
    users,
    oauthAccounts,
    userAddresses,
    carts,
    cartItems,
    favorites,
    favoriteItems,
    userLists,
    userListItems,
    products,
    categories,
    productComments,
    orders,
    orderItems,
    payments,
    stripeWebhookEvents,
  },
  (r) => ({
    users: {
      oauthAccounts: r.many.oauthAccounts({
        from: r.users.id,
        to: r.oauthAccounts.userId,
      }),
      addresses: r.many.userAddresses({
        from: r.users.id,
        to: r.userAddresses.userId,
      }),
      cart: r.one.carts({
        from: r.users.id,
        to: r.carts.userId,
      }),
      favorites: r.one.favorites({
        from: r.users.id,
        to: r.favorites.userId,
      }),
      lists: r.many.userLists({
        from: r.users.id,
        to: r.userLists.userId,
      }),
      orders: r.many.orders({
        from: r.users.id,
        to: r.orders.userId,
      }),
      comments: r.many.productComments({
        from: r.users.id,
        to: r.productComments.userId,
      }),
    },
    oauthAccounts: {
      user: r.one.users({
        from: r.oauthAccounts.userId,
        to: r.users.id,
        optional: false,
      }),
    },
    userAddresses: {
      user: r.one.users({
        from: r.userAddresses.userId,
        to: r.users.id,
        optional: false,
      }),
    },
    carts: {
      user: r.one.users({
        from: r.carts.userId,
        to: r.users.id,
        optional: false,
      }),
      items: r.many.cartItems({
        from: r.carts.id,
        to: r.cartItems.cartId,
      }),
    },
    cartItems: {
      cart: r.one.carts({
        from: r.cartItems.cartId,
        to: r.carts.id,
        optional: false,
      }),
      product: r.one.products({
        from: r.cartItems.productId,
        to: r.products.id,
        optional: false,
      }),
    },
    favorites: {
      user: r.one.users({
        from: r.favorites.userId,
        to: r.users.id,
        optional: false,
      }),
      items: r.many.favoriteItems({
        from: r.favorites.id,
        to: r.favoriteItems.favoriteId,
      }),
    },
    favoriteItems: {
      favorite: r.one.favorites({
        from: r.favoriteItems.favoriteId,
        to: r.favorites.id,
        optional: false,
      }),
      product: r.one.products({
        from: r.favoriteItems.productId,
        to: r.products.id,
        optional: false,
      }),
    },
    userLists: {
      user: r.one.users({
        from: r.userLists.userId,
        to: r.users.id,
        optional: false,
      }),
      items: r.many.userListItems({
        from: r.userLists.id,
        to: r.userListItems.listId,
      }),
    },
    userListItems: {
      list: r.one.userLists({
        from: r.userListItems.listId,
        to: r.userLists.id,
        optional: false,
      }),
      product: r.one.products({
        from: r.userListItems.productId,
        to: r.products.id,
        optional: false,
      }),
    },
    categories: {
      products: r.many.products({
        from: r.categories.id,
        to: r.products.categoryId,
      }),
    },
    products: {
      categoryEntity: r.one.categories({
        from: r.products.categoryId,
        to: r.categories.id,
      }),
      comments: r.many.productComments({
        from: r.products.id,
        to: r.productComments.productId,
      }),
      cartItems: r.many.cartItems({
        from: r.products.id,
        to: r.cartItems.productId,
      }),
      favoriteItems: r.many.favoriteItems({
        from: r.products.id,
        to: r.favoriteItems.productId,
      }),
      userListItems: r.many.userListItems({
        from: r.products.id,
        to: r.userListItems.productId,
      }),
      orderItems: r.many.orderItems({
        from: r.products.id,
        to: r.orderItems.productId,
      }),
    },
    productComments: {
      product: r.one.products({
        from: r.productComments.productId,
        to: r.products.id,
        optional: false,
      }),
      user: r.one.users({
        from: r.productComments.userId,
        to: r.users.id,
      }),
    },
    orders: {
      user: r.one.users({
        from: r.orders.userId,
        to: r.users.id,
        optional: false,
      }),
      items: r.many.orderItems({
        from: r.orders.id,
        to: r.orderItems.orderId,
      }),
      payments: r.many.payments({
        from: r.orders.id,
        to: r.payments.orderId,
      }),
    },
    payments: {
      order: r.one.orders({
        from: r.payments.orderId,
        to: r.orders.id,
        optional: false,
      }),
      user: r.one.users({
        from: r.payments.userId,
        to: r.users.id,
        optional: false,
      }),
    },
    orderItems: {
      order: r.one.orders({
        from: r.orderItems.orderId,
        to: r.orders.id,
        optional: false,
      }),
      product: r.one.products({
        from: r.orderItems.productId,
        to: r.products.id,
      }),
    },
  }),
);

export type Database = NodePgDatabase<typeof relations>;

export * from '../banners/banners.schema.js';
export * from '../coupons/coupons.schema.js';
export * from '../orders/orders.schema.js';
export * from '../products/products.schema.js';
export * from '../users/user-items.schema.js';
export * from '../users/users.schema.js';
