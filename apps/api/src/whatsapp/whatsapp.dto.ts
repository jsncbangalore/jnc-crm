import { ArrayMaxSize, IsArray, IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class ConnectWhatsAppDto {
  @IsString() @MaxLength(30) phoneNumberId: string;
  @IsString() @MaxLength(30) wabaId: string;
  @IsString() @IsOptional() @MaxLength(1000) token?: string; // empty: keep the one that is saved
  @IsString() @IsOptional() @MaxLength(64) appSecret?: string;
  @IsString() @IsOptional() @MaxLength(10) pin?: string;
  @IsInt() @IsOptional() @Min(1) @Max(10_000) dailyLimit?: number;
}
export class LimitDto {
  @IsInt({ message: 'Enter a whole number.' }) @Min(1, { message: 'At least 1.' }) @Max(10_000, { message: 'At most 10,000.' }) dailyLimit: number;
}
export class AppSecretDto {
  @IsString() @IsNotEmpty() @MaxLength(64) appSecret: string;
}
export class TestWhatsAppDto {
  @IsString() @MaxLength(20) to: string;
  @IsString() @MaxLength(512) name: string;
  @IsString() @MaxLength(20) language: string;
  @IsArray() @IsOptional() @ArrayMaxSize(20) @IsString({ each: true }) @MaxLength(300, { each: true }) values?: string[];
}
export class ReplyDto {
  @IsString() @IsNotEmpty({ message: 'Type a message first.' }) @MaxLength(4000) text: string;
}
