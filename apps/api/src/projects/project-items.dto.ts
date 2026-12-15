import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsNotEmpty, IsNumber, IsOptional, IsString, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { SanitizeText } from '../common/validation.transformers';

export class ProjectItemLineDto {
  @IsOptional()
  @IsString()
  skuId?: string;

  /** The name or code of the item, when it was typed or came from Excel */
  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(200, { message: 'An item name can have 200 letters at most.' })
  name?: string;

  /** For one product */
  @IsNumber({ maxDecimalPlaces: 4 }, { message: 'Enter each quantity as a number, with 4 decimals at most.' })
  @Min(0.0001, { message: 'Each quantity must be more than zero.' })
  @Max(1000000, { message: 'A quantity is too large.' })
  quantity!: number;

  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(200, { message: 'A note can have 200 letters at most.' })
  note?: string;
}

export class SaveProjectItemsDto {
  @IsOptional()
  @IsString()
  projectId?: string;

  /** A new project, or the name of one that is there */
  @SanitizeText()
  @IsOptional()
  @IsString()
  @MaxLength(120, { message: 'A project name can have 120 letters at most.' })
  projectName?: string;

  @IsOptional()
  @IsString()
  customerId?: string;

  @SanitizeText()
  @IsString()
  @IsNotEmpty({ message: 'Enter the product you want to build.' })
  @MaxLength(60, { message: 'A product name can have 60 letters at most.' })
  product!: string;

  /** The name it had, when a product that is there is changed */
  @IsOptional()
  @IsString()
  oldProduct?: string;

  @IsNumber({ maxDecimalPlaces: 4 }, { message: 'Enter how many you want to build.' })
  @Min(0.0001, { message: 'Enter how many you want to build.' })
  @Max(1000000, { message: 'That is too many to build.' })
  count!: number;

  /** Items that are not in the inventory are added to it */
  @IsOptional()
  @IsBoolean()
  addNew?: boolean;

  @IsArray()
  @ArrayMinSize(1, { message: 'Add at least one item.' })
  @ArrayMaxSize(1000, { message: 'One product can have 1000 items at most.' })
  @ValidateNested({ each: true })
  @Type(() => ProjectItemLineDto)
  items!: ProjectItemLineDto[];
}

export class RemoveProjectProductDto {
  @IsString()
  product!: string;
}
