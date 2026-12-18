import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsISO8601, IsNotEmpty, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';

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

  /** "My work has stopped": the platform team sees it first and gets an email */
  @IsOptional()
  @IsBoolean()
  urgent?: boolean;

  /** What the person asked the Help page's helper before writing */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(300, { each: true })
  helperAsked?: string[];

  /** The quick answers the helper showed them */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  helperShown?: string[];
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

export class BookDto {
  @IsISO8601({}, { message: 'Choose one of the free times.' })
  startsAt: string;

  @IsIn(['call', 'video'], { message: 'Choose a phone call or a video meeting.' })
  way: string;

  @IsOptional()
  @trim()
  @Matches(/^\+?[0-9][0-9 -]{6,18}$/, { message: 'Write a phone number, for example +91 98765 43210.' })
  phone?: string;

  @trim()
  @IsString()
  @IsNotEmpty({ message: 'Write in a few words what the call is about.' })
  @MaxLength(1000, { message: 'This is too long. Use up to 1000 letters.' })
  problem: string;

  @IsOptional()
  @IsUUID()
  feedbackId?: string;
}

export class BookingChangeDto {
  @IsOptional()
  @IsIn(['booked', 'done', 'cancelled'], { message: 'This status does not exist.' })
  status?: string;

  @IsOptional()
  @trim()
  @MaxLength(500)
  @Matches(/^(https:\/\/\S+)?$/, { message: 'The meeting link must start with https://' })
  link?: string;

  @IsOptional()
  @trim()
  @MaxLength(2000)
  teamNote?: string;
}

export class BookingListDto {
  @IsOptional()
  @IsIn(['upcoming', 'past', 'all', ''])
  when?: string;
}

export class HoursDto {
  @IsArray()
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  days: number[];

  @IsInt()
  @Min(0)
  @Max(23)
  from: number;

  @IsInt()
  @Min(1)
  @Max(24)
  to: number;
}

export class TeamNotesDto {
  @IsOptional()
  @trim()
  @IsString()
  @MaxLength(4000, { message: 'This is too long. Use up to 4000 letters.' })
  summary?: string;

  @IsOptional()
  @trim()
  @IsString()
  @MaxLength(500, { message: 'This is too long. Use up to 500 letters.' })
  next?: string;

  @IsOptional()
  @Matches(/^(\d{4}-\d{2}-\d{2})?$/, { message: 'Choose a date.' })
  nextAt?: string;
}
