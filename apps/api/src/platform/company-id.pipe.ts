import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';

/** Company ids are usually UUIDs, but older companies have other ids (for example "default-tenant-id"): letters, digits, - and _ */
export const COMPANY_ID = /^[A-Za-z0-9_-]{1,80}$/;

@Injectable()
export class CompanyIdPipe implements PipeTransform<string, string> {
  transform(value: string) {
    if (typeof value !== 'string' || !COMPANY_ID.test(value)) throw new BadRequestException('This is not a company.');
    return value;
  }
}
