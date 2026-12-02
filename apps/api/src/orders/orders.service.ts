import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDrizzle } from '@nestjs/drizzle';
import { and, eq, inArray } from 'drizzle-orm';
import { MailService } from '../common/services/mail.service.js';
import type { JwtUserPayload } from '../common/types/auth.types.js';
import {
  cartItems,
  carts,
  type Database,
  orderItems,
  orders,
  products,
} from '../database/schema.js';
import { UsersService } from '../users/users.service.js';
import { ConfirmOrderDto, CreateOrderDto } from './dto/orders.dto.js';

@Injectable()
export class OrdersService {
  constructor(
    @InjectDrizzle() private readonly db: Database,
    private readonly usersService: UsersService,
    private readonly mailService: MailService,
  ) {}

  async listUserOrders(userId: string) {
    return this.usersService.getOrders(userId);
  }

  async createOrder(userId: string, dto: CreateOrderDto) {
    const cart = await this.usersService.getCart(userId);

    let itemsToInsert: Array<{
      productId: string;
      title: string;
      price: string;
      oldPrice: string | null;
      images: string[];
      slug: string;
      quantity: number;
    }> = [];

    if (dto.items && dto.items.length > 0) {
      const productIds = dto.items.map((item) => item.productId);
      const foundProducts = await this.db
        .select()
        .from(products)
        .where(inArray(products.id, productIds));

      const productMap = new Map(foundProducts.map((p) => [p.id, p]));

      itemsToInsert = dto.items.map((item) => {
        const product = productMap.get(item.productId);
        if (!product) {
          throw new NotFoundException(
            `Produto ${item.productId} não encontrado`,
          );
        }
        return {
          productId: product.id,
          title: product.title,
          price: product.price,
          oldPrice: product.oldPrice,
          images: product.images,
          slug: product.slug,
          quantity: item.quantity,
        };
      });
    } else {
      if (cart.length === 0) {
        throw new BadRequestException('Carrinho vazio');
      }
      itemsToInsert = cart.map((item) => ({
        productId: item.id,
        title: item.title,
        price: item.price,
        oldPrice: item.oldPrice,
        images: item.images,
        slug: item.slug,
        quantity: item.quantity,
      }));
    }

    const computedTotal =
      dto.total ??
      itemsToInsert
        .reduce((sum, item) => sum + Number(item.price) * item.quantity, 0)
        .toFixed(2);

    const computedDiscount =
      dto.discount ??
      itemsToInsert
        .reduce(
          (sum, item) =>
            sum + Number(item.oldPrice ?? item.price) * item.quantity,
          0,
        )
        .toFixed(2);

    const createdOrder = await this.db.transaction(async (tx) => {
      const [order] = await tx
        .insert(orders)
        .values({
          userId,
          status: 'pending',
          total: computedTotal,
          discount: computedDiscount,
        })
        .returning();

      await tx.insert(orderItems).values(
        itemsToInsert.map((item) => ({
          orderId: order.id,
          ...item,
        })),
      );

      return order;
    });

    const userOrders = await this.usersService.getOrders(userId);
    return {
      message: 'Pedido finalizado com sucesso',
      orderId: createdOrder.id,
      orders: userOrders,
      cart,
    };
  }

  async confirmOrder(
    user: JwtUserPayload,
    orderId: string,
    dto: ConfirmOrderDto,
  ) {
    const [existingOrder] = await this.db
      .select()
      .from(orders)
      .where(and(eq(orders.id, orderId), eq(orders.userId, user.id)))
      .limit(1);

    if (!existingOrder) {
      throw new NotFoundException('Pedido não encontrado');
    }

    await this.db.transaction(async (tx) => {
      await tx
        .update(orders)
        .set({
          status: 'finished',
          paymentMethod: dto.paymentMethod,
          ...(dto.shipAddress !== undefined && {
            shipAddress: dto.shipAddress,
          }),
          ...(dto.orderDate !== undefined && { orderDate: dto.orderDate }),
          ...(dto.shipTax !== undefined && { shipTax: dto.shipTax }),
          ...(dto.total !== undefined && { total: dto.total }),
          ...(dto.discount !== undefined && { discount: dto.discount }),
        })
        .where(and(eq(orders.id, orderId), eq(orders.userId, user.id)));

      const [userCart] = await tx
        .select({ id: carts.id })
        .from(carts)
        .where(eq(carts.userId, user.id))
        .limit(1);

      if (userCart) {
        await tx.delete(cartItems).where(eq(cartItems.cartId, userCart.id));
      }
    });

    const [userOrders, cart] = await Promise.all([
      this.usersService.getOrders(user.id),
      this.usersService.getCart(user.id),
    ]);

    const confirmedOrder = userOrders.find((o) => o.id === orderId);
    if (confirmedOrder) {
      await this.mailService.sendOrderConfirmationEmail(user.email, {
        customerName: user.name,
        orderId: confirmedOrder.id,
        paymentMethod: confirmedOrder.paymentMethod ?? dto.paymentMethod,
        orderDate: confirmedOrder.orderDate ?? undefined,
        items: confirmedOrder.items.map((item) => ({
          title: item.title,
          quantity: item.quantity,
          price: item.price,
        })),
        total: confirmedOrder.total,
        shipTax: confirmedOrder.shipTax ?? undefined,
      });
    }

    return {
      message: 'Pedido atualizado com sucesso',
      orders: userOrders,
      cart,
    };
  }
}
