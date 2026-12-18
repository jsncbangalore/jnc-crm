import { Transform } from 'class-transformer';
import { IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export const KINDS = ['problem', 'idea', 'question'];
export const STATUSES = ['new', 'working', 'solved'];
const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

export class SendFeedbackDto {
  @IsIn(KINDS, { message: 'Choose what it is: a problem, an idea or a question.' })
  kind: string;

  @trim()
  @IsString()
  @IsNotEmpty({ message: 'Write your feedback.' })
  @MaxLength(4000, { message: 'This is too long. Use up to 4000 letters.' })
  text: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  page?: string;

  @IsOptional()
  @IsString()
  @MaxLength(700000, { message: 'The picture is too large.' })
  @Matches(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/, { message: 'The picture must be a PNG, JPEG or WebP file.' })
  photo?: string;
}

export class FeedbackTextDto {
  @trim()
  @IsString()
  @IsNotEmpty({ message: 'Write a message.' })
  @MaxLength(4000, { message: 'This is too long. Use up to 4000 letters.' })
  text: string;
}

export class PlatformMessageDto extends FeedbackTextDto {
  /** A note only the platform team can read */
  @IsOptional()
  @IsBoolean()
  internal?: boolean;
}

export class FeedbackStatusDto {
  @IsIn(STATUSES, { message: 'This status does not exist.' })
  status: string;
}

export class FeedbackListDto {
  @IsOptional()
  @IsIn([...STATUSES, ''])
  status?: string;

  @IsOptional()
  @IsIn([...KINDS, ''])
  kind?: string;

  @IsOptional()
  @Matches(/^[A-Za-z0-9_-]{1,80}$/, { message: 'This is not a company.' }) // older companies have ids that are not UUIDs
  tenantId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @IsOptional()
  @Matches(/^\d{1,5}$/)
  page?: string;
}
