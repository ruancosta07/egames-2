import { Body, Controller, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { QuoteShippingDto } from './dto/quote-shipping.dto.js';
import { ShippingService } from './shipping.service.js';

@ApiTags('Shipping')
@Controller('shipping')
export class ShippingController {
  constructor(private readonly shippingService: ShippingService) {}

  @Post('quote')
  quote(@Body() dto: QuoteShippingDto) {
    return this.shippingService.quote(dto);
  }
}
