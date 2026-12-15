import { IsArray, IsBoolean, IsNotEmpty, IsObject, IsOptional, IsString, MaxLength } from 'class-validator';

export class SaveFlowDto {
  @IsString() @IsNotEmpty({ message: 'Give the flow a name.' }) @MaxLength(100) name: string;
  @IsObject() trigger: { event: string; sources?: string[]; status?: string }; // checked by cleanTrigger
  @IsArray() steps: any[]; // checked by cleanSteps
  @IsBoolean() @IsOptional() stopWhenClosed?: boolean;
}
export class SwitchFlowDto {
  @IsBoolean() on: boolean;
}
export class TryFlowDto {
  @IsArray() steps: any[];
  @IsString() @IsOptional() @MaxLength(64) leadId?: string;
}
export class TestMessageDto {
  @IsString() @MaxLength(200) subject: string;
  @IsString() @MaxLength(5000) body: string;
}
