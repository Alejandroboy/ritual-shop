import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { MoySkladService } from './moy-sklad.service';
import {
  ArrayMinSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

class GetByInnDto {
  @IsString() inn!: string;
}

class GetMetaBySkuDto {
  @IsString() sku!: string;
}

class InvoiceOutPositionDto {
  @IsString()
  sku!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  qty?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  priceMinor?: number;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  label?: string;

  @IsOptional()
  @IsString()
  orderId?: string;

  @IsOptional()
  @IsString()
  orderNumber?: string;
}

class CreateInvoiceOutDto {
  @IsString()
  counterpartyId!: string;

  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  orderIds!: string[];

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => InvoiceOutPositionDto)
  positions!: InvoiceOutPositionDto[];

  @IsOptional()
  @IsString()
  invoiceDescription?: string;
}

class AddOrdersToInvoiceDto {
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  orderIds!: string[];

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => InvoiceOutPositionDto)
  positions!: InvoiceOutPositionDto[];
}

class RemoveOrdersFromInvoiceDto {
  @IsArray()
  @ArrayMinSize(1)
  @IsString({ each: true })
  orderIds!: string[];
}

class PatchInvoiceOutDto {
  @IsOptional()
  @IsString()
  description?: string;
}

@Controller('moy-sklad')
export class MoySkladController {
  constructor(private readonly moySkladService: MoySkladService) {}

  @Get('sku/:sku')
  getMetaBySku(@Param() params: GetMetaBySkuDto) {
    return this.moySkladService.resolveAssortmentMetaBySku(params.sku);
  }

  @Post('invoiceout')
  createInvoiceOut(@Body() body: CreateInvoiceOutDto) {
    return this.moySkladService.createInvoiceOut({
      counterpartyId: body.counterpartyId,
      orderIds: body.orderIds,
      positions: body.positions,
      invoiceDescription: body.invoiceDescription,
    });
  }

  @Get('invoiceout/:id/detail')
  getInvoiceDetail(@Param('id') id: string) {
    return this.moySkladService.getInvoiceDetail(id);
  }

  @Get('invoiceout/:id')
  getInvoiceOut(@Param() params: { id: string }) {
    return this.moySkladService.getInvoiceOutById(params.id);
  }

  @Post('invoiceout/:id/add-orders')
  addOrdersToInvoice(
    @Param('id') id: string,
    @Body() body: AddOrdersToInvoiceDto,
  ) {
    return this.moySkladService.addOrdersToInvoice(id, {
      orderIds: body.orderIds,
      positions: body.positions,
    });
  }

  @Post('invoiceout/:id/remove-orders')
  removeOrdersFromInvoice(
    @Param('id') id: string,
    @Body() body: RemoveOrdersFromInvoiceDto,
  ) {
    return this.moySkladService.removeOrdersFromInvoice(id, body.orderIds);
  }

  @Patch('invoiceout/:id')
  patchInvoiceOut(@Param('id') id: string, @Body() body: PatchInvoiceOutDto) {
    return this.moySkladService.patchInvoiceOut(id, {
      description: body.description,
    });
  }

  @Get('orders/:orderId/invoice-publication-url')
  async getPublicationUrl(
    @Param('orderId') orderId: string,
    @Query('templateId') templateId: string,
  ) {
    const url =
      await this.moySkladService.getOrCreateOrderInvoicePublicationHtmlUrl(
        orderId,
        templateId,
      );
    return { url };
  }

  @Post('sync-templates-prices')
  async syncAll(
    @Body() body?: { stopOnError?: boolean; templateConcurrency?: number },
  ) {
    return this.moySkladService.syncAllTemplatesPricesFromMoysklad({
      stopOnError: body?.stopOnError ?? false,
      templateConcurrency: body?.templateConcurrency ?? 6,
    });
  }

  @Post(':id/sync-moysklad-prices')
  async syncPrices(@Param('id') id: string) {
    const templateId = Number(id);
    return this.moySkladService.syncTemplatePricesFromMoysklad({
      templateId,
      concurrency: 6,
    });
  }

  // Keep last: catches arbitrary INN paths
  @Get(':inn')
  getByInn(@Param() params: GetByInnDto) {
    return this.moySkladService.findCounterpartyIdByInn(params.inn);
  }
}
