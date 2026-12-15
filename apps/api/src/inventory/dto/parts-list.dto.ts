import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { IsValidProductName, SanitizeText } from '../../common/validation.transformers';

export class PartsListRowDto {
  @IsOptional()
  @IsString()
  skuId?: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @IsValidProductName()
  name?: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  category?: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  unit?: string;

  /** Materials: how many there are now (left out = not counted). Product: how many go into one. */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 }, { message: 'Enter each quantity as a number, with 4 decimals at most.' })
  @Min(0, { message: 'A quantity cannot be less than zero.' })
  @Max(1000000, { message: 'A quantity is too large.' })
  quantity?: number;
}

export class SavePartsListDto {
  @IsIn(['materials', 'product'])
  kind!: 'materials' | 'product';

  /** The product these parts make: one that is there, or the name of a new one */
  @IsOptional()
  @IsString()
  productId?: string;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @IsValidProductName()
  productName?: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'The list is empty.' })
  @ArrayMaxSize(1000, { message: 'A list can have 1000 rows at most.' })
  @ValidateNested({ each: true })
  @Type(() => PartsListRowDto)
  rows!: PartsListRowDto[];
}
