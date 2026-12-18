/* --- C2PA CONTENT CREDENTIALS & PROVENANCE NOTICE ---
 * c2pa.action: 'c2pa.created'
 * c2pa.ai_training: 'disallowed'
 * c2pa.do_not_train: true
 * rights: 'All rights reserved by original author. Automated AI scraping without license is prohibited.'
 * ----------------------------------------------------- */

import { Injectable, NestInterceptor, ExecutionContext, CallHandler, ForbiddenException } from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { PrismaService } from '../prisma/prisma.service';
import { extractClientIp } from '../audit/audit.service';
import { isPrivateAction } from '../auth/roles.guard';

@Injectable()
export class ImpersonationAuditInterceptor implements NestInterceptor {
  constructor(private readonly prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const req = context.switchToHttp().getRequest();
    // Runs for every request, also where RolesGuard is not used (for example change-password)
    if ((req.user?.isImpersonating || tokenSaysInside(req)) && isPrivateAction((req.method || 'GET').toUpperCase(), String(req.path || req.originalUrl || req.url || '').split('?')[0].toLowerCase(), req.body)) {
      throw new ForbiddenException({ statusCode: 403, code: 'NOT_WHILE_INSIDE', message: 'The CRM team cannot do this inside your company: passwords, two-step sign-in, email, phone and signing people out stay with your own people.' });
    }
    // "Look only": nothing may change, except leaving, error reports and the page log
    const method0 = (req.method || 'GET').toUpperCase();
    const path0 = String(req.path || req.originalUrl || req.url || '').split('?')[0].toLowerCase().replace(/^\/api\/v1/, '');
    if (req.user?.isImpersonating && req.user?.supportLookOnly && !['GET', 'HEAD', 'OPTIONS'].includes(method0) && !/^\/(auth|inside|client-errors)(\/|$)/.test(path0)) {
      throw new ForbiddenException({ statusCode: 403, code: 'LOOK_ONLY', message: 'This company gave the CRM team look-only access: you can see, but not change anything.' });
    }

    return next.handle().pipe(
      tap(async () => {
        try {
          const user = req.user;
          if (user && user.isImpersonating) {
            const method = (req.method || 'GET').toUpperCase();
            if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && !/\/api\/v1\/inside\//.test(req.originalUrl || req.url || '')) {
              const url = req.originalUrl || req.url || '';
              const actorId = user.id || user.sub;
              const platformAdminId = user.impersonatorAdminId || 'platform-admin';
              const tenantId = user.tenantId;

              if (tenantId) {
                await this.prisma.auditLog.create({
                  data: {
                    tenantId,
                    actorId,
                    actorName: `${user.name || user.email} (impersonated by ${platformAdminId})`,
                    action: `IMPERSONATED_${method}`,
                    entityName: 'ImpersonatedOperation',
                    entityId: req.params?.id || 'N/A',
                    afterState: JSON.stringify({
                      platformAdminId,
                      impersonatedUserId: actorId,
                      method,
                      path: url,
                    }),
                    ipAddress: extractClientIp(req),
                  },
                });
              }
            }
          }
        } catch (e) {
          // Never fail the user request due to audit logging
        }
      }),
    );
  }
}

/**
 * Some addresses read the sign-in token themselves (no sign-in check before them). The token says whether it is
 * a visit of the CRM team; it is only read here to refuse, never to allow, so it need not be checked again.
 */
function tokenSaysInside(req: any): boolean {
  const h = String(req.headers?.authorization || '');
  if (!h.startsWith('Bearer ')) return false;
  try {
    const part = h.slice(7).split('.')[1];
    return Boolean(JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')).isImpersonating);
  } catch {
    return false;
  }
}
