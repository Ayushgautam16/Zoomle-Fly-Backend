import {
  BadRequestException,
  Body,
  Controller,
  Delete,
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

  private readonly supabaseUrl = process.env.SUPABASE_URL?.replace(/\/+$/, '') || '';
  private readonly supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
  private readonly supabasePublicBucket = process.env.SUPABASE_PUBLIC_BUCKET?.trim() || 'zoomlefly-public';
  private readonly supabasePrivateBucket = process.env.SUPABASE_PRIVATE_BUCKET?.trim() || 'zoomlefly-private';

  private get useSupabaseStorage(): boolean {
    return Boolean(this.supabaseUrl && this.supabaseServiceKey);
  }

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
    let bucket = this.appConfig.config.OBJECT_STORAGE_BUCKET;

    if (this.useSupabaseStorage) {
      bucket = input.visibility === 'public' ? this.supabasePublicBucket : this.supabasePrivateBucket;
      const upRes = await fetch(`${this.supabaseUrl}/storage/v1/object/${bucket}/${objectKey}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.supabaseServiceKey}`,
          apikey: this.supabaseServiceKey,
          'Content-Type': detectedMime,
          'x-upsert': 'true',
        },
        body: buffer,
      });
      if (!upRes.ok) {
        throw new BadRequestException({
          code: ErrorCode.INTERNAL_ERROR,
          message: 'Remote media upload failed',
        });
      }
    } else {
      const targetPath = path.join(this.storageDir, `${id}.${ext}`);
      await fs.mkdir(this.storageDir, { recursive: true });
      await fs.writeFile(targetPath, buffer);
    }

    const asset = await this.prisma.client.mediaAsset.create({
      data: {
        id,
        ownerUserId,
        bucket,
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

    if (this.useSupabaseStorage && (asset.bucket === this.supabasePublicBucket || asset.bucket === this.supabasePrivateBucket)) {
      return {
        mode: 'supabase' as const,
        mimeType: asset.mimeType,
        bucket: asset.bucket,
        objectKey: asset.objectKey,
        size: asset.byteSize,
        visibility: asset.visibility,
        filePath: '',
      };
    }

    const ext = asset.mimeType.split('/')[1] ?? 'bin';
    const filePath = path.join(this.storageDir, `${asset.id}.${ext}`);
    let size = asset.byteSize;
    try {
      const stat = await fs.stat(filePath);
      size = stat.size;
    } catch {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Media file missing on storage' });
    }
    return {
      mode: 'local' as const,
      mimeType: asset.mimeType,
      bucket: asset.bucket,
      objectKey: asset.objectKey,
      filePath,
      size,
      visibility: asset.visibility,
    };
  }

  async deleteMedia(ownerUserId: string, mediaId: string) {
    if (!UUID_REGEX.test(mediaId)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid media ID' });
    }
    const asset = await this.prisma.client.mediaAsset.findUnique({ where: { id: mediaId } });
    if (!asset || asset.status === 'removed') {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Media asset not found' });
    }
    if (asset.ownerUserId !== ownerUserId) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Cannot delete another user media' });
    }
    const [postRefs, storyRefs, videoRefs, avatarRefs] = await Promise.all([
      this.prisma.client.postMedia.count({ where: { mediaAssetId: mediaId } }),
      this.prisma.client.story.count({ where: { mediaAssetId: mediaId } }),
      this.prisma.client.video.count({ where: { mediaAssetId: mediaId, status: { not: 'removed' } } }),
      this.prisma.client.userProfile.count({ where: { avatarAssetId: mediaId } }),
    ]);
    if (postRefs + storyRefs + videoRefs + avatarRefs > 0) {
      throw new BadRequestException({
        code: ErrorCode.CONFLICT,
        message: 'Media asset is still referenced by active content',
      });
    }
    await this.prisma.client.mediaAsset.update({
      where: { id: mediaId },
      data: { status: 'removed' },
    });
    return { deleted: true, id: mediaId };
  }
}

@Controller('media')
export class MediaController {
  constructor(
    @Inject(MediaService) private readonly mediaService: MediaService,
    @Inject(AppConfigService) private readonly appConfig: AppConfigService,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  @Post('upload')
  @Realms('customer')
  async upload(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Body(new ZodValidationPipe(uploadMediaSchema)) body: UploadMediaInput,
  ) {
    return { data: await this.mediaService.uploadBase64(user.userId, body) };
  }

  @Delete(':id')
  @Realms('customer')
  async remove(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    return { data: await this.mediaService.deleteMedia(user.userId, id) };
  }

  @Get(':id/status')
  @Realms('customer')
  async status(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
  ) {
    if (!UUID_REGEX.test(id)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid media ID' });
    }
    const asset = await this.prisma.client.mediaAsset.findUnique({
      where: { id },
      select: {
        id: true,
        ownerUserId: true,
        mediaKind: true,
        mimeType: true,
        byteSize: true,
        visibility: true,
        status: true,
        createdAt: true,
      },
    });
    if (!asset) throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Media asset not found' });
    if (asset.visibility !== 'public' && asset.ownerUserId !== user.userId) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Media access denied' });
    }
    return { data: asset };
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

    const isPublic = file.visibility === 'public';
    res.setHeader('Content-Type', file.mimeType);
    // Strict CORP isolation: cross-origin allowed ONLY for public media assets
    res.setHeader('Cross-Origin-Resource-Policy', isPublic ? 'cross-origin' : 'same-site');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader(
      'Cache-Control',
      isPublic ? 'public, max-age=300' : 'private, no-store',
    );

    if (file.mode === 'supabase') {
      const supaUrl = process.env.SUPABASE_URL?.replace(/\/+$/, '') || '';
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';
      if (isPublic) {
        res.redirect(302, `${supaUrl}/storage/v1/object/public/${file.bucket}/${file.objectKey}`);
        return;
      }
      const headers: Record<string, string> = {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
      };
      if (range) headers.Range = range;
      const upstream = await fetch(
        `${supaUrl}/storage/v1/object/authenticated/${file.bucket}/${file.objectKey}`,
        { headers },
      );
      if (!upstream.ok && upstream.status !== 206) {
        throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Media object missing' });
      }
      res.status(upstream.status);
      const cl = upstream.headers.get('content-length');
      const cr = upstream.headers.get('content-range');
      if (cl) res.setHeader('Content-Length', cl);
      if (cr) res.setHeader('Content-Range', cr);
      const body = Buffer.from(await upstream.arrayBuffer());
      res.end(body);
      return;
    }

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
