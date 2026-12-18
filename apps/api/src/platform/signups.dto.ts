import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

export class SignupListDto {
  @IsOptional()
  @IsIn(['7', '30', '90', '365'])
  days?: string;
}

export class TenantNoteDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty({ message: 'Write the note.' })
  @MaxLength(2000, { message: 'This is too long. Use up to 2000 letters.' })
  text: string;

  @IsOptional()
  @IsDateString({}, { message: 'The call date is not a date.' })
  nextCallAt?: string;
}
