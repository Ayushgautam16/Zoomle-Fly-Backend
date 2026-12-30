import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Throttle } from '@nestjs/throttler';
import { ErrorCode } from '@zoomle/contracts';
import { verifyAccessToken } from '@zoomle/security';
import { CurrentUser, Public, REALM_COOKIE_NAMES, Realms } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { AppConfigService, PrismaService } from '../../infra/infra.module.js';

const uploadMediaSchema = z.object({
  filename: z.string().trim().min(1).max(160),
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4']),
  dataBase64: z.string().min(8).max(14_000_000), // ~10 MB binary max in dev direct upload
  visibility: z.enum(['public', 'restricted', 'private']).default('public'),
});

type UploadMediaInput = z.infer<typeof uploadMediaSchema>;

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_VIDEO_BYTES = 10 * 1024 * 1024;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function detectMagicMime(buf: Buffer): string | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buf.length >= 6 && (buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a')) return 'image/gif';
  if (buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp') return 'video/mp4';
  return null;
}

@Injectable()
export class MediaService {
  private readonly storageDir =
    process.env.LOCAL_MEDIA_DIR ??
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../.local-media-store');

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AppConfigService) private readonly appConfig: AppConfigService,
  ) {}

  async uploadBase64(ownerUserId: string, input: UploadMediaInput) {
    const buffer = Buffer.from(input.dataBase64, 'base64');
    if (buffer.length === 0) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Empty file payload' });
    }

    const detectedMime = detectMagicMime(buffer);
    if (!detectedMime || detectedMime !== input.contentType) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'File signature does not match declared content type',
      });
    }

    const isVideo = detectedMime.startsWith('video/');
    const maxBytes = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
    if (buffer.length > maxBytes) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: `File exceeds maximum allowed size (${Math.floor(maxBytes / (1024 * 1024))} MB)`,
      });
    }

    const id = crypto.randomUUID();
    const ext = detectedMime.split('/')[1] ?? 'bin';
    const objectKey = `${ownerUserId}/${id}.${ext}`;
    const targetPath = path.join(this.storageDir, `${id}.${ext}`);

    await fs.mkdir(this.storageDir, { recursive: true });
    await fs.writeFile(targetPath, buffer);

    const asset = await this.prisma.client.mediaAsset.create({
      data: {
        id,
        ownerUserId,
        bucket: this.appConfig.config.OBJECT_STORAGE_BUCKET,
        objectKey,
        mediaKind: isVideo ? 'video' : 'image',
        mimeType: detectedMime,
        byteSize: buffer.length,
        visibility: input.visibility,
        status: 'ready',
      },
      select: {
        id: true,
        mediaKind: true,
        mimeType: true,
        byteSize: true,
        visibility: true,
        status: true,
        createdAt: true,
      },
    });

    return { ...asset, url: `/api/v1/media/${asset.id}` };
  }

  async resolveAuthorizedFile(mediaId: string, viewerId?: string) {
    if (!UUID_REGEX.test(mediaId)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid media ID' });
    }
    const asset = await this.prisma.client.mediaAsset.findUnique({ where: { id: mediaId } });
    if (!asset || asset.status === 'removed') {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Media not found' });
    }

    if (asset.visibility === 'private' && asset.ownerUserId !== viewerId) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Media access denied' });
    }

    if (asset.visibility === 'restricted' && asset.ownerUserId !== viewerId) {
      if (!viewerId) {
        throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Media access denied' });
      }
      const [follows, sharedDm] = await Promise.all([
        this.prisma.client.follow.findUnique({
          where: { followerId_followingId: { followerId: viewerId, followingId: asset.ownerUserId } },
        }),
        this.prisma.client.message.findFirst({
          where: {
            mediaAssetId: asset.id,
            conversation: { OR: [{ userAId: viewerId }, { userBId: viewerId }] },
          },
          select: { id: true },
        }),
      ]);
      if (follows?.status !== 'accepted' && !sharedDm) {
        throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Media access denied' });
      }
    }

    const ext = asset.mimeType.split('/')[1] ?? 'bin';
    const filePath = path.join(this.storageDir, `${asset.id}.${ext}`);
    const stat = await fs.stat(filePath);
    return { mimeType: asset.mimeType, filePath, size: stat.size, visibility: asset.visibility };
  }
}

@Controller('media')
export class MediaController {
  constructor(
    @Inject(MediaService) private readonly mediaService: MediaService,
    @Inject(AppConfigService) private readonly appConfig: AppConfigService,
  ) {}

  @Post('upload')
  @Realms('customer')
  async upload(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Body(new ZodValidationPipe(uploadMediaSchema)) body: UploadMediaInput,
  ) {
    return { data: await this.mediaService.uploadBase64(user.userId, body) };
  }

  @Get(':id')
  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 1200 } })
  async serve(
    @Param('id') id: string,
    @Headers('range') range: string | undefined,
    @Req() req: Request & { user?: { userId: string }; cookies?: Record<string, string> },
    @Res() res: Response,
  ) {
    // Public media streams cleanly; restricted/private optionally authenticates Bearer/cookie/token
    let viewerId = req.user?.userId;
    if (!viewerId) {
      const authHeader = req.header('authorization');
      const rawToken = authHeader?.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : req.cookies?.[REALM_COOKIE_NAMES.customer.access];
      if (rawToken) {
        try {
          viewerId = verifyAccessToken(rawToken, 'customer', this.appConfig.jwtSecrets).sub;
        } catch {
          viewerId = undefined;
        }
      }
    }
    const file = await this.mediaService.resolveAuthorizedFile(id, viewerId);

    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader(
      'Cache-Control',
      file.visibility === 'public' ? 'public, max-age=300' : 'private, max-age=300',
    );

    if (range) {
      const m = range.match(/bytes=(\d*)-(\d*)/);
      if (m) {
        const start = m[1] ? Number(m[1]) : 0;
        const end = m[2] ? Math.min(file.size - 1, Number(m[2])) : file.size - 1;
        if (start >= 0 && start <= end && end < file.size) {
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${file.size}`);
          res.setHeader('Content-Length', end - start + 1);
          createReadStream(file.filePath, { start, end }).pipe(res);
          return;
        }
      }
    }

    res.setHeader('Content-Length', file.size);
    createReadStream(file.filePath).pipe(res);
  }
}

@Module({
  controllers: [MediaController],
  providers: [MediaService],
  exports: [MediaService],
})
export class MediaModule {}
