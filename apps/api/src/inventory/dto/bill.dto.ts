import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class SaveBillLineDto {
  @IsIn(['goods', 'service'], { message: 'Line type should be goods or service.' })
  kind: 'goods' | 'service';

  @IsString()
  @IsOptional()
  @MaxLength(60)
  skuId?: string;

  @IsString()
  @IsOptional()
  @MaxLength(50, { message: 'Item code can be up to 50 characters.' })
  skuCode?: string;

  @IsString({ message: 'Enter the item name.' })
  @MaxLength(200, { message: 'Item name can be up to 200 characters.' })
  name: string;

  @IsString()
  @IsOptional()
  @MaxLength(8, { message: 'HSN / SAC can be up to 8 digits.' })
  hsnCode?: string;

  @IsString()
  @IsOptional()
  @MaxLength(20)
  unit?: string;

  @IsNumber({}, { message: 'Enter the quantity as a number.' })
  @Min(0, { message: 'Quantity cannot be negative.' })
  @Max(100000000)
  quantity: number;

  @IsNumber({}, { message: 'Enter the rate as a number.' })
  @Min(0, { message: 'Rate cannot be negative.' })
  @Max(1000000000)
  unitPrice: number;

  @IsNumber()
  @IsOptional()
  @Min(0)
  @Max(100, { message: 'Discount cannot be more than 100%.' })
  discountPct?: number;

  @IsNumber()
  @IsOptional()
  @Min(0)
  @Max(40, { message: 'GST rate cannot be more than 40%.' })
  taxRate?: number;

  @IsString()
  @IsOptional()
  @MaxLength(120)
  project?: string;

  @IsString()
  @IsOptional()
  @MaxLength(60)
  positionId?: string;
}

export class SaveBillDto {
  @IsIn(['draft', 'posted'], { message: 'Bill status should be draft or posted.' })
  @IsOptional()
  status?: 'draft' | 'posted';

  @IsString()
  @IsOptional()
  @MaxLength(60)
  supplierId?: string;

  @IsString()
  @IsOptional()
  @MaxLength(60, { message: 'Bill number can be up to 60 characters.' })
  invoiceNumber?: string;

  @IsDateString({}, { message: 'Enter a valid bill date.' })
  @IsOptional()
  invoiceDate?: string;

  @IsDateString({}, { message: 'Enter a valid due date.' })
  @IsOptional()
  dueDate?: string;

  @IsIn(['cgst_sgst', 'igst'], { message: 'GST type should be CGST + SGST or IGST.' })
  @IsOptional()
  taxType?: 'cgst_sgst' | 'igst';

  @IsString()
  @IsOptional()
  @MaxLength(60)
  warehouseId?: string;

  @IsNumber()
  @IsOptional()
  @Min(0)
  @Max(1000000000)
  otherCharges?: number;

  @IsNumber()
  @IsOptional()
  @Min(-100, { message: 'Round-off looks too large.' })
  @Max(100, { message: 'Round-off looks too large.' })
  roundOff?: number;

  @IsString()
  @IsOptional()
  @MaxLength(500)
  documentUrl?: string;

  @IsString()
  @IsOptional()
  @MaxLength(2000)
  notes?: string;

  @IsArray({ message: 'Add the bill items.' })
  @ArrayMaxSize(200, { message: 'A bill can have up to 200 items.' })
  @ValidateNested({ each: true })
  @Type(() => SaveBillLineDto)
  items: SaveBillLineDto[];
}

export class CancelBillDto {
  @IsString()
  @IsOptional()
  @MaxLength(300)
  reason?: string;
}

export class CheckBillPaymentDto {
  @IsBoolean({ message: 'Say whether the bill was paid.' })
  paid: boolean;
}
